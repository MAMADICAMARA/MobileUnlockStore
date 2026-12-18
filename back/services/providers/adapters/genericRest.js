'use strict';
// Adaptateur REST générique, piloté par la configuration Provider (formulaire admin).
// Chaque réglage du formulaire est appliqué ici ; un réglage impossible est refusé, jamais ignoré.

const crypto = require('crypto');
const { createHttpClient } = require('../core/http');
const { ProviderError, ERROR_KIND } = require('../core/errors');
const { PROVIDER_STATUS } = require('../core/states');
const { normalizeKey } = require('../core/fields');
const { redact } = require('../core/redact');
const { DEFAULT_LIMITS } = require('../core/rateLimiter');
const { decrypt: defaultDecrypt } = require('../../../utils/encryption');

const meta = Object.freeze({
  integrationType: 'generic_rest',
  label: 'API REST personnalisée',
  defaultBaseUrl: null,
  authStyle: 'bearer',
});

// Statut du site choisi par l'admin (« Mapping des statuts ») → statut fournisseur normalisé.
const STATUS_OF_SITE_STATUS = Object.freeze({
  'En attente': PROVIDER_STATUS.PENDING,
  'En cours': PROVIDER_STATUS.PROCESSING,
  'Terminé': PROVIDER_STATUS.SUCCESS,
  'Échoué': PROVIDER_STATUS.REJECTED,
  'Rejeté': PROVIDER_STATUS.REJECTED,
  'Annulé': PROVIDER_STATUS.REJECTED,
  'Remboursé': PROVIDER_STATUS.REJECTED,
});

// Champ du site à choisir dans « Mapping des champs » pour renommer le code produit et la référence.
const PRODUCT_CODE_KEY = normalizeKey('service_code');
const REFERENCE_KEY = normalizeKey('reference_id');
const ERROR_STATUSES = ['error', 'failed', 'rejected'];

const trackingOf = (provider) => provider.trackingConfig || {};
const orderIdFieldOf = (provider) => trackingOf(provider).orderIdField || 'order_id';

function authHeaders(cfg, token) {
  if (!token) return {};
  if (cfg.authType === 'basic') return { Authorization: `Basic ${Buffer.from(token).toString('base64')}` };
  if (cfg.authType === 'bearer') return { Authorization: `Bearer ${token}` };
  return { [cfg.authHeader || 'Authorization']: token };
}

function createContext(provider, deps = {}) {
  const { decrypt = defaultDecrypt, logRequest, axiosInstance } = deps;
  const cfg = provider.apiConfig || {};
  if (!cfg.baseUrl) throw new ProviderError(ERROR_KIND.CONFIG, 'URL de base manquante');
  if (cfg.requestFormat === 'xml') throw new ProviderError(ERROR_KIND.CONFIG, 'Le format XML n\'est pas pris en charge : choisissez JSON ou Form-data');
  let token = null;
  if (cfg.apiKey) {
    try { token = decrypt(cfg.apiKey); } catch { throw new ProviderError(ERROR_KIND.CONFIG, 'Impossible de déchiffrer la clé API'); }
  }
  const http = createHttpClient({
    providerId: String(provider._id),
    baseUrl: cfg.baseUrl,
    headers: authHeaders(cfg, token),
    timeouts: { read: cfg.readTimeoutMs || 30000, placement: cfg.placementTimeoutMs || 60000 },
    logRequest,
    axiosInstance,
  });
  return { provider, http };
}

const limits = () => DEFAULT_LIMITS;

/** Ce que la configuration permet : lecture du statut (adresse renseignée), callback (secret renseigné). */
function capabilitiesOf({ provider }) {
  const tracking = trackingOf(provider);
  const mode = tracking.mode || 'polling';
  const canRead = mode !== 'webhook' && Boolean((provider.apiConfig || {}).statusEndpoint);
  const canReceive = mode !== 'polling' && Boolean(tracking.webhookSecret);
  return {
    orderStatus: {
      available: canRead, version: null, path: canRead ? provider.apiConfig.statusEndpoint : null, lookups: ['order_uuid'],
      bulk: false, maxItems: 1, maxBodyBytes: 65536, maxResponseBytes: 1048576, unavailableState: null,
    },
    // L'adresse de callback est à saisir chez le fournisseur : elle n'est pas transmise avec la commande.
    feedback: { callback: false, configuredAtSupplier: canReceive, polling: canRead },
  };
}

async function getAccount(ctx) {
  // Aucune adresse de compte commune à toutes les API REST : rien n'a pu être vérifié.
  return {
    checked: false,
    balance: null,
    currency: null,
    capabilities: capabilitiesOf(ctx),
    warnings: ['La clé API ne peut pas être vérifiée à l\'avance pour ce type d\'intégration : passez une première commande de contrôle.'],
    raw: {},
  };
}

/** Valeur simple située à « a.b.c » dans la réponse, ou null. */
function valueAt(body, path) {
  let value = body;
  for (const part of String(path || '').split('.')) {
    value = value !== null && typeof value === 'object' && Object.hasOwn(value, part) ? value[part] : undefined;
  }
  return value === undefined || value === null || typeof value === 'object' ? null : value;
}

const textAt = (body, path) => { const value = valueAt(body, path); return value === null ? null : String(value); };
const numberAt = (body, path) => { const value = Number(valueAt(body, path) ?? NaN); return Number.isFinite(value) ? value : null; };

function statusFrom(provider, rawStatus) {
  const wanted = String(rawStatus ?? '').trim().toLowerCase();
  const rule = (provider.statusMapping || []).find((m) => String(m.providerStatus || '').trim().toLowerCase() === wanted);
  return (rule && STATUS_OF_SITE_STATUS[rule.siteStatus]) || PROVIDER_STATUS.UNRECOGNIZED;
}

