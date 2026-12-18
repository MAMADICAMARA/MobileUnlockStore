'use strict';
// Client HTTP commun à tous les adaptateurs fournisseur.
//
// Responsabilités :
//  - construire l'URL (baseUrl + chemin, sans double « / »), refuser le HTTP non chiffré hors localhost ;
//  - appliquer le budget local (rateLimiter) avant chaque appel ;
//  - classer CHAQUE échec dans ERROR_KIND, en distinguant « jamais parti » de « peut-être reçu » ;
//  - lire Retry-After et bloquer le bucket concerné sur 429 / 503 ;
//  - journaliser chaque appel SANS secret ni donnée client (empreinte du corps uniquement).
//
// Ce module ne relance jamais une requête lui-même : la décision appartient au moteur
// (placementDecision / readDecision dans core/errors.js).

const axios = require('axios');
const { ProviderError, ERROR_KIND } = require('./errors');
const { hashPayload } = require('./redact');
const rateLimiter = require('./rateLimiter');

// Erreurs réseau survenant AVANT l'émission de la requête HTTP : le fournisseur n'a rien reçu.
const UNSENT_NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ERR_INVALID_URL',
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

const MAX_RETRY_AFTER_MS = 60 * 60_000;
const DEFAULT_TIMEOUTS = Object.freeze({ read: 30_000, placement: 45_000 });
const DEFAULT_MAX_CONTENT_LENGTH = 8 * 1024 * 1024; // 8 Mio : limite de réponse annoncée par Dhru pour order_query

/**
 * Convertit un en-tête Retry-After (secondes ou date HTTP) en millisecondes, borné à 1 h.
 * @param {string|number|undefined|null} value
 * @param {number} [now]
 * @returns {number|null}
 */
function parseRetryAfter(value, now = Date.now()) {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim();
  if (/^\d+(\.\d+)?$/.test(text)) return Math.min(Math.round(Number(text) * 1000), MAX_RETRY_AFTER_MS);
  const date = Date.parse(text);
  if (!Number.isNaN(date)) return Math.max(0, Math.min(date - now, MAX_RETRY_AFTER_MS));
  return null;
}

/** baseUrl + chemin, sans « // » au milieu. */
function joinUrl(baseUrl, path = '') {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  if (!path) return base;
  const suffix = String(path).startsWith('/') ? String(path) : `/${path}`;
  return `${base}${suffix}`;
}

/**
 * Vérifie qu'une URL de base est utilisable : HTTPS obligatoire, sauf localhost (tests).
 * @param {string} baseUrl
 * @returns {URL}
 */
function assertSafeBaseUrl(baseUrl) {
  let url;
  try {
    url = new URL(String(baseUrl || ''));
  } catch {
    throw new ProviderError(ERROR_KIND.CONFIG, 'URL de base du fournisseur invalide.');
  }
  const localHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && localHosts.has(url.hostname))) {
    throw new ProviderError(ERROR_KIND.CONFIG, 'Le fournisseur doit être joint en HTTPS (le jeton ne doit jamais circuler en clair).');
  }
  if (url.username || url.password) {
    throw new ProviderError(ERROR_KIND.CONFIG, "L'URL de base ne doit pas contenir d'identifiants.");
  }
  return url;
}

/** Message d'erreur fournisseur lisible, sans secret, tronqué. */
function extractProviderMessage(data) {
  if (data === null || data === undefined) return null;
  let message = null;
  if (typeof data === 'string') {
    message = data.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  } else if (typeof data === 'object') {
    const errorList = data.ERROR || data.errors;
    message = data.message
      || data.error_description
      || (typeof data.error === 'string' ? data.error : data.error?.message)
      || (Array.isArray(errorList) ? (errorList[0]?.MESSAGE || errorList[0]?.message) : null)
      || null;
  }
  if (!message) return null;
  return String(message).slice(0, 300);
}

/**
 * Classe une erreur réseau axios (aucune réponse HTTP reçue).
 * @returns {ProviderError}
 */
function classifyNetworkError(error, purpose) {
  const code = error?.code || error?.cause?.code || null;
  const message = String(error?.message || '');
  if (code && UNSENT_NETWORK_CODES.has(code)) {
    return new ProviderError(ERROR_KIND.UNSENT, `Fournisseur injoignable (${code}).`, { details: { networkCode: code } });
  }
  if (/maxContentLength/i.test(message) || code === 'ERR_BAD_RESPONSE') {
    // La réponse existe mais dépasse la taille autorisée : pour un placement, la commande a pu être traitée.
    const kind = purpose === 'placement' ? ERROR_KIND.AMBIGUOUS : ERROR_KIND.TOO_LARGE;
    return new ProviderError(kind, 'Réponse du fournisseur trop volumineuse.', { details: { networkCode: code } });
  }
  if (code === 'ERR_CANCELED') {
    return new ProviderError(ERROR_KIND.AMBIGUOUS, 'Requête annulée en cours de route.', { details: { networkCode: code } });
  }
  const label = code === 'ETIMEDOUT' || code === 'ECONNABORTED' ? 'Délai dépassé' : 'Connexion interrompue';
  return new ProviderError(ERROR_KIND.AMBIGUOUS, `${label} : la requête a pu être reçue par le fournisseur.`, {
    details: { networkCode: code },
  });
}

