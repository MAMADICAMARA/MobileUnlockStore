'use strict';
// Démarrage : réglages vérifiés, base connectée, puis seulement les requêtes et les tâches de fond.

require('dotenv').config();

const isProduction = process.env.NODE_ENV === 'production';

function checkEnvironment() {
  const problems = ['JWT_SECRET', 'ENCRYPTION_KEY', 'MONGO_URI'].filter((key) => !process.env[key]).map((key) => `${key} est manquant.`);
  if (isProduction && (process.env.SITE_BASE_URL || '').includes('localhost')) problems.push('SITE_BASE_URL contient « localhost » : les confirmations de paiement n\'arriveraient jamais.');
  if (isProduction && (process.env.ENCRYPTION_KEY || '').length !== 32) problems.push('ENCRYPTION_KEY doit faire exactement 32 caractères.');
  if (!problems.length) return;
  console.error(`❌ Démarrage impossible :\n  - ${problems.join('\n  - ')}`);
  process.exit(1);
}
checkEnvironment();

// Une erreur oubliée dans une tâche de fond est écrite dans le journal ; elle n'arrête plus le site.
process.on('unhandledRejection', (reason) => {
  console.error('❌ Erreur non rattrapée :', reason && reason.stack ? reason.stack : reason);
});

const connectDB = require('./config/db');
const app = require('./app');
const { logSystem } = require('./middleware/errors');
const { startProviderWorker } = require('./services/providerEngine');
const { startCatalogScheduler } = require('./services/providerEngine/catalogScheduler');
const { startWalletRecovery } = require('./services/walletRecovery');
const { startPaymentCatchUp } = require('./services/payment/catchUp');
const { seedPaymentProviders } = require('./controllers/paymentProviderController');
const { bootstrapAccountSecurity } = require('./services/accountSecurity');

/**
 * Seuils de sécurité des comptes en base AVANT la première requête (la connexion en dépend). Premier démarrage :
 * lus dans les variables SECURITY_* puis enregistrés ; ensuite la base fait foi. Sinon, arrêt avec la marche à suivre.
 */
async function prepareAccountSecurity() {
  let result;
  try {
    result = await bootstrapAccountSecurity();
  } catch (err) {
    if (err.name !== 'SecurityRefused') throw err;
    console.error(`❌ Démarrage impossible : ${err.message}\n  - ${(err.extra.problems || []).join('\n  - ')}`);
    process.exit(1);
  }
  const { settings, created, ignoredEnv } = result;
  if (created) {
    console.log(`✅ Seuils de sécurité des comptes enregistrés en base (version ${settings.version}) depuis les variables SECURITY_* : `
      + 'elles ne servent plus, les seuils se modifient dans Admin → Sécurité des comptes.');
    logSystem('SECURITY_SETTINGS_BOOTSTRAP', 'info', { version: settings.version, values: settings.values, reason: settings.reason });
  } else if (ignoredEnv.length) {
    console.warn(`ℹ️ ${ignoredEnv.join(', ')} ignorée(s) : la base fait foi (seuils de sécurité, version ${settings.version}).`);
  }
}

async function start() {
  await connectDB();
  await prepareAccountSecurity();
  const port = process.env.PORT || 5000;
  app.listen(port, () => {
    console.log(`Server running on port ${port}`);
    logSystem('SERVER_START', 'info', { port, env: process.env.NODE_ENV || 'development', version: process.version });

    startWalletRecovery();
    startProviderWorker({ intervalMs: 10_000 });
    startCatalogScheduler(); // prix des produits publiés tenus à jour à l'intervalle des paramètres financiers
    startPaymentCatchUp();
    seedPaymentProviders()
      .then(() => console.log('✅ Moyens de paiement initialisés'))
      .catch((err) => console.error('❌ Moyens de paiement non initialisés :', err.message));
  });
}

start().catch((err) => {
  console.error('❌ Démarrage impossible :', err);
  process.exit(1);
});
