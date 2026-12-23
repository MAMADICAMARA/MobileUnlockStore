'use strict';
// Réponses des routes admin sensibles : refus rédigé, et confirmation par le code de l'application
// d'authentification (utils/totp.js : code à usage unique, codes faux comptés et blocage selon les seuils de
// sécurité en base). Partagé par les paramètres financiers, les taux et les seuils de sécurité.

const { refuseSensitiveCode } = require('../../utils/totp');
const { logAdmin } = require('../../utils/activityLogger');

const refuse = (res, status, code, message, extra = {}) => res.status(status).json({ success: false, code, message, ...extra });

/**
 * Vérifie et consomme le code d'une action sensible. Appelé APRÈS les contrôles métier : un refus métier ne
 * consomme pas le code. Chaque refus est journalisé.
 * @returns {Promise<boolean>} vrai si la réponse de refus a été envoyée
 */
async function refusedSecondFactor(req, res, code, action) {
  const refusal = await refuseSensitiveCode(req.user._id, code, { action });
  if (!refusal) return false;
  await logAdmin(req, 'SENSITIVE_CODE_REFUSED', { action, code: refusal.code });
  refuse(res, refusal.status, refusal.code, refusal.message);
  return true;
}

module.exports = { refuse, refusedSecondFactor };