/**
 * Classe une réponse HTTP non 2xx.
 * @returns {ProviderError}
 */
function classifyHttpStatus(status, data, headers, now) {
  const providerMessage = extractProviderMessage(data);
  const retryAfterMs = parseRetryAfter(headers?.['retry-after'], now);
  const info = { httpStatus: status, providerMessage, retryAfterMs };
  if (status === 402) {
    return new ProviderError(ERROR_KIND.INSUFFICIENT_FUNDS, 'Solde insuffisant chez le fournisseur (HTTP 402).', info);
  }
  if (status === 401 || status === 403) {
    return new ProviderError(ERROR_KIND.AUTH, `Authentification refusée par le fournisseur (HTTP ${status}).`, info);
  }
  if (status === 429) {
    return new ProviderError(ERROR_KIND.RATE_LIMITED, 'Limite d’appels du fournisseur atteinte (HTTP 429).', info);
  }
  if (status === 503) {
    return new ProviderError(ERROR_KIND.UNAVAILABLE, 'Fournisseur temporairement indisponible (HTTP 503).', info);
  }
  if (status === 413) {
    return new ProviderError(ERROR_KIND.TOO_LARGE, 'Requête trop volumineuse (HTTP 413).', info);
  }
  if (status === 408) {
    return new ProviderError(ERROR_KIND.UNSENT, 'Le fournisseur a abandonné la requête avant traitement (HTTP 408).', info);
  }
  if (status >= 400 && status < 500) {
    return new ProviderError(ERROR_KIND.INVALID_REQUEST, `Requête refusée par le fournisseur (HTTP ${status}).`, info);
  }
  // 5xx (hors 503) : le serveur a peut-être traité la requête avant d'échouer.
  return new ProviderError(ERROR_KIND.AMBIGUOUS, `Erreur serveur du fournisseur (HTTP ${status}).`, info);
}

/**
 * @typedef {Object} HttpClientOptions
 * @property {string} providerId identifiant du fournisseur (budget, journal)
 * @property {string} baseUrl URL de base (HTTPS obligatoire hors localhost)
 * @property {Object<string,string>} [headers] en-têtes fixes, y compris l'authentification (jamais journalisés)
 * @property {{read?:number, placement?:number}} [timeouts] délais en ms
 * @property {Object<string,{capacity:number, windowMs:number}>} [limits] budgets par bucket
 * @property {(entry:Object)=>Promise<void>|void} [logRequest] écrit une entrée de journal (ProviderRequestLog)
 * @property {import('axios').AxiosInstance} [axiosInstance] injection pour les tests
 * @property {number} [maxContentLength]
 */

/**
 * @typedef {Object} HttpRequest
 * @property {string} [method='GET']
 * @property {string} path chemin relatif à baseUrl (ex. '/account')
 * @property {Object} [query] paramètres d'URL
 * @property {*} [body] corps (objet → JSON ; chaîne → envoyée telle quelle)
 * @property {Object<string,string>} [headers] en-têtes additionnels
 * @property {'read'|'placement'} [purpose='read'] un placement est une opération payante
 * @property {string} [bucket] budget à consommer (par défaut : 'placement' ou 'status')
 * @property {number} [timeoutMs]
 * @property {string} [orderId] pour le journal
 * @property {string} [referenceId] pour le journal
 * @property {number} [maxContentLength]
 */

/**
 * @typedef {Object} HttpResponse
 * @property {number} status
 * @property {Object} headers
 * @property {*} data corps décodé (objet si JSON, sinon chaîne)
 * @property {number} durationMs
 */

/**
 * @param {HttpClientOptions} options
 */
