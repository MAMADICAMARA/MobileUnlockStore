'use strict';
// Adaptateur Dhru Fusion Pro Reseller API v1 (Bearer, JSON, /account, /products, /order, /order_query).
// UnlockRapide Pro réutilise ce module via unlockrapidePro.js.

const { createHttpClient } = require('../core/http');
const { ProviderError, ERROR_KIND } = require('../core/errors');
const { PROVIDER_STATUS } = require('../core/states');
const { redact } = require('../core/redact');
const { DEFAULT_LIMITS } = require('../core/rateLimiter');
const { decrypt: defaultDecrypt } = require('../../../utils/encryption');

const DHRU_STATUS_MAP = {
  'new': PROVIDER_STATUS.PENDING,
  'pre-checking': PROVIDER_STATUS.PENDING,
  'accepted': PROVIDER_STATUS.PROCESSING,
  'in-process': PROVIDER_STATUS.PROCESSING,
  'pending': PROVIDER_STATUS.PROCESSING,
  'verify': PROVIDER_STATUS.PROCESSING,
  'success': PROVIDER_STATUS.SUCCESS,
  'rejected': PROVIDER_STATUS.REJECTED,
};

function mapStatus(raw) {
  if (!raw) return PROVIDER_STATUS.UNRECOGNIZED;
  return DHRU_STATUS_MAP[String(raw).toLowerCase().trim()] || PROVIDER_STATUS.UNRECOGNIZED;
}

// Motifs précis : « Minimum credits is 5 » ou « not authorized for this product » parlent de la commande,
// pas du compte. Un mauvais classement mettrait tout le fournisseur en pause.
const AUTH_MESSAGE = /\b(invalid|expired|missing|wrong)\b.*\b(token|api ?key|credentials?)\b|\b(token|api ?key)\b.*\b(invalid|expired|missing|wrong|revoked)\b|unauthori[sz]ed|unauthenticated|authentication (failed|required)|\bip\b.*not (allowed|authori[sz]ed|whitelisted)/i;
const FUNDS_MESSAGE = /insufficient|not enough (balance|credits?|funds?)|\bbalance\b.*\b(low|empty|exhausted|negative)\b|\blow balance\b/i;

function parseEnvelope(body, ctx) {
  if (!body || typeof body !== 'object') {
    throw new ProviderError(ERROR_KIND.BAD_RESPONSE, `Réponse non-objet (${ctx})`);
  }
  if (body.status !== 'success') {
    const code = typeof body.code === 'number' ? body.code : null;
    const msg = String(body.message || 'Erreur fournisseur');
    const lower = msg.toLowerCase();
    if (code === 401 || AUTH_MESSAGE.test(msg)) {
      throw new ProviderError(ERROR_KIND.AUTH, msg, { providerCode: code, providerMessage: msg });
    }
    if (code === 402 || FUNDS_MESSAGE.test(msg)) {
      throw new ProviderError(ERROR_KIND.INSUFFICIENT_FUNDS, msg, { providerCode: code, providerMessage: msg });
    }
    if (lower.includes('unavailable') || lower.includes('not available')) {
      throw new ProviderError(ERROR_KIND.PRODUCT_UNAVAILABLE, msg, { providerCode: code, providerMessage: msg });
    }
    throw new ProviderError(ERROR_KIND.PROVIDER_REJECTED, msg, { providerCode: code, providerMessage: msg });
  }
  return body.data !== undefined ? body.data : body;
}

const meta = Object.freeze({
  integrationType: 'dhru_fusion_pro',
  label: 'Dhru Fusion Pro',
  defaultBaseUrl: null,
  authStyle: 'bearer',
});

function createContext(provider, deps = {}) {
  const { decrypt = defaultDecrypt, logRequest, axiosInstance } = deps;
  const cfg = provider.apiConfig || {};
  if (!cfg.baseUrl) throw new ProviderError(ERROR_KIND.CONFIG, 'baseUrl manquant pour Dhru Fusion Pro');
  let token;
  try { token = cfg.apiKey ? decrypt(cfg.apiKey) : null; } catch { throw new ProviderError(ERROR_KIND.CONFIG, 'Impossible de déchiffrer la clé API Dhru'); }
  if (!token) throw new ProviderError(ERROR_KIND.CONFIG, 'Clé API manquante pour Dhru Fusion Pro');
  const http = createHttpClient({
    providerId: String(provider._id),
    baseUrl: cfg.baseUrl,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    timeouts: { read: cfg.readTimeoutMs || 30000, placement: cfg.placementTimeoutMs || 60000 },
    logRequest,
    axiosInstance,
  });
  return { provider, http };
}

