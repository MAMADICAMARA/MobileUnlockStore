'use strict';
// Réglages du site : mode maintenance, forum public et tutoriels publics.

const express = require('express');
const { protect, admin } = require('../middleware/authMiddleware');
const SystemSettings = require('../models/SystemSettings');
const User = require('../models/User');
const { logSystem } = require('../middleware/errors');
const { readSession, isRevoked } = require('../utils/session');
const { BadRequest, text } = require('../utils/input');
const { currentRates } = require('../services/finance/rates');

const router = express.Router();

/** La personne connectée peut-elle utiliser le site pendant la maintenance ? */
async function mayBypass(req) {
  const session = readSession(req);
  if (!session) return false;
  const user = await User.findById(session.id).select('isMaintenanceAllowed role +sessionVersion').lean();
  return Boolean(user) && !isRevoked(session, user) && (user.role === 'admin' || Boolean(user.isMaintenanceAllowed));
}

// Lu par toutes les pages, connecté ou non. Ne bloque jamais l'affichage du site.
router.get('/status', async (req, res) => {
  try {
    const [settings, isMaintenanceAllowed] = await Promise.all([SystemSettings.getSettings(), mayBypass(req)]);
    res.json({
      success: true,
      maintenanceMode: settings.maintenanceMode,
      maintenanceMessage: settings.maintenanceMessage,
      isMaintenanceAllowed,
      forumEnabled: settings.forumEnabled,
      tutorialsEnabled: settings.tutorialsEnabled,
    });
  } catch (err) {
    console.error('Lecture des réglages impossible :', err.message);
    res.json({ success: true, maintenanceMode: false, maintenanceMessage: '', isMaintenanceAllowed: false, forumEnabled: false, tutorialsEnabled: false });
  }
});

// Taux d'affichage des prix en dollars pour les visiteurs hors Guinée (ADR-002) : le taux USD saisi par
// l'admin, rien d'autre. Aucun taux saisi → null, et l'interface affiche les montants réels en FG.
// Public et en lecture seule : le taux se déduit déjà de n'importe quel prix affiché en dollars.
router.get('/display-rate', async (req, res) => {
  const { USD } = await currentRates();
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ success: true, data: USD ? { currency: 'USD', rateGnf: USD.rateGnf, effectiveFrom: USD.effectiveFrom } : null });
});

const readSwitch = (value) => {
  if (typeof value !== 'boolean') throw new BadRequest('Activation : vrai ou faux attendu.');
  return value;
};

router.put('/maintenance', protect, admin, async (req, res) => {
  const enabled = readSwitch(req.body.enabled);
  const message = req.body.message === undefined ? null : text(req.body.message, 'Message', { max: 1000 });
  const settings = await SystemSettings.getSettings();
  settings.maintenanceMode = enabled;
  if (message) settings.maintenanceMessage = message;
  settings.maintenanceActivatedAt = enabled ? new Date() : null;
  settings.maintenanceActivatedBy = enabled ? req.user._id : null;
  await settings.save();
  logSystem(enabled ? 'MAINTENANCE_ON' : 'MAINTENANCE_OFF', 'info', { by: req.user.name }, req);
  res.json({ success: true, maintenanceMode: enabled, message: enabled ? 'Mode maintenance activé.' : 'Mode maintenance désactivé.' });
});

/** Affiche ou masque une rubrique publique ('forum' ou 'tutorials') : lien du header, pages et API. */
const sectionSwitch = (section, shown, hidden) => async (req, res) => {
  const enabled = readSwitch(req.body.enabled);
  const settings = await SystemSettings.getSettings();
  settings[`${section}Enabled`] = enabled;
  settings[`${section}ActivatedAt`] = enabled ? new Date() : null;
  settings[`${section}ActivatedBy`] = enabled ? req.user._id : null;
  await settings.save();
  res.json({ success: true, [`${section}Enabled`]: enabled, message: enabled ? shown : hidden });
};

router.put('/forum', protect, admin, sectionSwitch('forum', 'Forum activé.', 'Forum désactivé.'));
router.put('/tutorials', protect, admin, sectionSwitch('tutorials', 'Tutoriels affichés.', 'Tutoriels masqués.'));

module.exports = router;