function createHttpClient(options) {
  const {
    providerId,
    baseUrl,
    headers: fixedHeaders = {},
    timeouts = {},
    limits = {},
    logRequest,
    axiosInstance,
    maxContentLength = DEFAULT_MAX_CONTENT_LENGTH,
  } = options || {};

  if (!providerId) throw new ProviderError(ERROR_KIND.CONFIG, 'createHttpClient : providerId requis.');
  assertSafeBaseUrl(baseUrl);
  const client = axiosInstance || axios.create();
  const effectiveTimeouts = { ...DEFAULT_TIMEOUTS, ...timeouts };

  async function writeLog(entry) {
    if (typeof logRequest !== 'function') return;
    try {
      await logRequest(entry);
    } catch {
      // Le journal ne doit jamais faire échouer un appel fournisseur.
    }
  }

  /**
   * @param {HttpRequest} req
   * @returns {Promise<HttpResponse>}
   */
  async function request(req) {
    const method = String(req.method || 'GET').toUpperCase();
    const purpose = req.purpose === 'placement' ? 'placement' : 'read';
    const bucket = req.bucket || (purpose === 'placement' ? 'placement' : 'status');
    const url = joinUrl(baseUrl, req.path);
    const startedAt = Date.now();
    const baseEntry = {
      providerId: String(providerId),
      orderId: req.orderId ? String(req.orderId) : null,
      referenceId: req.referenceId || null,
      purpose,
      bucket,
      method,
      path: String(req.path || '/'),
      payloadHash: req.body === undefined ? null : hashPayload(req.body),
      at: new Date(startedAt),
    };

    const budget = rateLimiter.tryAcquire(providerId, bucket, limits[bucket], 1, startedAt);
    if (!budget.ok) {
      const error = new ProviderError(ERROR_KIND.RATE_LIMITED, 'Budget local d’appels épuisé : requête non envoyée.', {
        retryAfterMs: budget.waitMs,
        details: { local: true },
      });
      await writeLog({ ...baseEntry, httpStatus: null, errorKind: error.kind, durationMs: 0, retryAfterMs: budget.waitMs });
      throw error;
    }

    const requestHeaders = { Accept: 'application/json', ...fixedHeaders, ...(req.headers || {}) };
    let data = req.body;
    if (data !== undefined && data !== null && typeof data === 'object' && !Buffer.isBuffer(data)) {
      requestHeaders['Content-Type'] = requestHeaders['Content-Type'] || 'application/json';
      data = JSON.stringify(data);
    }

    let response;
    try {
      response = await client.request({
        method,
        url,
        params: req.query,
        data,
        headers: requestHeaders,
        timeout: req.timeoutMs || effectiveTimeouts[purpose] || DEFAULT_TIMEOUTS.read,
        maxContentLength: req.maxContentLength || maxContentLength,
        maxBodyLength: 1024 * 1024,
        maxRedirects: 0, // une redirection pourrait renvoyer le jeton ailleurs
        validateStatus: () => true,
        transitional: { clarifyTimeoutError: true, silentJSONParsing: true },
      });
    } catch (networkError) {
      const error = classifyNetworkError(networkError, purpose);
      await writeLog({ ...baseEntry, httpStatus: null, errorKind: error.kind, durationMs: Date.now() - startedAt, retryAfterMs: null });
      throw error;
    }

    const durationMs = Date.now() - startedAt;
    const status = response.status;
    let body = response.data;
    if (typeof body === 'string') {
      const trimmed = body.trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try { body = JSON.parse(trimmed); } catch { /* laissé en chaîne : l'adaptateur décidera */ }
      }
    }

    if (status >= 200 && status < 300) {
      await writeLog({ ...baseEntry, httpStatus: status, errorKind: null, durationMs, retryAfterMs: null });
      return { status, headers: response.headers || {}, data: body, durationMs };
    }

    if (status >= 300 && status < 400) {
      const error = new ProviderError(
        purpose === 'placement' ? ERROR_KIND.AMBIGUOUS : ERROR_KIND.BAD_RESPONSE,
        `Redirection inattendue du fournisseur (HTTP ${status}) : vérifier l'URL de base.`,
        { httpStatus: status },
      );
      await writeLog({ ...baseEntry, httpStatus: status, errorKind: error.kind, durationMs, retryAfterMs: null });
      throw error;
    }

    const error = classifyHttpStatus(status, body, response.headers, Date.now());
    if ((error.kind === ERROR_KIND.RATE_LIMITED || error.kind === ERROR_KIND.UNAVAILABLE) && error.retryAfterMs) {
      rateLimiter.block(providerId, bucket, error.retryAfterMs);
    } else if (error.kind === ERROR_KIND.RATE_LIMITED) {
      rateLimiter.block(providerId, bucket, 60_000);
    }
    await writeLog({ ...baseEntry, httpStatus: status, errorKind: error.kind, durationMs, retryAfterMs: error.retryAfterMs });
    throw error;
  }

  return { request, baseUrl: String(baseUrl).replace(/\/+$/, '') };
}

module.exports = {
  createHttpClient,
  parseRetryAfter,
  joinUrl,
  assertSafeBaseUrl,
  extractProviderMessage,
  classifyNetworkError,
  classifyHttpStatus,
  UNSENT_NETWORK_CODES,
  DEFAULT_TIMEOUTS,
};
