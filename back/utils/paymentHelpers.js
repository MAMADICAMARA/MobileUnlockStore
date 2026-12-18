'use strict';
// Paiements en ligne : calcul des montants et crédit du compte après confirmation du service de paiement.

const crypto = require('crypto');
const User = require('../models/User');
const PaymentTransaction = require('../models/PaymentTransaction');
const PaymentProvider = require('../models/PaymentProvider');
const wallet = require('../services/wallet');
const { decrypt } = require('./encryption');
const { notifyUser, notifyAllAdmins } = require('./notifications');
const { sendRecharge } = require('./sendEmail');

const BASE_CURRENCIES = ['GNF', 'FG'];
const NO_CENTS = ['GNF', 'FG', 'XOF', 'XAF'];

const isBaseCurrency = (currency) => BASE_CURRENCIES.includes(String(currency || 'GNF').toUpperCase());
const hasCents = (currency) => !NO_CENTS.includes(String(currency || 'GNF').toUpperCase());
/** Écart accepté entre le montant attendu et le montant confirmé : l'arrondi du service, rien de plus. */
const toleranceOf = (currency) => (hasCents(currency) ? 0.01 : 1);
const formatFG = (n) => new Intl.NumberFormat('fr-FR').format(n);

const generateInternalRef = () => `TX-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

/** Ajoute la référence à une adresse de retour. */
const withRef = (url, ref) => {
  if (!url) return url;
  return `${url}${url.includes('?') ? '&' : '?'}ref=${ref}`;
};

const decryptApiKeys = (provider) => Object.fromEntries(
  ['key1', 'key2', 'key3', 'key4', 'webhookSecret'].map((name) => {
    const stored = provider.apiKeys && provider.apiKeys[name];
    return [name, stored ? decrypt(stored) : ''];
  }),
);

/**
 * FG crédités pour 1 unité de la devise du service. null = taux absent : sans lui, 10 USDT
 * deviendraient 10 FG, donc aucun paiement n'est accepté.
 */
function rateOf(provider) {
  if (isBaseCurrency(provider.limits.currency)) return 1;
  const rate = Number(provider.limits.exchangeRateToProviderCurrency);
  return Number.isFinite(rate) && rate > 1 ? rate : null;
}

/** Frais qui s'appliquent vraiment : ceux du service, sinon les frais généraux, dont la part fixe est en FG. */
function effectiveFees(provider, settings) {
  if (provider.fees?.enabled) return provider.fees;
  const general = settings.fees?.toObject ? settings.fees.toObject() : { ...(settings.fees || {}) };
  if (isBaseCurrency(provider.limits.currency)) return general;
  const rate = rateOf(provider);
  return { ...general, fixedAmount: rate ? wallet.roundMoney((general.fixedAmount || 0) / rate) : 0 };
}

/** Montants d'un paiement, arrondis à la précision de la devise (entier en GNF, centimes ailleurs). */
function calculateFees(amount, feesConfig, currency = 'GNF') {
  if (!feesConfig?.enabled) {
    return { fees: 0, type: null, percentage: 0, fixedAmount: 0, totalAmount: amount };
  }
  const { type, appliedTo } = feesConfig;
  const percentage = feesConfig.percentage || 0;
  const fixedAmount = feesConfig.fixedAmount || 0;
  let fees = 0;
  if (type === 'percentage' || type === 'both') fees += amount * (percentage / 100);
  if (type === 'fixed' || type === 'both') fees += fixedAmount;
  fees = hasCents(currency) ? wallet.roundMoney(fees) : Math.round(fees);
  return { fees, type, percentage, fixedAmount, totalAmount: appliedTo === 'client' ? wallet.roundMoney(amount + fees) : amount };
}

/** Paiement à examiner par un admin : signalé une seule fois, jamais crédité automatiquement. */
async function flagForReview(transaction, reason, message) {
  const { modifiedCount } = await PaymentTransaction.updateOne(
    { _id: transaction._id, credited: false, reviewReason: null },
    { $set: { reviewReason: reason, reviewMessage: message } },
  );
  if (!modifiedCount) return;
  console.error(`[PAIEMENT] ${transaction.internalRef} à vérifier : ${message}`);
  await notifyAllAdmins({ title: 'Paiement à vérifier', message: `Transaction ${transaction.internalRef} : ${message} Le client n'a pas été crédité.`, type: 'warning' });
}

/** Le solde est crédité : note le paiement comme terminé et prévient, une seule fois. */
async function markCredited(internalRef, rawResponse) {
const marked = await PaymentTransaction.findOneAndUpdate(
    { internalRef, credited: false },
    { $set: {
      status: 'completed', credited: true, creditedAt: new Date(), webhookReceivedAt: new Date(), webhookData: rawResponse,
      reviewReason: null, reviewMessage: null, autoCheck: false,
    } },
    { returnDocument: 'after' },
  ).lean();
  if (!marked) return false; // une confirmation simultanée a terminé avant nous

  const credited = formatFG(marked.amountCredited);
  await PaymentProvider.updateOne({ _id: marked.providerId }, { $inc: { 'stats.totalTransactions': 1, 'stats.totalAmount': marked.amountCredited } })
    .catch((err) => console.error('[PAIEMENT] Statistiques :', err.message));
  await notifyUser({ userId: marked.userId, title: '✅ Solde rechargé', message: `Votre solde a été crédité de ${credited} FG.`, type: 'success' });
  await notifyAllAdmins({ title: '💰 Recharge confirmée', message: `Transaction ${internalRef} confirmée — ${credited} FG crédités.`, type: 'success' });
  User.findById(marked.userId).select('name email language').lean()
    .then((user) => user && sendRecharge(user, marked.amountCredited))
    .catch((err) => console.error('[PAIEMENT] E-mail :', err.message));
  return true;
}

