'use strict';
// Les deux seules façons de montrer une commande.
// Client : liste blanche. Un champ ajouté au modèle (coût
// fournisseur, réponse brute, motif interne…) reste caché tant qu'il n'est pas inscrit ici.

const { maskSecrets, openSecrets } = require('./orderSecrets');
const { LOCAL_STATUS } = require('../services/providers/core/states');

const CLIENT_FIELDS = Object.freeze([
  '_id', 'userId', 'serviceId', 'catalogItemId', 'serviceDetails', 'status', 'providerState',
  'amount', 'quantity', 'transactionId', 'deliveryData', 'providerReplay', 'adminNotes',
  'userSubmittedDataMetadata', 'expiresAt', 'createdAt', 'updatedAt', 'processedAt', 'completedAt', 'refundedAt',
]);

// Commande qu'un admin peut encore avoir à traiter à la main.
const TO_HANDLE = Object.freeze([LOCAL_STATUS.IN_PROGRESS, 'en cours', LOCAL_STATUS.FAILED, LOCAL_STATUS.REJECTED]);

const plain = (value) => (value instanceof Map ? Object.fromEntries(value) : value);
const toPlain = (order) => (typeof order.toObject === 'function' ? order.toObject({ flattenMaps: true }) : order);

function publicOrder(order) {
  if (!order) return order;
  const source = toPlain(order);
  const visible = {};
  for (const field of CLIENT_FIELDS) if (source[field] !== undefined) visible[field] = plain(source[field]);
  visible.userSubmittedData = maskSecrets(source.userSubmittedData);
  return visible;
}

/**
 * Admin : tous les champs, mais les mots de passe confiés par le client restent masqués.
 * Ils ne s'affichent que sur la fiche d'une commande encore à traiter (open).
 */
function adminOrder(order, { open = false } = {}) {
  if (!order) return order;
  const source = toPlain(order);
  const read = open && TO_HANDLE.includes(source.status) ? openSecrets : maskSecrets;
  return { ...source, userSubmittedData: read(source.userSubmittedData), deliveryData: plain(source.deliveryData) };
}

module.exports = { publicOrder, adminOrder, CLIENT_FIELDS };
