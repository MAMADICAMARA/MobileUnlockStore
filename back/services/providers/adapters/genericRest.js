'use strict';
// Adaptateur REST générique piloté par la configuration Provider.
// Chaque point d'entrée (placement, statut) est configuré dans apiConfig.
// Supporte HMAC SHA-256 sur les callbacks si trackingConfig.webhookSecret est défini.

const crypto = require('crypto');
const { createHttpClient } = require('../core/http');
const { ProviderError, ERROR_KIND } = require('../core/errors');
const { PROVIDER_STATUS } = require('../core/states');
const { redact } = require('../core/redact');
const { DEFAULT_LIMITS } = require('../core/rateLimiter');
const { decrypt: defaultDecrypt } = require('../../../utils/encryption');

const meta = Object.freeze({
  integrationType: 'generic_rest',
  label: 'API REST personnalisée',
  defaultBaseUrl: null,
  authStyle: 'bearer',
});

function createContext(provider, deps = {}) {
  const { decrypt = defaultDecrypt, logRequest, axiosInstance } = deps;
  const cfg = provider.apiConfig || {};
  if (!cfg.baseUrl) throw new ProviderError(ERROR_KIND.CONFIG, 'baseUrl manquant pour l\'API REST générique');
  let token = null;
  if (cfg.apiKey) {
    try { token = decrypt(cfg.apiKey); } catch { throw new ProviderError(ERROR_KIND.CONFIG, 'Impossible de déchiffrer la clé API'); }
  }
  const authHeader = cfg.authHeader || 'Authorization';
  const headers = {};
  if (token) {
    headers[authHeader] = cfg.authType === 'api_key' ? token : `Bearer ${token}`;
  }
  const http = createHttpClient({
    providerId: String(provider._id),
    baseUrl: cfg.baseUrl,
    headers,
    timeouts: { read: cfg.readTimeoutMs || 30000, placement: cfg.placementTimeoutMs || 60000 },
    logRequest,
    axiosInstance,
  });
  return { provider, http };
}

function limits() {
  return {
    status: { max: DEFAULT_LIMITS.status.max, windowMs: DEFAULT_LIMITS.status.windowMs },
    placement: { max: DEFAULT_LIMITS.placement.max, windowMs: DEFAULT_LIMITS.placement.windowMs },
    account: { max: DEFAULT_LIMITS.account.max, windowMs: DEFAULT_LIMITS.account.windowMs },
    catalog: { max: DEFAULT_LIMITS.catalog.max, windowMs: DEFAULT_LIMITS.catalog.windowMs },
  };
}

function capabilitiesOf(ctx) {
  const cached = ctx.provider.capabilities;
  if (cached && cached.orderStatus) return cached;
  return {
    orderStatus: { available: false, version: null, path: null, lookups: [], bulk: false, maxItems: 1, maxBodyBytes: 65536, maxResponseBytes: 1048576, unavailableState: null },
    feedback: { callback: !!(ctx.provider.trackingConfig && ctx.provider.trackingConfig.webhookSecret), polling: false },
  };
}

async function getAccount(ctx) {
  // REST générique : pas de /account standard. Retourne des capacités minimales.
  return {
    balance: null,
    currency: null,
    capabilities: capabilitiesOf(ctx),
    warnings: ['getAccount non disponible pour ce type d\'intégration — test de connexion limité'],
    raw: {},
  };
}

function resolveValue(body, field) {
  if (!field) return null;
  const parts = field.split('.');
  let v = body;
  for (const p of parts) { v = v && v[p]; }
  return v !== undefined ? v : null;
}

function mapStatusGeneric(raw, statusMapping) {
  if (!raw) return PROVIDER_STATUS.UNRECOGNIZED;
  const str = String(raw);
  if (!statusMapping || typeof statusMapping !== 'object') return PROVIDER_STATUS.UNRECOGNIZED;
  const mapped = statusMapping[str] || statusMapping[str.toLowerCase()];
  if (!mapped) return PROVIDER_STATUS.UNRECOGNIZED;
  const known = Object.values(PROVIDER_STATUS);
  return known.includes(mapped) ? mapped : PROVIDER_STATUS.UNRECOGNIZED;
}

