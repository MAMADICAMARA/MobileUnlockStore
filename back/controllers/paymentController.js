'use strict';
// Paiement en ligne, côté client.

const PaymentProvider = require('../models/PaymentProvider');
const PaymentTransaction = require('../models/PaymentTransaction');
const PaymentSettings = require('../models/PaymentSettings');
const wallet = require('../services/wallet');
const { getPaymentService } = require('../services/payment');
const { checkNow, firstCheckAt } = require('../services/payment/catchUp');
const { BadRequest, isId } = require('../utils/input');
const {
  generateInternalRef, decryptApiKeys, calculateFees, effectiveFees, rateOf, isBaseCurrency, withRef,
} = require('../utils/paymentHelpers');

const RECHECK_AFTER_MS = 5_000;
const CHECKABLE_FOR_MS = 72 * 60 * 60_000;

/** Ce qu'un client voit d'un moyen de paiement ; les frais sont ceux qui s'appliqueront vraiment. */
const publicProvider = (provider, settings) => ({
  _id: provider._id, name: provider.name, slug: provider.slug, type: provider.type, isActive: provider.isActive,
  supportedMethods: provider.supportedMethods, logoUrl: provider.logoUrl, limits: provider.limits,
  fees: effectiveFees(provider, settings), quickAmounts: provider.quickAmounts,
});

/** Ce qu'un client voit de son paiement : jamais les réponses brutes du service. */
function publicTransaction(tx) {
  const p = tx.providerId && tx.providerId.slug ? tx.providerId : null;
  const converted = isBaseCurrency(tx.currency) || Boolean(tx.exchangeRate) || tx.credited;
  return {
    _id: tx._id, internalRef: tx.internalRef, status: tx.status, currency: tx.currency,
    providerId: p && { _id: p._id, name: p.name, slug: p.slug, type: p.type, logoUrl: p.logoUrl },
    amount: tx.amount, amountRequested: tx.amountRequested, amountCharged: tx.amountCharged, fees: tx.fees,
    amountCredited: converted ? tx.amountCredited : null, // toujours en FG
    credited: tx.credited, creditedAt: tx.creditedAt, underReview: Boolean(tx.reviewReason) && !tx.credited,
    paymentUrl: tx.status === 'pending' ? tx.paymentUrl : null,
    createdAt: tx.createdAt, updatedAt: tx.updatedAt,
  };
}

/** GET /api/payments/providers — client : services actifs ; admin : tous, sans les clés. */
exports.getAllProviders = async (req, res) => {
  const isAdmin = req.user.role === 'admin';
  const providers = await PaymentProvider.find(isAdmin ? {} : { isActive: true }).sort({ name: 1 }).lean();
  if (isAdmin) return res.json({ success: true, data: providers.map(({ apiKeys, ...provider }) => provider) });
  const settings = await PaymentSettings.getSettings();
  return res.json({ success: true, data: providers.map((p) => publicProvider(p, settings)) });
};

/** GET /api/payments/settings — public : le client doit savoir si le paiement en ligne est ouvert. */
exports.getSettings = async (req, res) => {
  const { automaticPaymentEnabled, fees } = await PaymentSettings.getSettings();
  res.json({ success: true, data: { automaticPaymentEnabled, fees } });
};

function readAmount(value) {
  const raw = ['string', 'number'].includes(typeof value) && value !== '' ? Number(value) : NaN;
  if (!Number.isFinite(raw) || raw <= 0) throw new BadRequest('Montant invalide.');
  if (Math.abs(Math.round(raw * 100) - raw * 100) > 1e-3) throw new BadRequest('Le montant ne peut pas avoir plus de 2 décimales.');
  if (raw > 1_000_000_000) throw new BadRequest('Montant trop élevé.');
  return Math.round(raw * 100) / 100;
}

