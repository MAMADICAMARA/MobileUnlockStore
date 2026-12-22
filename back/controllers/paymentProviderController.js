'use strict';
// Paiement en ligne, côté admin : réglages des services, frais, transactions.

const PaymentProvider = require('../models/PaymentProvider');
const PaymentTransaction = require('../models/PaymentTransaction');
const PaymentSettings = require('../models/PaymentSettings');
const { encrypt } = require('../utils/encryption');
const { decryptApiKeys, rateOf, creditReviewed } = require('../utils/paymentHelpers');
const { getPaymentService } = require('../services/payment');
const { logAdmin } = require('../utils/activityLogger');
const { BadRequest, isId, isObject, oneOf, pageOf, text } = require('../utils/input');

// Nouveau service : l'ajouter ici et dans services/payment/<slug>.js ; il apparaît dans l'admin au redémarrage.
const KNOWN_PROVIDERS = [
  { name: 'PayDunya',    slug: 'paydunya',   type: 'mobile_money', supportedMethods: ['Orange Money', 'MTN Mobile Money', 'Wave', 'Carte bancaire'] },
  { name: 'CinetPay',    slug: 'cinetpay',   type: 'mobile_money', supportedMethods: ['Orange Money', 'MTN', 'Moov', 'Wave'] },
  { name: 'Binance Pay', slug: 'binancepay', type: 'crypto',       supportedMethods: ['USDT', 'BNB', 'BTC'] },
  { name: 'Stripe',      slug: 'stripe',     type: 'card',         supportedMethods: ['Visa', 'Mastercard'] },
  { name: 'GsmPayme',    slug: 'gsmpayme',   type: 'crypto',       supportedMethods: ['USDT', 'Binance Pay', 'WaafiPay', 'eDahab', 'Telebirr'] },
];
const KEY_NAMES = ['key1', 'key2', 'key3', 'key4', 'webhookSecret'];
const CURRENCIES = ['GNF', 'XOF', 'USD', 'USDT', 'EUR', 'XAF'];
const TO_REVIEW = { reviewReason: { $ne: null }, reviewClosedAt: null, credited: false };
const STATUSES = ['pending', 'completed', 'failed', 'cancelled'];

exports.seedPaymentProviders = async () => {
  const config = { returnUrl: process.env.PAYMENT_SUCCESS_URL || '', cancelUrl: process.env.PAYMENT_CANCEL_URL || '' };
  for (const p of KNOWN_PROVIDERS) {
    await PaymentProvider.findOneAndUpdate({ slug: p.slug }, { $setOnInsert: { ...p, isActive: false, config } }, { upsert: true });
  }
};

/** Les clés ne repartent jamais vers le navigateur : seulement « configurée » ou non. */
function adminProvider(provider) {
  const { apiKeys = {}, ...rest } = provider.toObject();
  const has = Object.fromEntries(KEY_NAMES.map((k) => [`has${k[0].toUpperCase()}${k.slice(1)}`, Boolean(apiKeys[k])]));
  return { ...rest, apiKeys: has };
}

async function findProvider(req) {
  const provider = await PaymentProvider.findById(req.params.id);
  if (!provider) throw new BadRequest('Provider non trouvé.', { status: 404 });
  return provider;
}

// ─── Lecture stricte des réglages : seuls les champs connus, aux valeurs possibles, sont enregistrés ───

const bool = (value, label) => { if (typeof value !== 'boolean') throw new BadRequest(`${label} : oui ou non attendu.`); return value; };
const amount = (value, label, { min = 0, max = 1e12 } = {}) => {
  const n = ['number', 'string'].includes(typeof value) && value !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < min || n > max) throw new BadRequest(`${label} : nombre entre ${min} et ${max} attendu.`);
  return n;
};
const choice = (value, allowed, label) => { if (!allowed.includes(value)) throw new BadRequest(`${label} : valeur inconnue.`); return value; };
const url = (value, label) => {
  const clean = text(value, label, { max: 500 });
  if (clean && !/^https?:\/\/[^\s]+$/i.test(clean)) throw new BadRequest(`${label} : adresse commençant par http:// ou https:// attendue.`);
  return clean;
};
const section = (value, label) => { if (!isObject(value)) throw new BadRequest(`${label} : réglage invalide.`); return value; };