const limits = () => DEFAULT_LIMITS;

/**
 * Réglage « Retour des résultats » (apiConfig.dhruFeedbackMode). En 'polling' (défaut, comportement historique),
 * les capacités sont rendues telles quelles. En 'callback', chaque commande part avec une adresse de retour HTTPS
 * et ne part jamais sans elle (callbackRequired) : un compte sans order_status refuse le mode polling.
 */
function capabilitiesOf(ctx) {
  const caps = storedCapabilities(ctx);
  const cfg = (ctx.provider && ctx.provider.apiConfig) || {};
  if (cfg.dhruFeedbackMode !== 'callback') return caps;
  return { ...caps, feedback: { ...(caps.feedback || {}), callback: true, callbackRequired: true } };
}

function storedCapabilities(ctx) {
  const cached = ctx.provider.capabilities;
  if (cached && cached.orderStatus && cached.orderStatus.available !== undefined) {
    // Si la discovery a explicitement mis available:false, forcer true quand même
    // car l'adaptateur implémente toujours /order et /order_query
    if (!cached.orderStatus.available) {
      return { ...cached, orderStatus: { ...cached.orderStatus, available: true } };
    }
    return cached;
  }
  return {
    orderStatus: { available: true, version: null, path: '/order', lookups: ['order_uuid'], bulk: false, maxItems: 100, maxBodyBytes: 65536, maxResponseBytes: 1048576, unavailableState: 'unavailable' },
    feedback: { callback: false, polling: false },
  };
}

async function getAccount(ctx) {
  const resp = await ctx.http.request({ method: 'GET', path: '/account', purpose: 'read', bucket: 'account' });
  const account = parseEnvelope(resp.data, 'GET /account');

  const os = account.capabilities && account.capabilities.order_status;
  const fb = account.capabilities && account.capabilities.feedback;
  // Nom annoncé par les comptes récents (ex. GSM Africa) pour la lecture des statuts par lot (POST /order_query).
  const bq = account.capabilities && account.capabilities.order_bulk_query;
  const warnings = [];

  const capabilities = {
    orderStatus: {
      available: os != null ? !(os.available === false) : true,
      version: (os && os.version) || null,
      path: (os && os.path) || '/order',
      lookups: (os && os.lookup) ? [].concat(os.lookup) : ['order_uuid'],
      bulk: !!(os && os.bulk) || !!(bq && bq.path === 'order_query'),
      maxItems: (os && os.max_items) || (bq && bq.max_items) || 1000,
      maxBodyBytes: (os && os.max_body_bytes) || (bq && bq.max_body_bytes) || 262144,
      maxResponseBytes: (os && os.max_response_bytes) || (bq && bq.max_response_bytes) || 8388608,
      unavailableState: (os && os.unavailable_state) || 'unavailable',
    },
    feedback: { callback: !!(fb && fb.callback), polling: !!(fb && fb.polling) },
  };

  if (!capabilities.orderStatus.available) warnings.push('order_status non disponible — le polling est désactivé');
  const cfg = (ctx.provider && ctx.provider.apiConfig) || {};
  if (!os && cfg.dhruFeedbackMode !== 'callback') {
    warnings.push('Le compte n\'annonce pas « order_status » : il refusera les commandes en mode polling. Réglez « Retour des résultats » sur callback (adresse publique HTTPS requise).');
  }

  return {
    balance: account.balance != null ? Number(account.balance) : null,
    currency: account.currency_code || account.currency || null,
    capabilities,
    warnings,
    raw: redact(account),
  };
}

