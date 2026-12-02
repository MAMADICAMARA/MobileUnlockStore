// back/services/providerService.js
// Moteur d'exécution automatique — envoie une commande à l'API du fournisseur
// configuré par l'admin, et gère les résultats/échecs/retries.
const crypto = require('crypto');
const axios  = require('axios');
const Order      = require('../models/Order');
const User        = require('../models/User');
const Service             = require('../models/Service');
const ProviderCatalogItem = require('../models/ProviderCatalogItem');
const License             = require('../models/License');
const { decrypt } = require('../utils/encryption');
const { notifyAllAdmins, notifyUser } = require('../utils/notifications');

// ─── Construction des headers d'authentification ───────────────────────────
const buildAuthHeaders = (provider, apiKey) => {
  const { authType, authHeader } = provider.apiConfig;
  if (authType === 'bearer') {
    return { Authorization: `Bearer ${apiKey}` };
  }
  if (authType === 'basic') {
    return { Authorization: `Basic ${Buffer.from(apiKey).toString('base64')}` };
  }
  // api_key
  return { [authHeader || 'X-API-Key']: apiKey };
};

// ─── Construction du corps de la requête via fieldMapping ──────────────────
const buildRequestBody = (order, provider, providerServiceCode) => {
  const sourceData = {
    ...(order.userSubmittedData instanceof Map
      ? Object.fromEntries(order.userSubmittedData)
      : (order.userSubmittedData || {})),
    service_code: providerServiceCode,
  };

  const body = {};
  for (const mapping of provider.fieldMapping || []) {
    const value = sourceData[mapping.siteField];
    if (value !== undefined && value !== null && value !== '') {
      body[mapping.providerField] = value;
    } else if (mapping.defaultValue) {
      body[mapping.providerField] = mapping.defaultValue;
    } else if (mapping.required) {
      throw new Error(`Champ requis manquant pour le fournisseur: ${mapping.siteField}`);
    }
  }
  return body;
};

// F23 fix : ces statuts déclenchent un crédit — ils passent uniquement par la transition dédiée
const FORBIDDEN_MAPPED_STATUSES = ['Remboursé', 'Annulé'];

// ─── Traduction statut fournisseur → statut du site ────────────────────────
const mapProviderStatus = (provider, providerStatus) => {
  const match = (provider.statusMapping || []).find(
    m => m.providerStatus?.toLowerCase() === String(providerStatus || '').toLowerCase()
  );
  if (match && FORBIDDEN_MAPPED_STATUSES.includes(match.siteStatus)) return 'En cours';
  return match ? match.siteStatus : 'En cours';
};

const TERMINAL_STATUSES = ['Terminé', 'Annulé', 'Remboursé', 'Échoué', 'Rejeté'];

// ─── Rembourser et clôturer une commande définitivement échouée ────────────
const handleFinalFailure = async (order, provider) => {
  if (provider?.retryConfig?.autoRefundOnFailure) {
    // F19 fix : transition atomique — refus si déjà terminal (idempotence)
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, status: { $nin: TERMINAL_STATUSES } },
      { $set: { status: 'Remboursé', refundedAt: new Date() } },
      { new: true }
    );
    if (!updated) return; // déjà dans un état terminal

    // F19 fix : $inc atomique — pas de read-modify-write
    await User.findByIdAndUpdate(order.userId, { $inc: { balance: order.amount } });
    order.status = 'Remboursé';

    await notifyUser({
      userId: order.userId,
      title: '💸 Commande remboursée',
      message: `Votre commande "${order.serviceDetails?.name || 'Service'}" a échoué chez le fournisseur. Vous avez été remboursé automatiquement.`,
      type: 'warning',
    });
  } else {
    // F19 fix : transition atomique vers Échoué
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, status: { $nin: TERMINAL_STATUSES } },
      { $set: { status: 'Échoué' } },
      { new: true }
    );
    if (!updated) return;
    order.status = 'Échoué';

    await notifyUser({
      userId: order.userId,
      title: '❌ Commande échouée',
      message: `Votre commande "${order.serviceDetails?.name || 'Service'}" n'a pas pu être traitée. Contactez le support.`,
      type: 'error',
    });
  }

  await notifyAllAdmins({
    title: '⚠️ Commande échouée définitivement',
    message: `La commande #${order._id} (${order.serviceDetails?.name || 'Service'}) a échoué chez ${provider?.name || 'le fournisseur'} après ${order.retryCount} tentative(s).`,
    type: 'error',
  });
};

