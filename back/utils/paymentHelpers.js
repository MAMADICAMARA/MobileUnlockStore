// back/utils/paymentHelpers.js
// Logique partagée entre paymentController.js et paymentWebhookController.js :
// calcul des frais, déchiffrement des clés, et crédit atomique idempotent.
const crypto   = require('crypto');
const User               = require('../models/User');
const PaymentTransaction = require('../models/PaymentTransaction');
const PaymentProvider    = require('../models/PaymentProvider');
const { decrypt } = require('./encryption');
const { notifyUser, notifyAllAdmins } = require('./notifications');
const { sendRecharge } = require('./sendEmail');

const generateInternalRef = () => `TX-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

// Ajoute ?ref=... (ou &ref=... si l'URL a déjà une query string) — permet à
// la page de retour du client de retrouver la transaction quel que soit le
// provider, même ceux qui ne rajoutent pas leurs propres paramètres.
const withRef = (url, ref) => {
  if (!url) return url;
  return `${url}${url.includes('?') ? '&' : '?'}ref=${ref}`;
};

const decryptApiKeys = (provider) => ({
  key1: provider.apiKeys.key1 ? decrypt(provider.apiKeys.key1) : '',
  key2: provider.apiKeys.key2 ? decrypt(provider.apiKeys.key2) : '',
  key3: provider.apiKeys.key3 ? decrypt(provider.apiKeys.key3) : '',
  key4: provider.apiKeys.key4 ? decrypt(provider.apiKeys.key4) : '',
  webhookSecret: provider.apiKeys.webhookSecret ? decrypt(provider.apiKeys.webhookSecret) : '',
});

// amount : montant que le client veut voir crédité sur son solde (GNF)
const calculateFees = (amount, feesConfig) => {
  if (!feesConfig?.enabled) {
    return { fees: 0, type: null, percentage: 0, fixedAmount: 0, totalAmount: amount };
  }

  let fees = 0;
  if (feesConfig.type === 'percentage' || feesConfig.type === 'both') {
    fees += amount * (feesConfig.percentage / 100);
  }
  if (feesConfig.type === 'fixed' || feesConfig.type === 'both') {
    fees += feesConfig.fixedAmount;
  }
  fees = Math.round(fees);

  const totalAmount = feesConfig.appliedTo === 'client' ? amount + fees : amount;

  return { fees, type: feesConfig.type, percentage: feesConfig.percentage, fixedAmount: feesConfig.fixedAmount, totalAmount };
};


/**
 * Confirme et crédite une transaction de façon atomique et idempotente.
 * Sans replica set MongoDB, on ne peut pas utiliser withTransaction.
 * Pattern compensatoire :
 *   1. findOneAndUpdate atomique sur PaymentTransaction (garde credited:false + status:pending)
 *      → seul le premier appel concurrent réussit (idempotence garantie par le filtre)
 *   2. Si succès → $inc balance utilisateur
 *   3. Stats PaymentProvider en arrière-plan (non-bloquant)
 *   4. Si le crédit balance échoue APRÈS le marquage → log critique (réconciliation manuelle)
 *
 * @returns {'credited'|'already_processed'|'not_found'|'failed'|'pending'|'amount_mismatch'}
 */
const confirmAndCredit = async ({ internalRef, providerStatus, rawResponse, providerId, confirmedAmount }) => {
  // Lire d'abord pour les vérifications préalables (provider ownership, montant)
  let transaction = await PaymentTransaction.findOne({ internalRef });
  if (!transaction) return 'not_found';

  // F02 fix : vérifier que la transaction appartient bien au provider qui envoie le webhook
  if (providerId && transaction.providerId &&
      transaction.providerId.toString() !== providerId.toString()) {
    console.warn(`[SECURITY] confirmAndCredit: provider mismatch pour ${internalRef}`);
    return 'not_found';
  }

  if (transaction.credited || transaction.status !== 'pending') {
    return 'already_processed';
  }

  // F13 fix : seuls les statuts d'échec EXPLICITES ferment la transaction
  const EXPLICIT_FAIL = ['cancelled', 'failed', 'rejected', 'expired', 'error'];
  if (EXPLICIT_FAIL.includes(providerStatus)) {
    await PaymentTransaction.findOneAndUpdate(
      { internalRef, credited: false, status: 'pending' },
      { $set: { status: 'failed', webhookReceivedAt: new Date(), webhookData: rawResponse } }
    );
    await notifyUser({
      userId: transaction.userId,
      title: '❌ Paiement échoué',
      message: 'Votre paiement a échoué ou a été annulé. Réessayez.',
      type: 'error',
    });
    return 'failed';
  }

  if (providerStatus !== 'completed') {
    // Statut intermédiaire — ne pas fermer : un prochain webhook ou polling rattrapera
    return 'pending';
  }

  // F15 fix : vérifier le montant si l'adaptateur le fournit.
  // Si confirmedAmount est null (adaptateur ne l'expose pas), on accepte en loggant un avertissement.
  if (confirmedAmount != null) {
    const diff = Math.abs(Number(confirmedAmount) - transaction.amountCharged);
    if (diff > 1) {
      console.error(`[WEBHOOK] Montant incohérent — attendu ${transaction.amountCharged}, confirmé ${confirmedAmount} (ref: ${internalRef})`);
      return 'amount_mismatch';
    }
  } else {
    console.warn(`[WEBHOOK] confirmedAmount absent de l'adaptateur — montant non vérifié (ref: ${internalRef})`);
  }

  // Transition atomique : marque credited=true uniquement si toujours pending+non-crédité
  const marked = await PaymentTransaction.findOneAndUpdate(
    { internalRef, credited: false, status: 'pending' },
    {
      $set: {
        status: 'completed',
        credited: true,
        creditedAt: new Date(),
        webhookReceivedAt: new Date(),
        webhookData: rawResponse,
      },
    },
    { new: true }
  );

  if (!marked) {
    // Un appel concurrent a déjà marqué la transaction
    return 'already_processed';
  }

  // Crédit du solde — si ça échoue, la transaction est déjà marquée credited:true
  // → risque de non-crédit : logguer en CRITICAL pour réconciliation manuelle
  try {
    await User.findByIdAndUpdate(
      marked.userId,
      { $inc: { balance: marked.amountCredited } }
    );
  } catch (creditErr) {
    console.error(
      `[CRITICAL] Crédit balance ÉCHOUÉ après marquage (réconciliation manuelle requise) — ref: ${internalRef}, userId: ${marked.userId}, montant: ${marked.amountCredited}`,
      creditErr
    );
    return 'credited'; // transaction marquée, mais balance non créditée — admin doit intervenir
  }

  // Stats fournisseur — non bloquant
  PaymentProvider.findByIdAndUpdate(
    marked.providerId,
    { $inc: { 'stats.totalTransactions': 1, 'stats.totalAmount': marked.amountCredited } }
  ).catch(() => {});

  await notifyUser({
    userId: marked.userId,
    title: '✅ Solde rechargé',
    message: `Votre solde a été crédité de ${new Intl.NumberFormat('fr-FR').format(marked.amountCredited)} FG.`,
    type: 'success',
  });
  await notifyAllAdmins({
    title: '💰 Recharge confirmée',
    message: `Transaction ${marked.internalRef} confirmée — ${new Intl.NumberFormat('fr-FR').format(marked.amountCredited)} FG créditée.`,
    type: 'success',
  });

  // Email de confirmation de recharge — non bloquant
  User.findById(marked.userId).select('name email language').lean()
    .then(u => { if (u) sendRecharge(u, marked.amountCredited).catch(() => {}); })
    .catch(() => {});

  return 'credited';
};

module.exports = { generateInternalRef, decryptApiKeys, calculateFees, confirmAndCredit, withRef };
