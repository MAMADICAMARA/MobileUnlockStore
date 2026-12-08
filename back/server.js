const dotenv = require('dotenv');
dotenv.config();

const express   = require('express');
const cors      = require('cors');
const helmet    = require('helmet');
const connectDB = require('./config/db');

// Création de l'app
const app = express();

// Connexion DB
connectDB().catch(err => {
  console.error('❌ MongoDB:', err);
  process.exit(1);
});

// ─── Validation des variables d'environnement critiques ──────────────────────
const REQUIRED_ENV = ['JWT_SECRET', 'ENCRYPTION_KEY', 'MONGO_URI'];
const missingEnv = REQUIRED_ENV.filter(k => !process.env[k]);
if (missingEnv.length) {
  console.error(`❌ FATAL: variables d'environnement manquantes: ${missingEnv.join(', ')}`);
  process.exit(1);
}
if (process.env.NODE_ENV === 'production') {
  if ((process.env.SITE_BASE_URL || '').includes('localhost')) {
    console.error('❌ FATAL: SITE_BASE_URL contient "localhost" en production — les webhooks de paiement ne fonctionneront pas.');
    process.exit(1);
  }
  if ((process.env.ENCRYPTION_KEY || '').length !== 32) {
    console.error('❌ FATAL: ENCRYPTION_KEY doit faire exactement 32 caractères.');
    process.exit(1);
  }
}

// ─── Sécurité HTTP headers ────────────────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc:  ["'none'"],
      scriptSrc:   ["'none'"],
      styleSrc:    ["'none'"],
      imgSrc:      ["'none'"],
      connectSrc:  ["'self'"],
      frameAncestors: ["'none'"],
    },
  },
  crossOriginResourcePolicy: { policy: 'same-origin' },
}));

// ─── Rate limiting ────────────────────────────────────────────────────────────
// ✅ Géré uniquement dans app.js (évite la double limitation avec des compteurs
// distincts qui épuisait le quota en partageant login+register sur un seul seau).

// ─── CORS global ─────────────────────────────────────────────────────────────
const ALLOWED_ORIGINS_SRV = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173')
  .split(',').map(o => o.trim()).filter(Boolean);

app.use(cors({
  origin: ALLOWED_ORIGINS_SRV,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
}));

// ─── Parsers ──────────────────────────────────────────────────────────────────
// F12 fix : parsers retirés d'ici — définis UNIQUEMENT dans app.js avec l'option
// `verify` qui capture req.rawBody (requis pour Stripe et Binance Pay).
// Un double express.json() consommait le stream avant que rawBody soit capturé.

// ─── Routes (montage de app.js) ───────────────────────────────────────────────
const appRoutes = require('./app');
app.use(appRoutes);

// ─── Gestionnaire d'erreurs global (couche server.js) ────────────────────────
// Attrape les erreurs non gérées par app.js, notamment :
//   - body-parser : JSON malformé ou Content-Type: application/json avec body vide
//   - toute erreur qui remonte jusqu'à la couche extérieure
// Sans ce handler, Express affiche une page HTML par défaut au lieu de JSON.
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Corps de requête JSON invalide.' });
  }
  const status  = err.statusCode || err.status || 500;
  const isProd  = process.env.NODE_ENV === 'production';
  const message = isProd && status >= 500 ? 'Erreur interne du serveur.' : (err.message || 'Erreur serveur.');
  if (status >= 500) console.error('❌ Erreur serveur:', err.message, err.stack);
  res.status(status).json({ success: false, message });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);

  // Log système — démarrage serveur
  try {
    const ActivityLog = require('./models/ActivityLog');
    const SYSTEM_USER = process.env.SYSTEM_USER_ID || '000000000000000000000000';
    ActivityLog.create({
      userId:    SYSTEM_USER,
      userEmail: 'system@gsmfacile.com',
      userName:  'Système',
      action:    'SERVER_START',
      category:  'system',
      status:    'info',
      ip:        '',
      userAgent: '',
      details:   { port: PORT, env: process.env.NODE_ENV || 'development', version: process.version },
    }).catch(() => {});
  } catch {}


  // ─── Services automatiques fournisseurs ──────────────────────────────────────
  // ⚠️  MIGRATION EN COURS : pollingService + retryService sont les anciens moteurs.
  //     providerEngine est le nouveau (Dhru / UnlockRapide / REST générique).
  //     Dès que tous les fournisseurs actifs sont migrés vers providerEngine,
  //     commenter startPolling() et startRetryService() pour éviter le double traitement.
  const { startPolling }      = require('./services/pollingService');
  const { startRetryService } = require('./services/retryService');
  startPolling();
  startRetryService();

  const { startProviderWorker } = require('./services/providerEngine');
  startProviderWorker({ intervalMs: 10_000 });

  // ─── Providers de paiement connus (pré-créés, inactifs par défaut) ─────────
  const { seedPaymentProviders } = require('./controllers/paymentProviderController');
  seedPaymentProviders()
    .then(() => console.log('✅ Providers de paiement initialisés (PayDunya, CinetPay, Binance Pay, Stripe, GsmPayme)'))
    .catch(err => console.error('❌ Erreur seed providers de paiement:', err.message));
});