// ─── Envoi d'une commande au fournisseur ───────────────────────────────────
const sendOrderToProvider = async (order, providerServiceLink) => {
  const provider = providerServiceLink.providerId?.apiConfig
    ? providerServiceLink.providerId
    : await require('../models/Provider').findById(providerServiceLink.providerId);

  if (!provider) {
    console.error('[PROVIDER] Fournisseur introuvable pour la commande', order._id);
    return;
  }

  // Résoudre la config AVANT le try — une erreur ici est permanente, pas retriable
  let apiKey, body, headers, url;
  try {
    apiKey  = decrypt(provider.apiConfig.apiKey);
    body    = buildRequestBody(order, provider, providerServiceLink.providerServiceCode);
    headers = buildAuthHeaders(provider, apiKey);
    url     = `${provider.apiConfig.baseUrl}${provider.apiConfig.orderEndpoint}`;
  } catch (configErr) {
    order.providerError = configErr.message.slice(0, 500);
    await handleFinalFailure(order, provider);
    return;
  }

  try {

    // F20 fix : enregistrer providerId et la date d'envoi AVANT l'appel API —
    // si le process crashe ou timeout après l'acceptation du fournisseur, la
    // commande garde une trace qu'elle a bien été envoyée (pas de renvoi aveugle).
    order.providerId       = provider._id;
    order.sentToProviderAt = new Date();
    await order.save();

    const response = provider.apiConfig.httpMethod === 'GET'
      ? await axios.get(url, { headers, params: body, timeout: 30000 })
      : await axios.post(url, body, { headers, timeout: 30000 });

    const { orderIdField, statusField } = provider.trackingConfig;
    const data = response.data || {};

    // F22 fix : une réponse 2xx peut contenir une erreur dans le corps
    const bodyStatus = typeof data.status === 'string' ? data.status.toLowerCase() : '';
    if (data.error || ['error', 'failed', 'rejected'].includes(bodyStatus)) {
      const msg = typeof data.error === 'string' ? data.error : `Erreur dans la réponse fournisseur : ${JSON.stringify(data).slice(0, 200)}`;
      throw new Error(msg);
    }

    order.providerOrderId   = data[orderIdField] ?? null;
    // Limiter la taille stockée (payload fournisseur potentiellement massif)
    const rawStr = JSON.stringify(data);
    order.providerResponse  = rawStr.length <= 4096
      ? data
      : { _truncated: true, preview: rawStr.slice(0, 400), [orderIdField]: data[orderIdField], [statusField]: data[statusField] };
    order.providerStatus    = data[statusField] ?? null;
    order.providerError     = null;
    order.status            = 'En cours';

    if (provider.trackingConfig.mode !== 'webhook') {
      order.nextRetryAt = new Date(
        Date.now() + (provider.trackingConfig.pollingIntervalMinutes || 15) * 60 * 1000
      );
    }

    await order.save();

    await notifyAllAdmins({
      title: '📤 Commande envoyée au fournisseur',
      message: `Commande #${order._id} (${order.serviceDetails?.name || 'Service'}) envoyée à ${provider.name}.`,
      type: 'info',
    });

  } catch (err) {
    // F18 fix : timeout/connexion interrompue — le fournisseur a peut-être déjà accepté la commande.
    // Jamais de renvoi automatique : un double placement payant est pire qu'une commande bloquée.
    const isAmbiguous = err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT'
      || (err.response === undefined && err.request !== undefined);
    if (isAmbiguous) {
      order.providerError = `Ambiguïté (timeout) : ${err.message}`;
      order.status = 'En cours';
      await order.save();
      console.warn(`[PROVIDER] Ambiguïté (timeout) commande ${order._id} — PAS de renvoi automatique. Vérification manuelle requise.`);
      return;
    }

    // Erreur définitive (refus HTTP, auth, réponse invalide) — retenter selon la config
    const maxRetries   = provider.retryConfig?.maxRetries ?? 3;
    const retryDelays  = provider.retryConfig?.retryDelays?.length ? provider.retryConfig.retryDelays : [60, 300, 900];

    order.retryCount    = (order.retryCount || 0) + 1;
    order.providerError = (err.response?.data ? JSON.stringify(err.response.data) : err.message)?.slice(0, 500) ?? null;
    order.lastRetryAt   = new Date();

    if (order.retryCount >= maxRetries) {
      await handleFinalFailure(order, provider);
    } else {
      const delaySeconds = retryDelays[Math.min(order.retryCount - 1, retryDelays.length - 1)];
      order.nextRetryAt = new Date(Date.now() + delaySeconds * 1000);
      await order.save();
      console.warn(`[PROVIDER] Échec envoi commande ${order._id}, tentative ${order.retryCount}/${maxRetries}: ${err.message}`);
    }
  }
};

