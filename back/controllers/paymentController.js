// back/controllers/paymentController.js
const User = require('../models/User');
const PaymentProvider    = require('../models/PaymentProvider');
const PaymentTransaction = require('../models/PaymentTransaction');
const PaymentSettings    = require('../models/PaymentSettings');
const { getPaymentService } = require('../services/payment');
const { generateInternalRef, decryptApiKeys, calculateFees, withRef } = require('../utils/paymentHelpers');

// ════════════════════════════════════════════════════════════════════════
// SYSTÈME DE PAIEMENT AUTOMATIQUE (providers configurables) — NOUVEAU
// ════════════════════════════════════════════════════════════════════════

const sanitizeProvider = (provider, isAdmin = false) => {
  const obj = provider.toObject ? provider.toObject() : { ...provider };
  delete obj.apiKeys;
  if (!isAdmin) {
    return {
      _id:              obj._id,
      name:             obj.name,
      slug:             obj.slug,
      type:             obj.type,
      isActive:         obj.isActive,
      supportedMethods: obj.supportedMethods,
      logoUrl:          obj.logoUrl,
      limits:           obj.limits,
      fees:             obj.fees,
      quickAmounts:     obj.quickAmounts,
    };
  }
  return obj;
};

/**
 * @desc  Liste des providers de paiement — admin voit tout, client ne voit
 *        que les providers actifs (et sans les clés API).
 * @route GET /api/payments/providers
 * @access Private (client ou admin)
 */
exports.getAllProviders = async (req, res) => {
  try {
    const isAdmin = req.user.role === 'admin';
    const filter = isAdmin ? {} : { isActive: true };
    const providers = await PaymentProvider.find(filter).sort({ name: 1 });
    res.json({ success: true, data: providers.map(p => sanitizeProvider(p, isAdmin)) });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur lors du chargement des providers.' });
  }
};

/**
 * @desc  Paramètres généraux du paiement automatique (interrupteur + frais)
 * @route GET /api/payments/settings
 * @access Public (le client doit savoir si l'auto-paiement est activé)
 */
exports.getSettings = async (req, res) => {
  try {
    const settings = await PaymentSettings.getSettings();
    res.json({ success: true, data: settings });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur lors du chargement des paramètres.' });
  }
};

/**
 * @desc  Initier un paiement automatique
 * @route POST /api/payments/initiate
 * @body  { providerId, amount }
 * @access Private (client)
 */