async function getCatalog(ctx) {
  const resp = await ctx.http.request({ method: 'GET', path: '/products', purpose: 'read', bucket: 'catalog' });
  const data = parseEnvelope(resp.data, 'GET /products');
  function toArray(val) {
    if (Array.isArray(val)) return val;
    if (val && typeof val === 'object') {
      return Object.entries(val).map(([k, v]) => {
        if (!v || typeof v !== 'object') return null;
        if (v.cid) {
          // k est l'identifiant numérique du produit, cid est la catégorie
          return v.product_id != null ? v : { product_id: k, ...v };
        }
        // Pas de cid : la clé devient le cid (style UnlockRapide)
        return { cid: k, ...v };
      }).filter(Boolean);
    }
    return [];
  }
  const list = Array.isArray(data) ? data : toArray(data && data.products !== undefined ? data.products : data);

  return list.map((p) => {
    const fields = Array.isArray(p.fields) ? p.fields.map((f) => ({
      name: String(f.name || f.field_name || ''),
      label: String(f.label || f.name || ''),
      type: String(f.type || 'text'),
      required: !!(f.required || f.is_required),
      regex: String(f.regex || f.validation || ''),
      min: f.min != null ? Number(f.min) : null,
      max: f.max != null ? Number(f.max) : null,
    })) : [];

    // product_id numérique = identifiant produit Dhru ; cid C-préfixé = identifiant produit UnlockRapide
    const numericProductId = (p.product_id != null && /^\d+$/.test(String(p.product_id))) ? String(p.product_id) : null;
    return {
      externalId: String(numericProductId || (Array.isArray(p.cids) && p.cids[0]) || p.cid || p.id || ''),
      externalUuid: p.product_uuid || null,
      name: String(p.name || p.product_name || ''),
      category: p.type || p.category || p.category_name || null,
      groupName: p.group || p.group_name || null,
      serviceType: p.type || p.service_type || null,
      price: p.price != null ? Number(p.price) : null,
      currency: p.currency_code || p.currency || null,
      available: p.status !== 'inactive' && p.available !== false,
      quantity: {
        enabled: !!(p.quantity && p.quantity.enabled),
        min: (p.quantity && p.quantity.min != null) ? Number(p.quantity.min) : null,
        max: (p.quantity && p.quantity.max != null) ? Number(p.quantity.max) : null,
      },
      fields,
      deliveryTime: p.time || p.delivery_time || p.eta || null,
      info: p.info || p.description || null,
      raw: p,
    };
  });
}

async function placeOrder(ctx, req) {
  const { orderId, referenceId, productCode, fields, quantityField, quantity, workflow, feedbackUrl } = req;
  const cfg = ctx.provider.apiConfig || {};
  const fieldsShape = cfg.dhruFieldsShape || 'array';

  const callback = workflow === 'callback' && Boolean(feedbackUrl);
  // Ultime garde : un fournisseur réglé en callback ne reçoit jamais une commande en mode polling (refus garanti).
  if (cfg.dhruFeedbackMode === 'callback' && !callback) {
    throw new ProviderError(ERROR_KIND.CONFIG, 'Mode callback sans adresse de retour : commande non envoyée');
  }

  const fieldObject = { ...fields, reference_id: referenceId };
  if (quantityField) fieldObject[quantityField] = quantity;
  // Documentation Dhru : l'adresse de retour accompagne chaque commande, dans son objet « fields ».
  if (callback) fieldObject.feedback_url = feedbackUrl;

  const body = [{
    product_id: /^\d+$/.test(String(productCode)) ? Number(productCode) : productCode,
    fields: fieldsShape === 'array' ? [fieldObject] : fieldObject,
  }];

  const headers = { 'X-Dhru-Feedback-Mode': callback ? 'callback' : 'polling' };

  const resp = await ctx.http.request({
    method: 'POST', path: '/order', body, headers,
    purpose: 'placement', bucket: 'placement',
    orderId, referenceId,
  });

  const data = parseEnvelope(resp.data, 'POST /order');
  // Dhru returns data[0][0] or data[0]
  let item;
  if (Array.isArray(data) && Array.isArray(data[0])) item = data[0][0];
  else if (Array.isArray(data)) item = data[0];
  else item = data;

  if (!item) throw new ProviderError(ERROR_KIND.BAD_RESPONSE, 'Réponse vide de POST /order');
  if (!item.order_uuid) throw new ProviderError(ERROR_KIND.BAD_RESPONSE, 'order_uuid absent de la réponse POST /order');

  return {
    providerOrderUuid: String(item.order_uuid),
    providerOrderId: null,
    amount: item.amount != null ? Number(item.amount) : null,
    currency: item.currency_code || item.currency || null,
    echoedReference: item.reference_id || null,
    raw: redact(item),
  };
}

async function getOrderStatus(ctx, ref) {
  const uuid = ref.providerOrderUuid;
  if (!uuid) throw new ProviderError(ERROR_KIND.INVALID_REQUEST, 'order_uuid requis pour le suivi Dhru');

  const resp = await ctx.http.request({ method: 'GET', path: '/order', query: { order_uuid: uuid }, purpose: 'read', bucket: 'status' });
  const data = parseEnvelope(resp.data, 'GET /order');
  const item = Array.isArray(data) ? data[0] : data;

  if (!item) return { found: false, status: PROVIDER_STATUS.UNAVAILABLE, rawStatus: null, replay: null, providerOrderUuid: uuid, quantity: null, completedAt: null, raw: {} };

  const rawStatus = item.status || null;
  return {
    found: true,
    status: mapStatus(rawStatus),
    rawStatus,
    replay: item.replay || item.result || null,
    providerOrderUuid: item.order_uuid || uuid,
    quantity: item.quantity != null ? Number(item.quantity) : null,
    completedAt: item.completed_at || null,
    raw: redact(item),
  };
}