const FEES = {
  enabled: (v) => bool(v, 'Frais'),
  type: (v) => choice(v, ['percentage', 'fixed', 'both'], 'Type de frais'),
  percentage: (v) => amount(v, 'Pourcentage de frais', { max: 100 }),
  fixedAmount: (v) => amount(v, 'Frais fixes'),
  appliedTo: (v) => choice(v, ['client', 'admin'], 'Frais à la charge de'),
  displayToClient: (v) => bool(v, 'Affichage des frais'),
};
// null = « non réglé » (aucune valeur par défaut) : enregistrable, mais le service ne peut pas s'activer (assertReady).
const orUnset = (read) => (v) => (v === null ? null : read(v));
const LIMITS = {
  minAmount: orUnset((v) => amount(v, 'Montant minimum', { min: 0.01 })),
  maxAmount: orUnset((v) => amount(v, 'Montant maximum', { min: 0.01, max: 1e9 })),
  currency: (v) => choice(v, CURRENCIES, 'Devise'),
  exchangeRateToProviderCurrency: orUnset((v) => amount(v, 'Taux de conversion', { min: 0.000001 })),
};
const CONFIG = {
  returnUrl: (v) => url(v, 'URL de retour'),
  cancelUrl: (v) => url(v, 'URL d\'annulation'),
  extraParams: (v) => section(v || {}, 'Paramètres supplémentaires'),
};

/** Recopie dans « target », sous « prefix », les champs connus présents dans « input ». */
function applyKnown(target, prefix, rules, input) {
  for (const [name, read] of Object.entries(rules)) {
    if (input[name] !== undefined) target.set(`${prefix}.${name}`, read(input[name]));
  }
}

const list = (value, label, read, max = 30) => {
  if (!Array.isArray(value) || value.length > max) throw new BadRequest(`${label} : liste invalide.`);
  return value.map(read);
};

const positive = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;
/** Montants minimum et maximum saisis (aucune valeur par défaut). */
const limitsSet = (provider) => positive(provider.limits.minAmount) && positive(provider.limits.maxAmount);

/** Un service ne s'ouvre aux clients que s'il peut encaisser et convertir correctement. */
function assertReady(provider) {
  if (!provider.apiKeys?.key1) throw new BadRequest('Enregistrez d\'abord les clés API de ce service.');
  if (!rateOf(provider)) throw new BadRequest(`Réglez le taux de conversion : combien de GNF vaut 1 ${provider.limits.currency} ?`);
  if (!limitsSet(provider)) throw new BadRequest('Réglez le montant minimum et le montant maximum de ce service.');
}

exports.getProviderById = async (req, res) => {
  res.json({ success: true, data: adminProvider(await findProvider(req)) });
};

exports.updateProvider = async (req, res) => {
  const provider = await findProvider(req);
  const body = section(req.body, 'Service de paiement');

  if (body.logoUrl !== undefined) provider.logoUrl = url(body.logoUrl, 'Logo');
  if (body.environment !== undefined) provider.environment = choice(body.environment, ['sandbox', 'production'], 'Environnement');
  if (body.supportedMethods !== undefined) provider.supportedMethods = list(body.supportedMethods, 'Méthodes', (m) => text(m, 'Méthode', { max: 60 })).filter(Boolean);
  if (body.quickAmounts !== undefined) provider.quickAmounts = list(body.quickAmounts, 'Montants rapides', (a) => amount(a, 'Montant rapide')).filter(Boolean);
  if (body.limits !== undefined) applyKnown(provider, 'limits', LIMITS, section(body.limits, 'Limites'));
  if (body.fees !== undefined) applyKnown(provider, 'fees', FEES, section(body.fees, 'Frais'));
  if (body.config !== undefined) applyKnown(provider, 'config', CONFIG, section(body.config, 'Adresses'));
  if (body.apiKeys !== undefined) {
    const keys = section(body.apiKeys, 'Clés API');
    // Un champ vide ne change rien : le formulaire n'affiche jamais les clés enregistrées.
    for (const name of KEY_NAMES) {
      const value = text(keys[name], 'Clé API', { max: 2000 });
      if (value) provider.set(`apiKeys.${name}`, encrypt(value));
    }
  }
  if (limitsSet(provider) && provider.limits.maxAmount < provider.limits.minAmount) throw new BadRequest('Le montant maximum est inférieur au minimum.');
  if (body.isActive !== undefined) provider.isActive = bool(body.isActive, 'Statut');
  if (provider.isActive) assertReady(provider);

  const changed = provider.modifiedPaths().filter((path) => !path.includes('.') || path.startsWith('limits.'));
  await provider.save();
  await logAdmin(req, 'ADMIN_PAYMENT_PROVIDER_UPDATED', { provider: provider.slug, changed, isActive: provider.isActive });
  res.json({ success: true, data: adminProvider(provider) });
};

