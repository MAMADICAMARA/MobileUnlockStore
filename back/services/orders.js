'use strict';
// Création d'une commande : contrôler → débiter → enregistrer, une seule fois par envoi du client.
//
// Le débit et la commande partagent le même identifiant, inscrit dans le journal AVANT le débit :
//  - deux envois identiques (double clic, réseau lent) aboutissent à la même commande ;
//  - si la commande n'a pas pu être enregistrée, l'achat est rendu tout de suite, ou par
//    services/walletRecovery.js si le serveur s'est arrêté entre les deux.

const mongoose = require('mongoose');
const { randomBytes } = require('crypto');
const Order = require('../models/Order');
const Service = require('../models/Service');
const ProviderService = require('../models/ProviderService');
const ProviderCatalogItem = require('../models/ProviderCatalogItem');
const BalanceMovement = require('../models/BalanceMovement');
const wallet = require('./wallet');
const { voidPurchase } = require('./walletRecovery');
const { engineStart, recordEnqueued } = require('./providerEngine/dispatcher');
const { OrderRefused, catalogRules, serviceRules, readOrderInput, storableName } = require('./orderInput');
const { sealSecrets } = require('../utils/orderSecrets');
const { coversCost } = require('./finance/pricing');
const { currentRates } = require('./finance/rates');
const { pricingNow } = require('./finance/repricing');
const { currentSettings, durations } = require('./finance/settings');
const Provider = require('../models/Provider');

const KEY_PATTERN = /^[\w:-]{8,100}$/;
const MAX_INPUT_BYTES = 4096;
const WAIT_MS = 300;
const WAIT_TRIES = 10;

const validId = (id) => typeof id === 'string' && mongoose.isValidObjectId(id);
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function readCatalogProduct(catalogItemId) {
  const item = validId(catalogItemId) ? await ProviderCatalogItem.findById(catalogItemId).lean() : null;
  if (!item) throw new OrderRefused(404, 'Produit introuvable');
  if (!item.isPublished) throw new OrderRefused(400, 'Ce produit n\'est pas disponible');
  if (!item.available || item.removedAt) throw new OrderRefused(400, 'Produit temporairement indisponible');
  if (!Number.isFinite(item.sellingPrice)) throw new OrderRefused(400, 'Prix de vente non configuré pour ce produit');
  const settings = await currentSettings();
  if (!settings) {
    console.warn(`[PRICING] Vente refusée : paramètres financiers non configurés (« ${item.name} »)`);
    throw priceUpdating();
  }
  await assertPricesFresh(item.providerId, settings);
  const priced = await assertExactPrice(item, settings);
  return {
    pricing: { ...priced, item },
    name: item.name,
    price: item.sellingPrice,
    category: item.publishedCategory || categoryOfType(item.serviceType),
    rules: catalogRules(item),
    ref: { catalogItemId: item._id },
    link: { providerId: item.providerId, providerServiceCode: String(item.externalId) },
  };
}

/**
 * Dernier contrôle avant de débiter, strict (ADR-002) : le produit est tarifé (bénéfice défini, non bloqué)
 * et son prix de vente est EXACTEMENT celui que donnent les paramètres et les taux en vigueur.
 * Tout écart (taux ou paramètres changés sans recalcul, ancien produit jamais tarifé, coût incalculable)
 * refuse la vente : on ne vend jamais à un prix que les règles du moment ne produisent pas.
 */
async function assertExactPrice(item, settings) {
  const refuse = (detail) => {
    console.warn(`[PRICING] Vente refusée : « ${item.name} » (${item._id}) prix ${item.sellingPrice} — ${detail}`);
    return priceUpdating();
  };
  if (!item.pricing || !item.pricing.benefitMode) throw refuse('produit jamais tarifé (bénéfice non défini)');
  if (item.pricing.blockedReason) throw refuse(`produit bloqué (${item.pricing.blockedReason})`);
  const rates = await currentRates();
  let expected;
  try {
    expected = pricingNow(item, rates, settings);
  } catch (err) {
    if (err.name !== 'PricingError') throw err;
    throw refuse(`prix incalculable (${err.code})`);
  }
  if (expected.sellingPriceGnf !== item.sellingPrice) throw refuse(`prix attendu ${expected.sellingPriceGnf} (recalcul nécessaire)`);
  if (!coversCost(item.sellingPrice, expected.markedCostGnf)) throw refuse(`coût majoré ${expected.markedCostGnf}`); // défense en profondeur
  return { cost: expected, rates, settings };
}

const priceUpdating = () => new OrderRefused(400, 'Produit temporairement indisponible : son prix est en cours de mise à jour.', { code: 'PRICE_UPDATING' });

