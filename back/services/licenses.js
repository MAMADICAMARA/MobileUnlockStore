'use strict';
// Licence créée à la livraison d'une commande dont le produit a une durée : même règle pour une
// livraison automatique (moteur fournisseur) et pour une livraison faite à la main par un admin.

const { randomBytes } = require('crypto');
const License = require('../models/License');
const Service = require('../models/Service');
const ProviderCatalogItem = require('../models/ProviderCatalogItem');
const computeExpiresAt = require('../utils/computeExpiresAt');

const KEY_FIELDS = ['unlockCode', 'licenseKey', 'accessCode', 'password', 'code', 'key', 'result'];

/** Résultat livré à présenter comme clé de licence. */
function deliveredKey(order) {
  const data = order.deliveryData instanceof Map ? Object.fromEntries(order.deliveryData) : (order.deliveryData || {});
  const value = KEY_FIELDS.map((field) => data[field]).find(Boolean) || order.providerReplay || Object.values(data).find(Boolean);
  return value ? String(value).slice(0, 500) : null;
}

/**
 * Sans effet si le produit n'a pas de durée ou si la licence de cette commande existe déjà.
 * Ne fait jamais échouer la livraison : une erreur est journalisée.
 * @param {Object} order commande terminée (objet simple ou document)
 */
async function createLicenseForOrder(order) {
  try {
    const product = order.serviceId
      ? await Service.findById(order.serviceId._id || order.serviceId).select('name licenseDuration').lean()
      : order.catalogItemId && await ProviderCatalogItem.findById(order.catalogItemId._id || order.catalogItemId).select('name licenseDuration').lean();
    const activatedAt = order.completedAt || new Date();
    const expiryDate = product && computeExpiresAt(activatedAt, product.licenseDuration);
    if (!expiryDate) return null;

    const license = {
      user: order.userId._id || order.userId,
      orderId: order._id,
      productName: product.name || (order.serviceDetails && order.serviceDetails.name) || 'Service',
      key: deliveredKey(order) || randomBytes(16).toString('hex'),
      activatedAt,
      expiryDate,
    };
    try {
      return await License.create(license);
    } catch (err) {
      if (err.code !== 11000) throw err;
      if (await License.exists({ orderId: order._id })) return null;
      // Deux clients ont reçu le même texte (ex. « OK ») : la clé doit rester unique, on la complète.
      return await License.create({ ...license, key: `${license.key} — commande ${String(order._id).slice(-6).toUpperCase()}` });
    }
  } catch (err) {
    console.error(`[LICENSE] Licence non créée (commande ${order._id}) :`, err.message);
    return null;
  }
}

module.exports = { createLicenseForOrder };