/** Crédit décidé par un admin après vérification. Même clé que la confirmation automatique : jamais deux crédits. */
async function creditReviewed({ internalRef, userId, amountCredited }) {
  await wallet.move({ key: `payment:${internalRef}`, userId, amount: amountCredited, type: 'payment', paymentRef: internalRef });
  await markCredited(internalRef, { source: 'admin' });
}

const FAILED = ['cancelled', 'failed', 'rejected', 'expired', 'error'];

/**
 * Point unique après une confirmation signée ou une vérification chez le service de paiement.
 * Un paiement confirmé est crédité même si la facture avait été notée expirée ou annulée avant.
 * Rejouer la même confirmation ne crédite jamais deux fois : la clé du porte-monnaie est la référence.
 * Une panne remonte à l'appelant, pour que le service renvoie sa confirmation.
 *
 * @returns {Promise<'not_found'|'provider_ref_mismatch'|'already_processed'|'failed'|'pending'|'amount_mismatch'|'rate_missing'|'account_missing'|'credited'>}
 */
async function confirmAndCredit({ internalRef, providerStatus, rawResponse, providerId, confirmedAmount, confirmedProviderRef }) {
  if (typeof internalRef !== 'string' || !internalRef) return 'not_found';
  let transaction = await PaymentTransaction.findOne({ internalRef }).lean();
  if (!transaction) return 'not_found';

  // Un service ne confirme que ses propres paiements.
  if (providerId && String(transaction.providerId) !== String(providerId)) {
    console.warn(`[SECURITY] Confirmation de ${internalRef} par un autre service de paiement : ignorée`);
    return 'not_found';
  }
  // Audit H-01 : la facture confirmée doit être celle de CETTE transaction, sinon un seul paiement
  // réel pourrait en créditer plusieurs du même montant.
  if (confirmedProviderRef != null) {
    const expected = transaction.providerOrderId || transaction.providerRef || null;
    if (!expected || String(confirmedProviderRef) !== String(expected)) {
      console.warn(`[SECURITY] Facture confirmée différente de celle de ${internalRef} : ignorée`);
      return 'provider_ref_mismatch';
    }
  }
  if (transaction.credited) return 'already_processed';

  if (FAILED.includes(providerStatus)) {
    const { modifiedCount } = await PaymentTransaction.updateOne(
      { internalRef, credited: false, status: 'pending' },
      { $set: { status: 'failed', webhookReceivedAt: new Date(), webhookData: rawResponse } },
    );
    if (!modifiedCount) return 'already_processed';
    await notifyUser({
      userId: transaction.userId, title: '❌ Paiement échoué',
      message: 'Votre paiement a échoué, expiré ou été annulé. Réessayez.', type: 'error',
    });
    return 'failed';
  }
  if (providerStatus !== 'completed') return 'pending'; // état intermédiaire : rien à décider

  const expectedAmount = transaction.amountInProviderCurrency ?? transaction.amountCharged;
  if (confirmedAmount != null) {
    const difference = Math.abs(Number(confirmedAmount) - expectedAmount);
    if (!(difference <= toleranceOf(transaction.currency) + 1e-9)) { // « ! <= » refuse aussi NaN
      await flagForReview(transaction, 'amount_mismatch', `${expectedAmount} ${transaction.currency} attendus, ${confirmedAmount} confirmés par le service de paiement.`);
      return 'amount_mismatch';
    }
  } else {
    console.warn(`[PAIEMENT] Montant non communiqué par le service (ref: ${internalRef})`);
  }

  // Paiement lancé avant l'enregistrement du taux : converti une seule fois, au taux actuel du service.
  if (!isBaseCurrency(transaction.currency) && !transaction.exchangeRate) {
    const provider = await PaymentProvider.findById(transaction.providerId).lean();
    const rate = provider && provider.limits.currency === transaction.currency ? rateOf(provider) : null;
    if (!rate) {
      await flagForReview(transaction, 'rate_missing', `payé en ${transaction.currency}, mais aucun taux de conversion n'est réglé.`);
      return 'rate_missing';
    }
    await PaymentTransaction.updateOne(
      { internalRef, credited: false, exchangeRate: null },
      { $set: { exchangeRate: rate, amountCredited: wallet.roundMoney(transaction.amountRequested * rate) } },
    );
    transaction = await PaymentTransaction.findOne({ internalRef }).lean();
  }

  try {
    await wallet.move({
      key: `payment:${internalRef}`, userId: transaction.userId, amount: transaction.amountCredited,
      type: 'payment', paymentRef: internalRef,
    });
  } catch (err) {
    if (!(err instanceof wallet.WalletError)) throw err;
    await flagForReview(transaction, 'account_missing', `crédit impossible (${err.message}).`);
    return 'account_missing';
  }

  return await markCredited(internalRef, rawResponse) ? 'credited' : 'already_processed';
}

module.exports = {
  generateInternalRef, decryptApiKeys, calculateFees, effectiveFees, rateOf, isBaseCurrency, hasCents,
  confirmAndCredit, creditReviewed, withRef,
};
