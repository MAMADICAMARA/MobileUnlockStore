'use strict';
// Alerte admin envoyée une seule fois par incident : l'événement, unique en base (dedupeKey), sert de garde,
// même si deux serveurs tournent en même temps. L'admin la retrouve aussi dans la chronologie de la commande.

const ProviderEvent = require('../../models/ProviderEvent');
const { notifyAllAdmins } = require('../../utils/notifications');

/** Jour courant, pour les rappels limités à un par jour. */
const day = (now = new Date()) => now.toISOString().slice(0, 10);

/**
 * @param {{providerId:*, orderId?:*, key:string, title:string, message:string, type?:string}} alert
 * @returns {Promise<boolean>} false si cette alerte était déjà partie
 */
async function alertOnce({ providerId, orderId = null, key, title, message, type = 'warning' }) {
  try {
    await ProviderEvent.create({ providerId, orderId, type: 'alert', outcome: 'alert', message, dedupeKey: `alert-${key}` });
  } catch (err) {
    if (err.code === 11000) return false;
    console.error('[ENGINE] Alerte non enregistrée :', err.message);
  }
  await notifyAllAdmins({ title, message, type });
  return true;
}

module.exports = { alertOnce, day };
