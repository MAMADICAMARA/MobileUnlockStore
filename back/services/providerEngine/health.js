'use strict';
// Coupe-circuit d'un fournisseur : connexion refusée ou solde épuisé → plus aucun envoi, une alerte
// par incident, et reprise dès qu'un test de connexion réussit (discovery.js).

const Provider = require('../../models/Provider');
const Order = require('../../models/Order');
const ProviderEvent = require('../../models/ProviderEvent');
const { notifyAllAdmins } = require('../../utils/notifications');
const { alertOnce, day } = require('./alerts');
const { PLACEABLE_STATES, LOCAL_ACTIVE_STATUSES } = require('../providers/core/states');

const MINUTE = 60_000;
const COOL_DOWN_MS = 2 * MINUTE;

const PAUSE = Object.freeze({
  auth_failed: {
    label: 'la connexion est refusée',
    action: 'Vérifiez la clé API et l\'adresse du fournisseur, puis cliquez sur « Tester la connexion »',
  },
  insufficient_funds: {
    label: 'le solde de votre compte chez ce fournisseur est insuffisant',
    action: 'Rechargez ce compte chez le fournisseur, puis cliquez sur « Tester la connexion »',
  },
});

const HOLD = Object.freeze({
  OFF: 'off',             // pas d'envoi automatique : traitement à la main
  PAUSED: 'paused',       // connexion refusée ou solde insuffisant : un admin doit agir
  COOL_DOWN: 'cool_down', // fournisseur muet : on réessaie dans un instant
});

/**
 * Pourquoi rien ne peut partir vers ce fournisseur maintenant, ou null.
 * @returns {{kind:string, reason:string, action:string, delayMs:number}|null}
 */
function holdFor(provider, now = new Date()) {
  const off = (reason) => ({ kind: HOLD.OFF, reason, action: 'Réactivez l\'envoi automatique, ou traitez ces commandes à la main', delayMs: 15 * MINUTE });
  if (!provider) return off('le fournisseur a été supprimé');
  if (!provider.isActive) return off(`le fournisseur ${provider.name} est désactivé`);
  if (!provider.automationEnabled) return off(`l'envoi automatique à ${provider.name} n'est pas activé`);

  const health = provider.health || {};
  const pause = PAUSE[health.status];
  if (pause) return { kind: HOLD.PAUSED, reason: `${provider.name} est en pause, ${pause.label}`, action: pause.action, delayMs: 5 * MINUTE };
  const wait = health.pausedUntil ? new Date(health.pausedUntil).getTime() - now.getTime() : 0;
  return wait > 0 ? { kind: HOLD.COOL_DOWN, reason: `${provider.name} est momentanément injoignable`, action: '', delayMs: wait } : null;
}

const waitingOrders = (providerId) => ({ providerId, providerState: { $in: PLACEABLE_STATES }, status: { $in: LOCAL_ACTIVE_STATUSES } });
const waitingKey = (providerId, now) => `waiting-${providerId}-${day(now)}`;

/**
 * Arrête les envois jusqu'à un test de connexion réussi.
 * @param {'auth_failed'|'insufficient_funds'} status
 * @returns {Promise<boolean>} true si c'est cet appel qui a mis le fournisseur en pause
 */
async function pauseProvider(providerId, status, message) {
  // L'alerte part seulement de l'appel qui change l'état : une par incident, pas une par commande.
  const provider = await Provider.findOneAndUpdate(
    { _id: providerId, 'health.status': { $ne: status } },
    { $set: { 'health.status': status, 'health.lastError': message, 'health.lastCheckAt': new Date(), 'health.pauseReason': status } },
    { returnDocument: 'after' },
  ).select('name').lean();
  if (!provider) return false;

  const { label, action } = PAUSE[status];
  const text = `Les commandes destinées à ${provider.name} sont retenues : ${label} (${message}). ${action} : elles repartiront toutes seules.`;
  await notifyAllAdmins({ title: `⛔ ${provider.name} en pause`, message: text, type: 'error' });
  await ProviderEvent.create({ providerId, type: 'alert', outcome: status, message: text, dedupeKey: `alert-${waitingKey(providerId, new Date())}` }).catch(() => {});
  return true;
}

/** Rappel, une fois par jour, tant que des commandes payées attendent une action de l'admin. */
async function remindWaiting(providerId, hold, now = new Date()) {
  const waiting = await Order.countDocuments(waitingOrders(providerId));
  return alertOnce({
    providerId,
    key: waitingKey(providerId, now),
    title: '⛔ Commandes payées en attente',
    message: `${waiting} commande(s) attendent : ${hold.reason}. ${hold.action}.`,
    type: 'error',
  });
}

/** Fournisseur muet : on laisse passer quelques minutes au lieu d'y envoyer toute la file. */
function coolDown(providerId, now = new Date()) {
  return Provider.updateOne({ _id: providerId }, { $max: { 'health.pausedUntil': new Date(now.getTime() + COOL_DOWN_MS) } });
}

/** Fournisseur de nouveau utilisable : les commandes retenues repartent au prochain cycle. */
async function releaseHeldOrders(providerId) {
  const { modifiedCount } = await Order.updateMany(waitingOrders(providerId), { $set: { providerNextActionAt: new Date() } });
  return modifiedCount;
}

module.exports = { HOLD, holdFor, pauseProvider, remindWaiting, coolDown, releaseHeldOrders };