exports.initiatePayment = async (req, res) => {
  try {
    const settings = await PaymentSettings.getSettings();
    if (!settings.automaticPaymentEnabled) {
      return res.status(400).json({ success: false, message: 'Le paiement automatique n\'est pas activé.' });
    }

    const { providerId, amount } = req.body;

    // ── Validation stricte ──────────────────────────────────────────────
    // providerId : doit être un ObjectId MongoDB valide
    if (!providerId || !/^[a-f\d]{24}$/i.test(String(providerId))) {
      return res.status(400).json({ success: false, message: 'Provider invalide.' });
    }
    const rawAmount = Number(amount);
    // amount : nombre fini, positif, pas NaN/Infinity, pas de trick JS
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Montant invalide.' });
    }
    // Montant monétaire : les décimales sont autorisées, mais au plus 2 chiffres après la virgule
    // (précision monétaire standard ; évite d'accumuler des erreurs de virgule flottante sur le solde).
    // Tolérance 1e-3 : au-dessus du bruit flottant de x*100 sur de grands montants, bien sous 0.1
    // (le plus petit « signal » d'une 3e décimale), donc aucun faux rejet ni faux accept.
    if (Math.abs(Math.round(rawAmount * 100) - rawAmount * 100) > 1e-3) {
      return res.status(400).json({ success: false, message: 'Le montant ne peut pas avoir plus de 2 décimales.' });
    }
    const parsedAmount = Math.round(rawAmount * 100) / 100;
    // Pas de valeur absurde (> 1 milliard dans n'importe quelle devise)
    if (parsedAmount > 1_000_000_000) {
      return res.status(400).json({ success: false, message: 'Montant trop élevé.' });
    }

    const provider = await PaymentProvider.findById(providerId);
    // Provider doit exister ET être actif ET avoir ses clés configurées
    if (!provider || !provider.isActive || !provider.apiKeys?.key1) {
      return res.status(400).json({ success: false, message: 'Ce provider de paiement n\'est pas disponible.' });
    }
    // Vérification des limites du provider
    if (parsedAmount < provider.limits.minAmount || parsedAmount > provider.limits.maxAmount) {
      return res.status(400).json({
        success: false,
        message: `Le montant doit être compris entre ${provider.limits.minAmount} et ${provider.limits.maxAmount} ${provider.limits.currency}.`,
      });
    }
    // Frais du provider en priorité, frais globaux en fallback
    const activeFeesConfig = provider.fees?.enabled ? provider.fees : settings.fees;
    const { fees, type, percentage, fixedAmount, totalAmount } = calculateFees(parsedAmount, activeFeesConfig);
    const internalRef = generateInternalRef();
    // Si le provider accepte une devise autre que GNF, le client saisit
    // directement dans cette devise (USD pour GsmPayme, etc.) — pas de conversion.
    const amountInProviderCurrency = provider.limits.currency === 'GNF' ? null : Math.round(totalAmount * 100) / 100;

    const transaction = await PaymentTransaction.create({
      userId: req.user._id,
      providerId: provider._id,
      amount: parsedAmount,
      amountInProviderCurrency,
      currency: provider.limits.currency,
      internalRef,
      amountRequested: parsedAmount,
      amountCharged: totalAmount,
      amountCredited: parsedAmount,
      fees: { amount: fees, type, percentage, fixedAmount },
    });

    const service = getPaymentService(provider.slug);
    const apiKeys = decryptApiKeys(provider);
    const webhookUrl = `${process.env.SITE_BASE_URL}/api/payments/webhook/${provider.slug}`;
    const providerWithWebhook = {
      ...provider.toObject(),
      config: {
        ...provider.config,
        returnUrl: withRef(provider.config.returnUrl, internalRef),
        cancelUrl: withRef(provider.config.cancelUrl, internalRef),
        extraParams: { ...provider.config.extraParams, webhookUrl },
      },
    };

    const result = await service.initiate({ transaction, provider: providerWithWebhook, apiKeys });

    transaction.paymentUrl      = result.paymentUrl;
    transaction.providerRef     = result.providerRef;
    transaction.providerOrderId = result.providerOrderId;
    transaction.providerResponse = result.raw;
    await transaction.save();

    res.status(201).json({ success: true, paymentUrl: result.paymentUrl, internalRef });
  } catch (error) {
    console.error('❌ Erreur initiatePayment:', error.message);
    res.status(500).json({ success: false, message: error.message || 'Erreur lors de l\'initiation du paiement.' });
  }
};

/**
 * @desc  Vérifier le statut d'une transaction (utilisé par les pages de retour)
 * @route GET /api/payments/status/:transactionId
 * @access Private (propriétaire ou admin)
 */
exports.verifyPaymentStatus = async (req, res) => {
  try {
    const transaction = await PaymentTransaction.findOne({ internalRef: req.params.transactionId }).populate('providerId', 'name slug');
    if (!transaction) return res.status(404).json({ success: false, message: 'Transaction non trouvée.' });

    if (transaction.userId.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Accès non autorisé.' });
    }

    // Si toujours en attente, on interroge le provider pour rafraîchir (utile
    // pour les redirections de retour, avant qu'un éventuel webhook n'arrive).
    if (transaction.status === 'pending') {
      try {
        const provider = await PaymentProvider.findById(transaction.providerId);
        const service = getPaymentService(provider.slug);
        const apiKeys = decryptApiKeys(provider);
        const { confirmAndCredit } = require('../utils/paymentHelpers');
        const { status } = await service.checkStatus({ transaction, provider, apiKeys });
        if (status !== 'pending') {
          await confirmAndCredit({ internalRef: transaction.internalRef, providerStatus: status, rawResponse: { source: 'status-check' }, providerId: provider._id });
        }
      } catch (err) {
        console.warn('[PAYMENT] Vérification statut échouée (non bloquant):', err.message);
      }
    }

    const fresh = await PaymentTransaction.findOne({ internalRef: req.params.transactionId });
    res.json({ success: true, data: fresh });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur lors de la vérification du statut.' });
  }
};

/**
 * @desc  Historique des transactions de paiement du client connecté
 * @route GET /api/payments/my-transactions
 * @access Private (client)
 */
exports.getMyTransactions = async (req, res) => {
  try {
    const transactions = await PaymentTransaction.find({ userId: req.user._id })
      .populate('providerId', 'name slug type logoUrl')
      .select('-webhookData -providerResponse')
      .sort({ createdAt: -1 });
    res.json({ success: true, data: transactions });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur lors du chargement de l\'historique.' });
  }
};