async function placeOrder(ctx, req) {
  const { orderId, referenceId, productCode, fields, quantityField, quantity } = req;
  const cfg = ctx.provider.apiConfig || {};
  const endpoint = cfg.orderEndpoint;
  if (!endpoint) throw new ProviderError(ERROR_KIND.CONFIG, 'orderEndpoint manquant dans la configuration');

  const fieldMapping = ctx.provider.fieldMapping || [];
  const body = { ...fields, [fieldMapping.referenceId || 'reference_id']: referenceId, [fieldMapping.productCode || 'product_id']: productCode };
  if (quantityField) body[quantityField] = quantity;

  const method = (cfg.httpMethod || 'POST').toUpperCase();
  const resp = await ctx.http.request({ method, path: endpoint, body, purpose: 'placement', bucket: 'placement', orderId, referenceId });
  const data = resp.data;

  const orderIdField = (ctx.provider.trackingConfig && ctx.provider.trackingConfig.orderIdField) || 'order_id';
  const uuid = resolveValue(data, orderIdField);

  return {
    providerOrderUuid: uuid ? String(uuid) : null,
    providerOrderId: null,
    amount: resolveValue(data, 'amount') != null ? Number(resolveValue(data, 'amount')) : null,
    currency: resolveValue(data, 'currency') || null,
    echoedReference: resolveValue(data, fieldMapping.referenceId || 'reference_id') || null,
    raw: redact(data),
  };
}

async function getOrderStatus(ctx, ref) {
  const uuid = ref.providerOrderUuid;
  const cfg = ctx.provider.apiConfig || {};
  const tracking = ctx.provider.trackingConfig || {};
  const statusEndpoint = cfg.statusEndpoint;
  if (!statusEndpoint) return { found: false, status: PROVIDER_STATUS.UNAVAILABLE, rawStatus: null, replay: null, providerOrderUuid: uuid, quantity: null, completedAt: null, raw: {} };

  const orderIdField = tracking.orderIdField || 'order_id';
  const resp = await ctx.http.request({ method: 'GET', path: statusEndpoint, query: { [orderIdField]: uuid }, purpose: 'read', bucket: 'status' });
  const data = resp.data;

  const statusField = tracking.statusField || 'status';
  const rawStatus = resolveValue(data, statusField);
  const resultField = tracking.resultField || 'result';
  const statusMapping = ctx.provider.statusMapping || {};

  return {
    found: rawStatus != null,
    status: mapStatusGeneric(rawStatus, statusMapping),
    rawStatus: rawStatus != null ? String(rawStatus) : null,
    replay: resolveValue(data, resultField) != null ? String(resolveValue(data, resultField)) : null,
    providerOrderUuid: uuid,
    quantity: null,
    completedAt: null,
    raw: redact(data),
  };
}

function parseFeedback(ctx, { body, headers, rawBody }) {
  const tracking = ctx.provider.trackingConfig || {};
  if (tracking.webhookSecret) {
    let secret;
    try { secret = require('../../../utils/encryption').decrypt(tracking.webhookSecret); } catch { throw new ProviderError(ERROR_KIND.AUTH, 'Impossible de déchiffrer le secret webhook'); }
    const sigHeader = headers && (headers['x-signature'] || headers['x-webhook-signature'] || headers['x-hub-signature-256']);
    if (!sigHeader) throw new ProviderError(ERROR_KIND.AUTH, 'Signature webhook manquante (générique)');
    const raw = rawBody instanceof Buffer ? rawBody : Buffer.from(String(rawBody || ''));
    const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(sigHeader), Buffer.from(expected))) {
      throw new ProviderError(ERROR_KIND.AUTH, 'Signature webhook invalide (générique)');
    }
  }

  if (!body || typeof body !== 'object') throw new ProviderError(ERROR_KIND.VALIDATION, 'Corps de callback invalide');

  const statusMapping = ctx.provider.statusMapping || {};
  const tracking2 = ctx.provider.trackingConfig || {};
  const rawStatus = body[(tracking2.statusField || 'status')] || null;
  const hasSecret = !!(tracking.webhookSecret);

  return {
    referenceId: body.reference_id || body.referenceId || null,
    providerOrderUuid: body.order_id || body.orderId || null,
    claimedStatus: rawStatus ? mapStatusGeneric(rawStatus, statusMapping) : null,
    replayText: body.result || body.replay || null,
    verified: hasSecret,
  };
}

module.exports = { meta, createContext, limits, capabilitiesOf, getAccount, placeOrder, getOrderStatus, parseFeedback };