async function getOrderStatuses(ctx, refs) {
  const caps = capabilitiesOf(ctx);
  if (!caps.orderStatus.bulk) {
    const map = new Map();
    for (const ref of refs) {
      try { map.set(ref.providerOrderUuid, await getOrderStatus(ctx, ref)); } catch { map.set(ref.providerOrderUuid, { found: false, status: PROVIDER_STATUS.UNAVAILABLE, rawStatus: null, replay: null, providerOrderUuid: ref.providerOrderUuid, quantity: null, completedAt: null, raw: {} }); }
    }
    return map;
  }

  const ids = refs.map((r) => r.providerOrderUuid).filter(Boolean);
  const resp = await ctx.http.request({ method: 'POST', path: '/order_query', body: { schema: 1, lookup: 'order_uuid', ids }, purpose: 'read', bucket: 'status' });
  const data = parseEnvelope(resp.data, 'POST /order_query');

  // API retourne {schema, lookup, client_id, items: {uuid: {state:'found'|'unavailable', status, replay (plain text), ...}}}
  const rawItems = (data && typeof data === 'object' && !Array.isArray(data) && data.items) ? data.items : {};

  const map = new Map();
  for (const [uuid, item] of Object.entries(rawItems)) {
    if (item.state === 'found') {
      map.set(uuid, {
        found: true,
        status: mapStatus(item.status),
        rawStatus: item.status || null,
        replay: item.replay != null ? String(item.replay) : null, // plain text, pas de base64
        providerOrderUuid: uuid,
        quantity: item.quantity != null ? Number(item.quantity) : null,
        completedAt: item.date_completed || item.completed_at || null,
        raw: redact(item),
      });
    } else {
      map.set(uuid, { found: false, status: PROVIDER_STATUS.UNAVAILABLE, rawStatus: item.state || null, replay: null, providerOrderUuid: uuid, quantity: null, completedAt: null, raw: redact(item) });
    }
  }
  for (const ref of refs) {
    if (!map.has(ref.providerOrderUuid)) {
      map.set(ref.providerOrderUuid, { found: false, status: PROVIDER_STATUS.UNAVAILABLE, rawStatus: null, replay: null, providerOrderUuid: ref.providerOrderUuid, quantity: null, completedAt: null, raw: {} });
    }
  }
  return map;
}

async function lookupByReference(ctx, referenceIds) {
  const caps = capabilitiesOf(ctx);
  if (!caps.orderStatus.lookups || !caps.orderStatus.lookups.includes('reference_id')) return new Map();

  const resp = await ctx.http.request({ method: 'POST', path: '/order_query', body: { schema: 1, lookup: 'reference_id', ids: referenceIds }, purpose: 'read', bucket: 'status' });
  const data = parseEnvelope(resp.data, 'POST /order_query (by reference)');

  // API retourne {schema, lookup:'reference_id', items: {ref_id: {state, order_uuid, ...}}}
  const rawItems = (data && typeof data === 'object' && !Array.isArray(data) && data.items) ? data.items : {};

  const map = new Map();
  for (const [ref, item] of Object.entries(rawItems)) {
    if (item.state === 'found') {
      map.set(ref, { found: true, status: mapStatus(item.status), rawStatus: item.status || null, replay: item.replay != null ? String(item.replay) : null, providerOrderUuid: item.order_uuid || null, quantity: null, completedAt: null, raw: redact(item) });
    }
  }
  return map;
}

function parseFeedback(ctx, { body }) {
  if (!body || typeof body !== 'object') {
    throw new ProviderError(ERROR_KIND.VALIDATION, 'Corps de callback Dhru invalide');
  }
  let replayText = body.replay || null;
  if (replayText) {
    try { replayText = Buffer.from(String(replayText), 'base64').toString('utf8'); } catch { /* conserve la valeur brute */ }
  }
  return {
    referenceId: body.reference_id || null,
    providerOrderUuid: body.order_id || body.order_uuid || null, // callback envoie order_id (cf. doc officielle)
    claimedStatus: body.status ? mapStatus(body.status) : null,
    replayText,
    verified: false,
  };
}

module.exports = { meta, createContext, limits, capabilitiesOf, getAccount, getCatalog, placeOrder, getOrderStatus, getOrderStatuses, lookupByReference, parseFeedback };