/**
 * Prix fiables seulement si le catalogue du fournisseur est à jour : pas de changement massif en attente
 * de vérification, et une synchronisation réussie dans le délai de péremption des paramètres financiers.
 * Strict : un fournisseur sans aucune synchronisation réussie est périmé.
 */
async function assertPricesFresh(providerId, settings, now = new Date()) {
  const provider = await Provider.findById(providerId).select('catalogSync').lean();
  const sync = (provider && provider.catalogSync) || {};
  if (sync.pricingHold && sync.pricingHold.active) throw priceUpdating();
  const last = sync.lastSuccessAt || sync.lastSyncAt;
  if (!last || now.getTime() - new Date(last).getTime() > durations(settings.values).staleAfterMs) {
    console.warn(`[PRICING] Vente refusée : catalogue du fournisseur ${providerId} ${last ? `non synchronisé depuis ${new Date(last).toISOString()}` : 'jamais synchronisé'}`);
    throw priceUpdating();
  }
}

/** Instantané financier figé sur la commande (cahier des charges §8). null pour un service hors catalogue fournisseur. */
function financialSnapshot(pricing, { unitPrice, quantity, amount }) {
  if (!pricing) return null;
  const { cost, rates, settings, item } = pricing;
  const markedCostTotalGnf = cost.markedCostGnf * quantity;
  return {
    sourcePrice: cost.sourcePrice, sourceCurrency: cost.sourceCurrency, rateGnf: cost.rateGnf,
    rates: { USD: rates.USD ? rates.USD.rateGnf : null, USDT: rates.USDT ? rates.USDT.rateGnf : null },
    convertedGnf: cost.convertedGnf, markupBps: cost.markupBps, markupGnf: cost.markupGnf, markedCostGnf: cost.markedCostGnf,
    benefitMode: (item.pricing && item.pricing.benefitMode) || null,
    benefitValue: item.pricing && item.pricing.benefitMode ? item.pricing.benefitValue : null,
    sellingPriceGnf: unitPrice, quantity, markedCostTotalGnf, amountGnf: amount,
    estimatedProfitGnf: amount - markedCostTotalGnf, clientFeesGnf: null, settingsVersion: settings.version, recordedAt: new Date(),
  };
}

/** Produit publié sans catégorie choisie par l'admin : déduite du type annoncé par le fournisseur. */
function categoryOfType(serviceType) {
  const type = String(serviceType || '').toLowerCase().trim();
  if (type === '1' || type.startsWith('server')) return 'Server';
  if (type === '2' || type.startsWith('remote') || type.startsWith('rental')) return 'Rental';
  return 'IMEI';
}

async function readServiceProduct(serviceId) {
  const service = validId(serviceId) ? await Service.findById(serviceId).lean() : null;
  if (!service) throw new OrderRefused(404, 'Service non trouvé');
  if (service.active === false) throw new OrderRefused(400, 'Ce service n\'est pas disponible actuellement.');
  const link = await ProviderService.findOne({ serviceId: service._id, isActive: true }).sort({ isPrimary: -1, priority: 1 }).lean();
  return {
    name: service.name,
    price: service.price,
    category: service.category,
    rules: serviceRules(service),
    ref: { serviceId: service._id },
    link: link && link.providerServiceCode ? { providerId: link.providerId, providerServiceCode: link.providerServiceCode } : null,
  };
}

/** Débit de l'achat. Rejoué avec la même clé, il ne débite rien et rend l'identifiant de la première commande. */
async function debit({ userId, amount, key, name }) {
  const orderId = new mongoose.Types.ObjectId();
  if (amount === 0) return { orderId, duplicate: false, balance: await wallet.balanceOf(userId) };
  try {
    const result = await wallet.move({
      key: key ? `order:${userId}:${key}` : `order:${orderId}`,
      userId, amount: -amount, type: 'purchase', orderId, note: name,
    });
    return { orderId: result.movement.orderId, duplicate: result.duplicate, balance: result.balance };
  } catch (err) {
    if (err.code === wallet.WALLET_ERROR.INSUFFICIENT_FUNDS) throw new OrderRefused(400, 'Solde insuffisant', { code: 'INSUFFICIENT_FUNDS' });
    if (err.code === wallet.WALLET_ERROR.USER_NOT_FOUND) throw new OrderRefused(404, 'Utilisateur non trouvé');
    if (err.code === wallet.WALLET_ERROR.KEY_REUSED) {
      throw new OrderRefused(409, 'Cette commande a déjà été envoyée avec d\'autres informations. Vérifiez « Mes commandes » avant de recommencer.', { code: 'ORDER_KEY_REUSED' });
    }
    throw err;
  }
}

