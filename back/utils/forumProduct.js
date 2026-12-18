'use strict';
// Service de la boutique attaché à une publication du forum (bouton « Commander »).
// Le nom et le prix sont relus à chaque affichage : jamais de prix périmé, et un
// service retiré de la vente disparaît de lui-même des publications.
const mongoose = require('mongoose');
const Service = require('../models/Service');
const ProviderCatalogItem = require('../models/ProviderCatalogItem');

// Mêmes règles de visibilité que la page Services.
const ON_SALE_SERVICE = { active: { $ne: false } };
const ON_SALE_ITEM = { isPublished: true, available: true, removedAt: null, sellingPrice: { $ne: null } };

// Dans le catalogue, `price` est le coût fournisseur : seul `sellingPrice` est lu ici.
const readProducts = async (ids) => {
  const [services, items] = await Promise.all([
    Service.find({ _id: { $in: ids }, ...ON_SALE_SERVICE }).select('name price imageUrl translations').lean(),
    ProviderCatalogItem.find({ _id: { $in: ids }, ...ON_SALE_ITEM }).select('name sellingPrice imageUrl translations').lean(),
  ]);
  return [...services, ...items].map(p => ({
    _id:      p._id,
    name:     p.name,
    price:    p.sellingPrice ?? p.price,
    imageUrl: p.imageUrl || null,
    translations: { fr: { name: p.translations?.fr?.name || '' }, en: { name: p.translations?.en?.name || '' } },
  }));
};

// Service en vente portant cet identifiant, sinon null.
const findProduct = async (id) => {
  if (typeof id !== 'string' || !mongoose.isValidObjectId(id)) return null;
  return (await readProducts([id]))[0] || null;
};

// Remplace `productId` par `product` (ou null) dans une liste de publications.
const withProducts = async (threads) => {
  const ids = threads.map(t => t.productId).filter(Boolean);
  const products = ids.length ? await readProducts(ids) : [];
  const byId = new Map(products.map(p => [String(p._id), p]));
  return threads.map(({ productId, ...t }) => ({ ...t, product: byId.get(String(productId)) || null }));
};

module.exports = { findProduct, withProducts };