exports.toggleProvider = async (req, res) => {
  const provider = await findProvider(req);
  provider.isActive = !provider.isActive;
  if (provider.isActive) assertReady(provider);
  await provider.save();
  await logAdmin(req, 'ADMIN_PAYMENT_PROVIDER_TOGGLED', { provider: provider.slug, isActive: provider.isActive });
  res.json({ success: true, isActive: provider.isActive });
};

/** Vérifie les clés par une simple lecture : aucune facture n'est créée chez le service. */
exports.testProviderConnection = async (req, res) => {
  const provider = await findProvider(req);
  const apiKeys = decryptApiKeys(provider);
  if (!apiKeys.key1) return res.json({ success: false, message: 'Clés API incomplètes.' });
  try {
    const { ok, message } = await getPaymentService(provider.slug).testConnection({ provider, apiKeys });
    return res.json(ok
      ? { success: true, message: 'Connexion réussie, clés acceptées.' }
      : { success: false, message: `Refusé par ${provider.name}${message ? ` : ${String(message).slice(0, 200)}` : '.'}` });
  } catch (err) {
    console.warn(`[PAIEMENT] Test ${provider.slug} :`, err.message);
    return res.json({ success: false, message: `${provider.name} ne répond pas ou refuse ces clés.` });
  }
};

/** PUT /api/payments/settings */
exports.updateSettings = async (req, res) => {
  const body = section(req.body, 'Réglages');
  const settings = await PaymentSettings.getSettings();
  if (body.automaticPaymentEnabled !== undefined) settings.automaticPaymentEnabled = bool(body.automaticPaymentEnabled, 'Paiement automatique');
  if (body.fees !== undefined) applyKnown(settings, 'fees', FEES, section(body.fees, 'Frais'));
  settings.updatedBy = req.user._id;
  await settings.save();
  await logAdmin(req, 'ADMIN_PAYMENT_SETTINGS_UPDATED', { automaticPaymentEnabled: settings.automaticPaymentEnabled });
  res.json({ success: true, data: { automaticPaymentEnabled: settings.automaticPaymentEnabled, fees: settings.fees } });
};

/** GET /api/payments/transactions?providerId&status&review=1&page&limit */
exports.getAllTransactions = async (req, res) => {
  const { providerId } = req.query;
  if (providerId && !isId(providerId)) throw new BadRequest('Provider invalide.');
  const status = oneOf(req.query.status, STATUSES);
  const filter = {
    ...(providerId ? { providerId } : {}),
    ...(status ? { status } : {}),
    ...(req.query.review === '1' ? TO_REVIEW : {}),
  };
  const { limit, skip, describe } = pageOf(req.query);
  const [data, total, stats, toReview] = await Promise.all([
    PaymentTransaction.find(filter).select('-webhookData -providerResponse')
      .populate('userId', 'name email').populate('providerId', 'name slug').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    PaymentTransaction.countDocuments(filter),
    PaymentTransaction.aggregate([{ $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: { $cond: ['$credited', '$amountCredited', 0] } } } }]),
    PaymentTransaction.countDocuments(TO_REVIEW),
  ]);
  res.json({ success: true, data, stats, toReview, pagination: describe(total) });
};

exports.getTransactionById = async (req, res) => {
  const transaction = await PaymentTransaction.findById(req.params.id)
    .populate('userId', 'name email').populate('providerId', 'name slug').lean();
  if (!transaction) throw new BadRequest('Transaction non trouvée.', { status: 404 });
  res.json({ success: true, data: transaction });
};

/** PATCH /api/payments/transactions/:id/review { credit } — l'admin a vérifié chez le service de paiement. */
exports.closeReview = async (req, res) => {
  const credit = bool(req.body.credit, 'Décision');
  const transaction = await PaymentTransaction.findOne({ _id: req.params.id, ...TO_REVIEW }).lean();
  if (!transaction) throw new BadRequest('Ce paiement n\'est plus à vérifier.', { status: 409 });
  if (credit) {
    if (!transaction.exchangeRate && !/^(GNF|FG)$/.test(transaction.currency)) {
      throw new BadRequest('Montant en FG inconnu pour ce paiement : utilisez la recharge manuelle, puis classez-le.');
    }
    await creditReviewed(transaction);
  } else {
    await PaymentTransaction.updateOne({ _id: transaction._id, ...TO_REVIEW }, { $set: { reviewClosedAt: new Date(), autoCheck: false, status: 'failed' } });
  }
  await logAdmin(req, 'ADMIN_PAYMENT_REVIEWED', { internalRef: transaction.internalRef, credited: credit, amount: credit ? transaction.amountCredited : 0 });
  res.json({ success: true, message: credit ? 'Client crédité.' : 'Paiement classé sans crédit.' });
};