/** Un envoi identique a déjà débité le client : on attend sa commande au lieu d'en créer une seconde. */
async function waitForOrder(orderId) {
  for (let i = 0; i < WAIT_TRIES; i++) {
    const order = await Order.findById(orderId);
    if (order) return order;
    await pause(WAIT_MS);
  }
  if (await BalanceMovement.exists({ idempotencyKey: `order-void:${orderId}` })) {
    throw new OrderRefused(409, 'Cette commande n\'a pas pu être enregistrée et votre solde a été rétabli. Vous pouvez recommencer.', { code: 'ORDER_VOIDED' });
  }
  throw new OrderRefused(409, 'Cette commande est déjà en cours d\'enregistrement. Consultez « Mes commandes » dans un instant.', { code: 'ORDER_IN_PROGRESS' });
}

/**
 * @param {{userId:*, serviceId?:string, catalogItemId?:string, userSubmittedData?:Object, quantity?:*, idempotencyKey?:string}} input
 * @returns {Promise<{order:Object, duplicate:boolean, balance:number}>}
 * @throws {OrderRefused} refus destiné au client (httpStatus, message)
 */
async function createOrder({ userId, serviceId, catalogItemId, userSubmittedData, quantity, idempotencyKey, expectedUnitPrice }) {
  if (!serviceId && !catalogItemId) throw new OrderRefused(400, 'serviceId ou catalogItemId requis');
  if (idempotencyKey && !(typeof idempotencyKey === 'string' && KEY_PATTERN.test(idempotencyKey))) throw new OrderRefused(400, 'Clé de commande invalide.');
  if (JSON.stringify(userSubmittedData || {}).length > MAX_INPUT_BYTES) {
    throw new OrderRefused(400, 'Les données soumises dépassent la taille maximale autorisée (4 Ko).');
  }

  const known = idempotencyKey ? await Order.findOne({ idempotencyKey, userId }) : null;
  if (known) return { order: known, duplicate: true, balance: await wallet.balanceOf(userId) };

  const product = catalogItemId ? await readCatalogProduct(catalogItemId) : await readServiceProduct(serviceId);
  assertExpectedPrice(expectedUnitPrice, product.price);
  const input = readOrderInput(product.rules, userSubmittedData, quantity);
  const amount = wallet.roundMoney(product.price * input.quantity);
  const financial = financialSnapshot(product.pricing, { unitPrice: product.price, quantity: input.quantity, amount });

  const paid = await debit({ userId, amount, key: idempotencyKey, name: product.name });
  if (paid.duplicate) return { order: await waitForOrder(paid.orderId), duplicate: true, balance: paid.balance };

  try {
    const order = await Order.create({
      _id: paid.orderId,
      userId,
      ...product.ref,
      ...(product.link ? engineStart(product.link) : {}),
      serviceDetails: { name: product.name, price: product.price, category: product.category },
      userSubmittedData: sealSecrets(input.data, product.rules.fields.filter((f) => f.type === 'password').map((f) => storableName(f.name))),
      amount,
      quantity: input.quantity,
      ...(financial ? { financial } : {}),
      transactionId: `TXN-${Date.now()}-${randomBytes(4).toString('hex').toUpperCase()}`,
      status: 'En cours',
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });
    if (product.link) await recordEnqueued({ orderId: order._id, ...product.link });
    return { order, duplicate: false, balance: paid.balance };
  } catch (err) {
    // Base coupée pendant la vérification : l'erreur remonte, walletRecovery rendra l'argent si besoin.
    const saved = await Order.findOne(idempotencyKey ? { $or: [{ _id: paid.orderId }, { idempotencyKey, userId }] } : { _id: paid.orderId });
    if (!saved || String(saved._id) !== String(paid.orderId)) {
      if (amount > 0) await voidPurchase({ orderId: paid.orderId, userId, amount: -amount });
    }
    if (saved) return { order: saved, duplicate: true, balance: await wallet.balanceOf(userId) };
    console.error('[ORDER] Commande non enregistrée, solde rétabli :', err.message);
    throw new OrderRefused(500, 'La commande n\'a pas pu être enregistrée. Votre solde n\'a pas été débité.');
  }
}

/**
 * Prix que le client a vu. S'il a changé entre-temps (synchronisation), rien n'est débité :
 * le client confirme le nouveau prix. Paramètre facultatif (anciens écrans).
 */
function assertExpectedPrice(expected, current) {
  if (expected === undefined || expected === null) return;
  const value = typeof expected === 'string' && expected.trim() !== '' ? Number(expected) : expected;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new OrderRefused(400, 'Prix attendu invalide.');
  if (value !== current) {
    throw new OrderRefused(409, `Le prix de ce produit vient de changer : ${new Intl.NumberFormat('fr-FR').format(current)} FG. Confirmez pour commander à ce prix.`,
      { code: 'PRICE_CHANGED', currentUnitPrice: current });
  }
}

module.exports = { createOrder, OrderRefused };