function assertObject(data) {
  if (data === null || typeof data !== 'object') throw new ProviderError(ERROR_KIND.BAD_RESPONSE, 'Réponse illisible du fournisseur');
  return data;
}

async function placeOrder(ctx, req) {
  const { orderId, referenceId, productCode, fields, quantityField, quantity } = req;
  const cfg = ctx.provider.apiConfig || {};
  if (!cfg.orderEndpoint) throw new ProviderError(ERROR_KIND.CONFIG, 'Adresse de création de commande manquante');

  const renamed = (key, fallback) => {
    const rule = (ctx.provider.fieldMapping || []).find((m) => m && m.providerField && normalizeKey(m.siteField) === key);
    return rule ? rule.providerField : fallback;
  };
  const values = {
    ...fields,
    [renamed(REFERENCE_KEY, 'reference_id')]: referenceId,
    [renamed(PRODUCT_CODE_KEY, 'product_id')]: productCode,
    ...(quantityField ? { [quantityField]: quantity } : {}),
  };

  const request = { method: cfg.httpMethod === 'GET' ? 'GET' : 'POST', path: cfg.orderEndpoint, purpose: 'placement', bucket: 'placement', orderId, referenceId };
  if (request.method === 'GET') {
    request.query = values;
  } else if (cfg.requestFormat === 'form-data') {
    request.body = new URLSearchParams(Object.entries(values).map(([key, value]) => [key, String(value)])).toString();
    request.headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  } else {
    request.body = values;
  }

  const data = assertObject((await ctx.http.request(request)).data);
  // Une réponse HTTP 200 peut contenir un refus.
  if (data.error || data.success === false || ERROR_STATUSES.includes(String(data.status ?? '').toLowerCase())) {
    const message = [data.error && data.error.message, data.error, data.message].find((text) => typeof text === 'string' && text.trim());
    throw new ProviderError(ERROR_KIND.PROVIDER_REJECTED, String(message || 'Commande refusée par le fournisseur').slice(0, 300));
  }

  return {
    providerOrderUuid: textAt(data, orderIdFieldOf(ctx.provider)),
    providerOrderId: null,
    amount: numberAt(data, 'amount'),
    currency: textAt(data, 'currency'),
    echoedReference: textAt(data, renamed(REFERENCE_KEY, 'reference_id')),
    raw: redact(data),
  };
}

async function getOrderStatus(ctx, ref) {
  const { provider } = ctx;
  const uuid = ref.providerOrderUuid;
  const endpoint = (provider.apiConfig || {}).statusEndpoint;
  if (!uuid || !capabilitiesOf(ctx).orderStatus.available) {
    return { found: false, status: PROVIDER_STATUS.UNAVAILABLE, rawStatus: null, replay: null, providerOrderUuid: uuid || null, quantity: null, completedAt: null, raw: {} };
  }
  const inPath = endpoint.includes('{order_id}');
  const data = assertObject((await ctx.http.request({
    method: 'GET',
    path: inPath ? endpoint.replaceAll('{order_id}', encodeURIComponent(uuid)) : endpoint,
    ...(inPath ? {} : { query: { [orderIdFieldOf(provider)]: uuid } }),
    purpose: 'read',
    bucket: 'status',
  })).data);

  const rawStatus = textAt(data, trackingOf(provider).statusField || 'status');
  return {
    found: rawStatus !== null,
    status: rawStatus === null ? PROVIDER_STATUS.UNAVAILABLE : statusFrom(provider, rawStatus),
    rawStatus,
    replay: textAt(data, trackingOf(provider).resultField || 'unlock_code'),
    providerOrderUuid: uuid,
    quantity: null,
    completedAt: null,
    raw: redact(data),
  };
}

/** Secret webhook : chiffré en base ; les plus anciens y sont encore en clair. */
function webhookSecretOf(provider) {
  const stored = trackingOf(provider).webhookSecret;
  if (!stored) throw new ProviderError(ERROR_KIND.AUTH, 'Aucun secret webhook configuré : callback refusé');
  try { return defaultDecrypt(stored); } catch { return stored; }
}

function assertSignature(provider, { headers = {}, rawBody }) {
  const received = [headers['x-webhook-signature'], headers['x-signature'], headers['x-hub-signature-256']].find((value) => typeof value === 'string');
  if (!received) throw new ProviderError(ERROR_KIND.AUTH, 'Signature webhook manquante');
  const expected = crypto.createHmac('sha256', webhookSecretOf(provider)).update(rawBody || '').digest();
  const given = Buffer.from(received.trim().replace(/^sha256=/i, ''), 'hex');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    throw new ProviderError(ERROR_KIND.AUTH, 'Signature webhook invalide');
  }
}

function parseFeedback({ provider }, { body, headers, rawBody }) {
  assertSignature(provider, { headers, rawBody });
  if (body === null || typeof body !== 'object') throw new ProviderError(ERROR_KIND.VALIDATION, 'Corps de callback invalide');
  const tracking = trackingOf(provider);
  const rawStatus = textAt(body, tracking.statusField || 'status');
  return {
    referenceId: textAt(body, 'reference_id') || textAt(body, 'referenceId'),
    providerOrderUuid: textAt(body, orderIdFieldOf(provider)),
    claimedStatus: rawStatus === null ? null : statusFrom(provider, rawStatus),
    replayText: textAt(body, tracking.resultField || 'unlock_code'),
    verified: true,
  };
}

module.exports = { meta, createContext, limits, capabilitiesOf, getAccount, placeOrder, getOrderStatus, parseFeedback };
