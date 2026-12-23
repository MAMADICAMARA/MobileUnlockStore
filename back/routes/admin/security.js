'use strict';
// Seuils de sécurité des comptes (services/accountSecurity.js) : lecture, aperçu et nouvelle version.
// Monté dans routes/adminRoutes.js, donc protégé par protect + admin. Toute modification demande un aperçu
// confirmé, un motif et le code de l'application d'authentification ; elle est journalisée et tous les admins
// sont prévenus (alerte renforcée si la protection des comptes baisse).

const express = require('express');
const security = require('../../services/accountSecurity');
const { notifyAllAdmins } = require('../../utils/notifications');
const { logAdmin } = require('../../utils/activityLogger');
const { refuse, refusedSecondFactor } = require('./confirm');

const router = express.Router();

/** Refus métier connu → réponse claire ; toute autre erreur remonte au gestionnaire global. */
function sendRefusal(res, err) {
  if (err.name !== 'SecurityRefused') throw err;
  return refuse(res, err.httpStatus, err.code, err.message, err.extra || {});
}

const describeChange = (change) => `${change.label} : ${change.before} → ${change.after} ${security.UNITS[change.key]}`;

router.get('/security/settings', async (req, res) => {
  const [current, history] = await Promise.all([security.currentSecuritySettings(), security.securityHistory()]);
  res.json({ success: true, data: { current, history, labels: security.LABELS, units: security.UNITS, limits: security.LIMITS } });
});

router.post('/security/settings/preview', async (req, res) => {
  try {
    const { changes } = await security.previewSave((req.body || {}).values);
    return res.json({ success: true, data: { changes } });
  } catch (err) {
    return sendRefusal(res, err);
  }
});

router.post('/security/settings', async (req, res) => {
  const { values, reason, expectedVersion, confirm, code } = req.body || {};
  try {
    await security.checkSave({ values, reason, expectedVersion, confirm });
  } catch (err) {
    return sendRefusal(res, err);
  }
  if (await refusedSecondFactor(req, res, code, 'seuils de sécurité des comptes')) return undefined;
  let saved;
  try {
    saved = await security.saveSecuritySettings({ values, reason, expectedVersion, confirm, adminId: req.user._id });
  } catch (err) {
    return sendRefusal(res, err);
  }
  const { settings, previous, changes } = saved;
  const weakened = changes.filter((change) => change.weakens);
  await logAdmin(req, 'SECURITY_SETTINGS_CHANGED', {
    version: settings.version, previousVersion: previous.version, reason: settings.reason, changes,
  });
  await notifyAllAdmins({
    title: weakened.length ? '⚠️ Seuils de sécurité des comptes affaiblis' : '🔐 Seuils de sécurité des comptes modifiés',
    message: `${req.user.name || req.user.email} a enregistré la version ${settings.version} : ${changes.map(describeChange).join(' ; ')}. `
      + `Motif : « ${settings.reason} ».`
      + (weakened.length ? ' La protection des comptes baisse : si ce changement n\'est pas voulu, rétablissez les valeurs et changez le mot de passe de ce compte admin.' : ''),
    type: weakened.length ? 'error' : 'warning',
  });
  return res.status(201).json({ success: true, data: { settings, changes } });
});

module.exports = router;