// ─── Mise à jour d'une commande à partir d'une réponse fournisseur ─────────
// Utilisé à la fois par le webhook et par le polling.
const updateOrderFromProviderResponse = async (order, provider, providerStatus, result) => {
  const siteStatus = mapProviderStatus(provider, providerStatus);

  order.providerStatus = providerStatus ?? order.providerStatus;
  order.status = siteStatus;

  if (result) {
    if (!(order.deliveryData instanceof Map)) {
      order.deliveryData = new Map(Object.entries(order.deliveryData || {}));
    }
    order.deliveryData.set('unlockCode', result);
  }

  if (siteStatus === 'Terminé') {
    order.completedAt = order.completedAt || new Date();
    await order.save();

    // Création automatique de licence si le service ou l'item catalogue a une durée configurée
    {
      let dur = null;
      let productName = order.serviceDetails?.name || 'Service';
      if (order.serviceId) {
        const service = await Service.findById(order.serviceId).select('licenseDuration name').lean().catch(() => null);
        if (service) { dur = service.licenseDuration; productName = service.name || productName; }
      }
      if (!dur && order.catalogItemId) {
        const catalogItem = await ProviderCatalogItem.findById(order.catalogItemId).select('licenseDuration name').lean().catch(() => null);
        if (catalogItem) { dur = catalogItem.licenseDuration; productName = catalogItem.name || productName; }
      }
      const hasDur = dur && (dur.years > 0 || dur.months > 0 || dur.days > 0 || dur.hours > 0);
      if (hasDur) {
        const activatedAt = new Date();
        const expiryDate  = new Date(activatedAt);
        if (dur.years)  expiryDate.setFullYear(expiryDate.getFullYear() + dur.years);
        if (dur.months) {
          const m = expiryDate.getMonth() + dur.months;
          expiryDate.setMonth(m);
          if (expiryDate.getMonth() !== m % 12) expiryDate.setDate(0);
        }
        if (dur.days)   expiryDate.setDate(expiryDate.getDate() + dur.days);
        if (dur.hours)  expiryDate.setHours(expiryDate.getHours() + dur.hours);
        await License.create({
          user:        order.userId,
          orderId:     order._id,
          productName,
          key:         (result ? String(result) : null) || crypto.randomBytes(16).toString('hex'),
          activatedAt,
          expiryDate,
        }).catch(err => { if (err.code !== 11000) console.error('[License] create failed (providerService):', err.message); });
      }
    }

    await notifyUser({
      userId: order.userId,
      title: '✅ Votre déblocage est prêt !',
      message: `Votre commande "${order.serviceDetails?.name || 'Service'}" est terminée${result ? ` — code: ${result}` : ''}.`,
      type: 'success',
    });
    await notifyAllAdmins({
      title: '✅ Commande terminée',
      message: `Commande #${order._id} terminée par ${provider.name} — résultat livré au client.`,
      type: 'success',
    });
  } else if (['Échoué', 'Rejeté'].includes(siteStatus)) {
    await notifyAllAdmins({
      title: '❌ Commande rejetée par le fournisseur',
      message: `Commande #${order._id} : statut "${providerStatus}" reçu de ${provider.name}.`,
      type: 'error',
    });
    if (provider.retryConfig?.autoRefundOnFailure) {
      await handleFinalFailure(order, provider);
    } else {
      await order.save();
      await notifyUser({
        userId: order.userId,
        title: '❌ Commande échouée',
        message: `Votre commande "${order.serviceDetails?.name || 'Service'}" a échoué.`,
        type: 'error',
      });
    }
  } else {
    await order.save();
  }
};

module.exports = {
  sendOrderToProvider,
  handleFinalFailure,
  updateOrderFromProviderResponse,
  mapProviderStatus,
  buildAuthHeaders,
  notifyAllAdmins,
  notifyUser,
};
