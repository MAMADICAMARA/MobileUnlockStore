'use strict';
// Confirmations envoyées par les services de paiement. Adresse publique : rien n'est cru sans signature
// valide ou vérification directe chez le service.

const PaymentProvider = require('../models/PaymentProvider');
const { decryptApiKeys, confirmAndCredit } = require('../utils/paymentHelpers');
const { getPaymentService } = require('../services/payment');

exports.handleWebhook = async (req, res) => {
  const { providerSlug } = req.params;
  const provider = /^[a-z0-9-]{1,40}$/.test(providerSlug) ? await PaymentProvider.findOne({ slug: providerSlug }) : null;
  if (!provider) return res.status(404).json({ success: false, message: 'Provider non trouvé.' });
  // Un service désactivé peut encore confirmer un paiement commencé avant : il est traité.

  const service = getPaymentService(providerSlug);
  let outcome;
  try {
    const result = await service.verifyWebhook({
      body: req.body,
      rawBody: req.rawBody ? req.rawBody.toString('utf8') : undefined,
      headers: req.headers,
      provider,
      apiKeys: decryptApiKeys(provider),
    });
    if (!result.valid) return res.status(401).json({ success: false, message: 'Signature invalide.' });
    if (result.status === 'ignored' || !result.internalRef) outcome = 'ignored';
    else {
      outcome = await confirmAndCredit({
        internalRef: result.internalRef,
        providerStatus: result.status,
        rawResponse: result.raw,
        providerId: provider._id,
        confirmedAmount: result.confirmedAmount ?? null,
        confirmedProviderRef: result.confirmedProviderRef ?? null,
      });
    }
  } catch (err) {
    // Panne chez nous ou vérification impossible : 500, pour que le service renvoie sa confirmation.
    console.error(`[WEBHOOK] ${providerSlug} à rejouer :`, err.message);
    return res.status(500).json({ success: false, message: 'Erreur interne.' });
  }
  if (['not_found', 'provider_ref_mismatch'].includes(outcome)) console.error(`[WEBHOOK] ${providerSlug} : ${outcome}`);
  return res.status(200).json(service.ACK_RESPONSE || { success: true });
};
