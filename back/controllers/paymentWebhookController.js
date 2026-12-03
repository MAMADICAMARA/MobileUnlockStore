// back/controllers/paymentWebhookController.js
// Reçoit les callbacks des providers de paiement — endpoint PUBLIC (pas de
// JWT), sécurisé par la vérification propre à chaque provider (voir
// back/services/payment/*.js verifyWebhook()).
const PaymentProvider = require('../models/PaymentProvider');
const { decryptApiKeys, confirmAndCredit } = require('../utils/paymentHelpers');
const { getPaymentService } = require('../services/payment');

exports.handleWebhook = async (req, res) => {
  try {
    const { providerSlug } = req.params;
    const provider = await PaymentProvider.findOne({ slug: providerSlug });
    if (!provider) return res.status(404).json({ success: false, message: 'Provider non trouvé.' });
    // F02 fix : rejeter silencieusement si le provider est désactivé (pas d'erreur 404 pour ne pas exposer l'existence)
    if (!provider.isActive) return res.status(200).json({ success: true });

    const apiKeys = decryptApiKeys(provider);
    const service = getPaymentService(providerSlug);

    const result = await service.verifyWebhook({
      body: req.body,
      rawBody: req.rawBody ? req.rawBody.toString('utf8') : undefined,
      headers: req.headers,
      provider,
      apiKeys,
    });

    if (!result.valid) {
      return res.status(401).json({ success: false, message: 'Signature invalide.' });
    }

    // Certains événements (ex: Stripe autres que checkout.session.completed)
    // sont valides mais n'ont rien à créditer — on accuse juste réception.
    if (result.status === 'ignored' || !result.internalRef) {
      return res.status(200).json(providerSlug === 'binancepay' ? service.ACK_RESPONSE : { success: true });
    }

    // F02 fix : on passe providerId pour que confirmAndCredit vérifie l'appariement provider↔transaction
    // F15 fix : on passe confirmedAmount pour comparaison montant attendu vs montant payé
    const creditResult = await confirmAndCredit({
      internalRef:     result.internalRef,
      providerStatus:  result.status,
      rawResponse:     result.raw,
      providerId:      provider._id,
      confirmedAmount: result.confirmedAmount ?? null,
    });

    if (creditResult === 'amount_mismatch' || creditResult === 'not_found') {
      console.error(`[WEBHOOK] confirmAndCredit=${creditResult} pour ref=${result.internalRef} — provider=${providerSlug}`);
    }

    // Toujours répondre 200 : un code non-2xx déclenche des retentatives infinies
    // chez certains providers et peut causer une annulation côté provider.
    res.status(200).json(providerSlug === 'binancepay' ? service.ACK_RESPONSE : { success: true });
  } catch (error) {
    console.error('Erreur webhook paiement:', error.message);
    // Répondre 200 même sur erreur interne — évite les retentatives provider qui
    // peuvent aboutir à une annulation côté provider et laisser l'utilisateur sans crédit.
    res.status(200).json(providerSlug === 'binancepay' ? service.ACK_RESPONSE : { success: false, message: 'Erreur interne.' });
  }
};
