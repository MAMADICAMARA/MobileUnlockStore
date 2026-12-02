// back/controllers/webhookController.js
// Reçoit les callbacks des fournisseurs — endpoint PUBLIC (pas de JWT),
// sécurisé par vérification de signature HMAC (voir verifyWebhookSignature).
const crypto = require('crypto');
const Provider = require('../models/Provider');
const Order    = require('../models/Order');
const { updateOrderFromProviderResponse } = require('../services/providerService');

// F21 fix : signature sur le corps brut (string), pas sur JSON.stringify(req.body)
const verifyWebhookSignature = (rawStr, receivedSignature, secret) => {
  if (!receivedSignature || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawStr).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(receivedSignature));
  } catch {
    return false;
  }
};

const TERMINAL_ORDER_STATUSES = ['Terminé', 'Annulé', 'Remboursé', 'Échoué', 'Rejeté'];

exports.handleWebhook = async (req, res) => {
  try {
    const { providerSlug } = req.params;

    const provider = await Provider.findOne({ slug: providerSlug });
    if (!provider) return res.status(404).json({ success: false, message: 'Fournisseur non trouvé' });

    // F17 fix : refuser si aucun secret configuré — un webhook sans secret est incontrôlable
    if (!provider.trackingConfig?.webhookSecret) {
      return res.status(401).json({ success: false, message: 'Secret webhook non configuré sur ce fournisseur.' });
    }

    // F21 fix : utiliser req.rawBody (capturé par express.json verify) ou fallback JSON.stringify
    const rawStr = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body);
    const receivedSignature = req.headers['x-webhook-signature'] || req.headers['x-signature'];
    if (!verifyWebhookSignature(rawStr, receivedSignature, provider.trackingConfig.webhookSecret)) {
      return res.status(401).json({ success: false, message: 'Signature invalide' });
    }

    const { orderIdField, statusField, resultField } = provider.trackingConfig;
    const providerOrderId = req.body[orderIdField];
    const providerStatus  = req.body[statusField];
    const result           = req.body[resultField];

    if (!providerOrderId) {
      return res.status(400).json({ success: false, message: 'ID de commande fournisseur manquant' });
    }

    // F17 fix : filtre par providerId — évite les collisions entre fournisseurs
    const order = await Order.findOne({ providerOrderId, providerId: provider._id });
    if (!order) return res.status(404).json({ success: false, message: 'Commande non trouvée' });

    // F17 fix : ignorer si la commande est déjà dans un état terminal (idempotence)
    if (TERMINAL_ORDER_STATUSES.includes(order.status)) {
      return res.status(200).json({ success: true, message: 'Déjà traité.' });
    }

    await updateOrderFromProviderResponse(order, provider, providerStatus, result);
    res.status(200).json({ success: true });
  } catch (error) {
    console.error('Erreur webhook fournisseur:', error);
    res.status(500).json({ success: false, message: 'Erreur interne.' });
  }
};