/** POST /api/payments/initiate { providerId, amount } — amount dans la devise du service. */
exports.initiatePayment = async (req, res) => {
  const { providerId } = req.body;
  const settings = await PaymentSettings.getSettings();
  if (!settings.automaticPaymentEnabled) throw new BadRequest('Le paiement automatique n\'est pas activé.');
  if (!isId(providerId)) throw new BadRequest('Provider invalide.');
  const amount = readAmount(req.body.amount);

  const provider = await PaymentProvider.findById(providerId);
  const rate = provider && rateOf(provider);
  if (provider && provider.isActive && !rate) {
    console.error(`[PAIEMENT] ${provider.slug} : taux de conversion ${provider.limits.currency} → FG non réglé, paiement refusé`);
  }
  if (!provider || !provider.isActive || !provider.apiKeys?.key1 || !rate) {
    throw new BadRequest('Ce provider de paiement n\'est pas disponible.');
  }
  const { minAmount, maxAmount, currency } = provider.limits;
  // Strict (ADR-002) : sans minimum et maximum saisis en base, aucun paiement (pas de valeur de secours).
  const limitsSet = [minAmount, maxAmount].every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0);
  if (!limitsSet) {
    console.error(`[PAIEMENT] ${provider.slug} : montant minimum ou maximum non réglé, paiement refusé`);
    throw new BadRequest('Ce provider de paiement n\'est pas disponible.');
  }
  if (amount < minAmount || amount > maxAmount) {
    throw new BadRequest(`Le montant doit être compris entre ${minAmount} et ${maxAmount} ${currency}.`);
  }

  const { fees, type, percentage, fixedAmount, totalAmount } = calculateFees(amount, effectiveFees(provider, settings), currency);
  const internalRef = generateInternalRef();
  const transaction = await PaymentTransaction.create({
    userId: req.user._id,
    providerId: provider._id,
    amount,
    amountInProviderCurrency: isBaseCurrency(currency) ? null : totalAmount,
    currency,
    internalRef,
    amountRequested: amount,
    amountCharged: totalAmount,
    amountCredited: wallet.roundMoney(amount * rate),
    exchangeRate: rate,
    fees: { amount: fees, type, percentage, fixedAmount },
  });

  const { config } = provider.toObject();
  const providerWithUrls = {
    ...provider.toObject(),
    config: {
      ...config,
      returnUrl: withRef(config.returnUrl, internalRef),
      cancelUrl: withRef(config.cancelUrl, internalRef),
      extraParams: { ...config.extraParams, webhookUrl: `${process.env.SITE_BASE_URL}/api/payments/webhook/${provider.slug}` },
    },
  };

  let result;
  try {
    result = await getPaymentService(provider.slug).initiate({ transaction, provider: providerWithUrls, apiKeys: decryptApiKeys(provider) });
    if (!result.paymentUrl) throw new Error('aucune page de paiement reçue');
  } catch (err) {
    console.error(`[PAIEMENT] ${provider.slug} n'a pas ouvert la facture ${internalRef} :`, err.message);
    await PaymentTransaction.updateOne({ _id: transaction._id }, { $set: { status: 'cancelled' } });
    return res.status(502).json({ success: false, message: 'Le service de paiement ne répond pas. Aucun montant n\'a été débité ; réessayez dans un instant.' });
  }

  Object.assign(transaction, {
    paymentUrl: result.paymentUrl, providerRef: result.providerRef, providerOrderId: result.providerOrderId,
    providerResponse: result.raw, autoCheck: true, nextCheckAt: firstCheckAt(),
  });
  await transaction.save();
  return res.status(201).json({ success: true, paymentUrl: result.paymentUrl, internalRef });
};

/** GET /api/payments/status/:transactionId (internalRef) — relit l'état chez le service si besoin. */
exports.verifyPaymentStatus = async (req, res) => {
  const find = () => PaymentTransaction.findOne({ internalRef: String(req.params.transactionId) }).populate('providerId', 'name slug type logoUrl').lean();
  let transaction = await find();
  const isMine = transaction && String(transaction.userId) === String(req.user._id);
  if (!transaction || (!isMine && req.user.role !== 'admin')) throw new BadRequest('Transaction non trouvée.', { status: 404 });

  // Une facture notée échouée peut avoir été payée juste après : elle est relue aussi.
  const age = Date.now() - transaction.createdAt;
  if (!transaction.credited && !transaction.reviewReason && transaction.paymentUrl && age < CHECKABLE_FOR_MS) {
    const { modifiedCount } = await PaymentTransaction.updateOne(
      { _id: transaction._id, $or: [{ lastCheckAt: null }, { lastCheckAt: { $lt: new Date(Date.now() - RECHECK_AFTER_MS) } }] },
      { $set: { lastCheckAt: new Date() } },
    );
    if (modifiedCount) {
      await checkNow({ ...transaction, providerId: transaction.providerId?._id })
        .catch((err) => console.warn(`[PAIEMENT] ${transaction.internalRef} non relu :`, err.message));
      transaction = await find();
    }
  }
  res.json({ success: true, data: publicTransaction(transaction) });
};

/** GET /api/payments/my-transactions */
exports.getMyTransactions = async (req, res) => {
  const transactions = await PaymentTransaction.find({ userId: req.user._id })
    .populate('providerId', 'name slug type logoUrl').sort({ createdAt: -1 }).limit(500).lean();
  res.json({ success: true, data: transactions.map(publicTransaction) });
};
