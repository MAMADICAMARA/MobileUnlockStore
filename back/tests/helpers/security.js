'use strict';
// Données de TEST des seuils de sécurité des comptes. L'application n'a aucune valeur par défaut : chaque test qui
// connecte un compte ou confirme une action par code enregistre explicitement ses seuils ici.

const M = (name) => require(`../../models/${name}`);

/** Valeurs de test ; un test peut en surcharger une partie. */
const TEST_SECURITY = Object.freeze({ maxFailedAttempts: 5, lockMinutes: 15, totpToleranceSeconds: 30 });

/**
 * Enregistre une nouvelle version des seuils (comme le premier démarrage du serveur).
 * @param {Object} [values] valeurs à surcharger
 * @returns {Promise<{version:number, values:Object}>}
 */
async function configureSecurity(values = {}) {
  const last = await M('SecuritySettings').findOne().sort({ version: -1 }).lean();
  const doc = await M('SecuritySettings').create({
    version: last ? last.version + 1 : 1, values: { ...TEST_SECURITY, ...values }, origin: 'environment',
    reason: 'Données de test', previousVersion: last ? last.version : null,
  });
  const saved = doc.toObject();
  return { version: saved.version, values: saved.values };
}

module.exports = { configureSecurity, TEST_SECURITY };
