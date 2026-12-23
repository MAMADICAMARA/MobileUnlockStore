'use strict';
// back/controllers/providerController.js
// Administration des fournisseurs API et des commandes fournisseur (routes protect + admin).
//
// Tout ce qui touche à l'API d'un fournisseur passe par le moteur (services/providerEngine) :
// test en lecture seule, catalogue, vérification, réconciliation, renvoi gardé, remboursement
// unique. Ce contrôleur ne contacte JAMAIS lui-même un fournisseur et ne modifie jamais un solde.
//
// Garde-fous :
//  - aucune clé API ni secret webhook dans une réponse (remplacés par hasApiKey / hasWebhookSecret) ;
//  - liste blanche des champs modifiables : automationEnabled, capabilities, health et catalogSync
//    ne sont jamais modifiables par createProvider / updateProvider ;
//  - changer l'URL de base, la clé API ou le type d'intégration désactive l'automatisation
//    (nouveau test de connexion, puis nouvelle activation) ;
//  - l'activation de l'automatisation est une étape séparée dont les prérequis sont vérifiés ici ;
//  - renvoi et remboursement admin passent par le moteur (requeueOrder, refundOrderOnce) :
//    jamais de second placement payant, jamais de double crédit.

const Provider = require('../models/Provider');
const ProviderService = require('../models/ProviderService');
const ProviderCatalogItem = require('../models/ProviderCatalogItem');
const ProviderEvent = require('../models/ProviderEvent');
const Order = require('../models/Order');
const Service = require('../models/Service');
const { encrypt } = require('../utils/encryption');
const { describeError } = require('../middleware/errors');
const { publishedProducts } = require('../services/catalogView');
const { readBenefit, coversCost, FLOOR_MESSAGE } = require('../services/finance/pricing');
const { currentRates } = require('../services/finance/rates');
const { currentSettings, notConfigured } = require('../services/finance/settings');
const { planReprice, recordChanges, changeOf, repriceOne, financialContext, stateOf } = require('../services/finance/repricing');
const { runLockedSync } = require('../services/providerEngine/catalogScheduler');
const { logAdmin } = require('../utils/activityLogger');
const { unchangedSince } = require('../utils/cas');
const { releaseHeldOrders } = require('../services/providerEngine/health');
const logger = require('../utils/logger');
const providerEngine = require('../services/providerEngine');
const { EngineError, ENGINE_ERROR_CODE, isEngineError } = require('../services/providerEngine/errors');
const providerRegistry = require('../services/providers');
const { isProviderError } = require('../services/providers/core/errors');
const { assertSafeBaseUrl } = require('../services/providers/core/http');
const { redact, maskIdentifier } = require('../services/providers/core/redact');
const { httpsCallbackBase } = require('../services/providerEngine/callbackUrl');
const {
  ENGINE_STATES,
  LOCAL_ACTIVE_STATUSES,
} = require('../services/providers/core/states');

// ════════════════════════════════════════════════════════════════════════
// CONSTANTES
// ════════════════════════════════════════════════════════════════════════

const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;
const SLUG_PATTERN = /^[a-z0-9-]{1,64}$/;
const MAX_SECRET_LENGTH = 8192;
const MAX_NOTE_LENGTH = 1000;
const MAX_SEARCH_LENGTH = 100;

// Champs modifiables par createProvider / updateProvider. Tout le reste est ignoré.
const WRITABLE_TOP_LEVEL = Object.freeze(['name', 'slug', 'description', 'logoUrl', 'isActive', 'integrationType']);
const WRITABLE_NESTED = Object.freeze({
  apiConfig: Object.freeze(['baseUrl', 'authType', 'apiKey', 'authHeader', 'requestFormat', 'httpMethod',
    'orderEndpoint', 'statusEndpoint', 'environment', 'readTimeoutMs', 'placementTimeoutMs', 'dhruFieldsShape', 'dhruFeedbackMode']),
  trackingConfig: Object.freeze(['mode', 'webhookSecret', 'pollingIntervalMinutes', 'statusField', 'orderIdField',
    'resultField', 'initialPollSeconds', 'pollSeconds', 'maxPollSeconds', 'unavailableBackoffSeconds']),
  retryConfig: Object.freeze(['maxRetries', 'retryDelays', 'autoRefundOnFailure']),
});
const WRITABLE_LISTS = Object.freeze(['fieldMapping', 'statusMapping']);

// Un remboursement ou une annulation ne se décide jamais par correspondance de statuts :
// ils passent uniquement par la transition de remboursement unique du moteur.
const FORBIDDEN_MAPPED_STATUSES = Object.freeze(['Remboursé', 'Annulé']);

// Changer l'un de ces éléments invalide le test de connexion et désactive l'automatisation.
const AUTOMATION_RESET_CHANGES = Object.freeze(['baseUrl', 'apiKey', 'integrationType']);

const CHANGE_LABELS = Object.freeze({
  baseUrl: 'URL de base',
  apiKey: 'clé API',
  integrationType: 'type d’intégration',
  webhookSecret: 'secret webhook',
});

const FALLBACK_TYPE_LABELS = Object.freeze({
  dhru_fusion_pro: 'Dhru Fusion Pro',
  unlockrapide_pro: 'UnlockRapide API Pro',
  generic_rest: 'API REST personnalisée',
});

const AUTOMATION_CONFIRMATIONS = Object.freeze({
  balanceChecked: 'Confirmer « J’ai vérifié le solde du compte fournisseur ».',
  productsChecked: 'Confirmer « J’ai vérifié les produits associés ».',
  mappingChecked: 'Confirmer « J’ai vérifié la correspondance des champs ».',
  timeoutUnderstood: 'Confirmer « J’ai compris qu’une commande restée sans réponse (timeout) n’est jamais renvoyée automatiquement ».',
});

const HEALTH_LABELS = Object.freeze({
  unknown: 'inconnu',
  ok: 'opérationnel',
  degraded: 'dégradé',
  auth_failed: 'authentification refusée',
  insufficient_funds: 'solde insuffisant',
  paused: 'en pause',
});

// Messages lisibles par type d'erreur fournisseur (jamais le message brut du fournisseur).
const PROVIDER_ERROR_MESSAGES = Object.freeze({
  auth: 'Authentification refusée par le fournisseur : vérifiez le jeton API, sa date d’expiration et l’adresse IP autorisée.',
  unsent: 'Fournisseur injoignable : vérifiez l’URL de base et la connexion réseau du serveur.',
  ambiguous: 'Le fournisseur n’a pas répondu à temps ou la connexion a été interrompue.',
  rate_limited: 'Limite d’appels du fournisseur atteinte : réessayez dans quelques instants.',
  unavailable: 'Fournisseur temporairement indisponible : réessayez plus tard.',
  too_large: 'Réponse du fournisseur trop volumineuse.',
  invalid_request: 'Requête refusée par le fournisseur : vérifiez l’URL de base et le type d’intégration.',
  provider_rejected: 'Le fournisseur a refusé la demande.',
  bad_response: 'Réponse inattendue du fournisseur : vérifiez que l’URL de base pointe bien vers son API.',
  config: 'Configuration invalide : vérifiez l’URL de base (HTTPS obligatoire, sans identifiants) et la clé API.',
  insufficient_funds: 'Solde insuffisant chez le fournisseur.',
  product_unavailable: 'Produit indisponible chez le fournisseur.',
  validation: 'Données refusées avant tout envoi au fournisseur.',
});

const DEFAULT_REFUND_REASON = 'Remboursement manuel depuis le tableau de bord fournisseurs';


// ════════════════════════════════════════════════════════════════════════
// OUTILS COMMUNS
// ════════════════════════════════════════════════════════════════════════

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isObjectId(value) {
  return typeof value === 'string' && OBJECT_ID_PATTERN.test(value);
}

/** Texte sûr pour un journal ou une réponse : séries de chiffres longues (IMEI…) masquées, borné. */
function safeText(value, max = 300) {
  return String(value ?? '')
    .replace(/\d{11,}/g, (digits) => maskIdentifier(digits))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function actorOf(req) {
  return (req.user && (req.user._id || req.user.id)) || null;
}

function fail(res, httpStatus, code, message, extra = {}) {
  return res.status(httpStatus).json({ success: false, code, message, ...extra });
}

function invalidInput(message) {
  return new EngineError(ENGINE_ERROR_CODE.INVALID_INPUT, message);
}

function isEngineErrorLike(err) {
  return isEngineError(err) || Boolean(err && err.name === 'EngineError' && typeof err.code === 'string');
}

function isProviderErrorLike(err) {
  return isProviderError(err) || Boolean(err && err.name === 'ProviderError' && typeof err.kind === 'string');
}

/** Message lisible pour une erreur fournisseur, sans détail technique sensible. */
function providerErrorMessage(error, fallback = 'Le fournisseur n’a pas pu traiter la demande.') {
  const base = PROVIDER_ERROR_MESSAGES[error && error.kind] || fallback;
  const status = error && Number.isInteger(error.httpStatus) ? ` Code HTTP : ${error.httpStatus}.` : '';
  return `${base}${status}`;
}

/**
 * Traduit une erreur en réponse HTTP :
 * EngineError → son statut { success:false, code, message } ; ProviderError → 502 générique ; autre → 500.
 */
function sendError(res, err, fallbackMessage) {
  if (isEngineErrorLike(err)) {
    const status = Number.isInteger(err.httpStatus) && err.httpStatus >= 400 && err.httpStatus <= 599
      ? err.httpStatus
      : 500;
    return fail(res, status, err.code, String(err.message || fallbackMessage));
  }
  if (isProviderErrorLike(err)) {
    logger.warn(`[PROVIDER] ${fallbackMessage} — erreur fournisseur (${err.kind}).`);
    return fail(res, 502, 'PROVIDER_ERROR', providerErrorMessage(err), { kind: err.kind });
  }
  const { status, message } = describeError(err); // données mal formées : 400, jamais une panne
  if (status < 500) return fail(res, status, 'INVALID_INPUT', message);
  logger.error(`[PROVIDER] ${fallbackMessage} — ${safeText(err && err.message)}`);
  return fail(res, 500, 'INTERNAL_ERROR', fallbackMessage);
}

function clampInt(value, fallback, min, max) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

function parsePagination(query, { defaultLimit, maxLimit }) {
  const page = clampInt(query.page, 1, 1, 1_000_000);
  const limit = clampInt(query.limit, defaultLimit, 1, maxLimit);
  return { page, limit, skip: (page - 1) * limit };
}

function paginationOf(total, page, limit) {
  return { total, page, limit, pages: Math.ceil(total / limit) };
}

const INVALID = Symbol('invalid');

/** 'true'/'1' → true, 'false'/'0' → false, absent → undefined, autre → INVALID. */
function parseBooleanParam(value) {
  if (value === undefined || value === '') return undefined;
  if (value === true || value === 'true' || value === '1') return true;
  if (value === false || value === 'false' || value === '0') return false;
  return INVALID;
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Texte facultatif saisi par l'admin (note, motif) : chaîne bornée, sinon erreur 400. */
function optionalText(value, label, max = MAX_NOTE_LENGTH) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw invalidInput(`${label} doit être un texte.`);
  const text = value.trim();
  if (text.length > max) throw invalidInput(`${label} ne doit pas dépasser ${max} caractères.`);
  return text;
}

async function recordAdminEvent(providerId, actorId, outcome, message, details = null) {
  try {
    await ProviderEvent.create({ providerId, type: 'admin', outcome, message, details, actorId: actorId || null });
  } catch (err) {
    logger.warn(`[PROVIDER] Événement d’audit non enregistré (${outcome}) : ${safeText(err && err.message)}`);
  }
}

// ════════════════════════════════════════════════════════════════════════
// FOURNISSEURS — présentation et saisie
// ════════════════════════════════════════════════════════════════════════

/**
 * Copie d'un fournisseur sans aucun secret : apiConfig.apiKey et trackingConfig.webhookSecret sont
 * remplacés par les booléens hasApiKey / hasWebhookSecret.
 * @param {Object} provider document Mongoose ou objet simple
 * @returns {Object}
 */
function sanitizeProvider(provider) {
  const obj = provider && typeof provider.toObject === 'function' ? provider.toObject() : { ...(provider || {}) };
  const { apiKey, ...apiConfig } = isPlainObject(obj.apiConfig) ? obj.apiConfig : {};
  const { webhookSecret, ...trackingConfig } = isPlainObject(obj.trackingConfig) ? obj.trackingConfig : {};
  obj.apiConfig = { ...apiConfig, hasApiKey: typeof apiKey === 'string' && apiKey.length > 0 };
  obj.trackingConfig = { ...trackingConfig, hasWebhookSecret: typeof webhookSecret === 'string' && webhookSecret.length > 0 };
  return obj;
}

/**
 * Extrait du corps de requête les seuls chemins modifiables (liste blanche).
 * @param {Object} body
 * @returns {{paths:Object<string,*>, error?:string}}
 */
function pickWritablePaths(body) {
  const source = isPlainObject(body) ? body : {};
  const paths = {};
  for (const key of WRITABLE_TOP_LEVEL) {
    if (source[key] !== undefined) paths[key] = source[key];
  }
  for (const [group, keys] of Object.entries(WRITABLE_NESTED)) {
    const value = source[group];
    if (value === undefined || value === null) continue;
    if (!isPlainObject(value)) return { paths, error: `« ${group} » doit être un objet.` };
    for (const key of keys) {
      if (value[key] !== undefined) paths[`${group}.${key}`] = value[key];
    }
  }
  for (const key of WRITABLE_LISTS) {
    if (source[key] === undefined) continue;
    if (!Array.isArray(source[key])) return { paths, error: `« ${key} » doit être une liste.` };
    paths[key] = source[key];
  }
  return { paths };
}

/**
 * Secret saisi (clé API, secret webhook) : vide = inchangé ; null = effacé si autorisé ; sinon chaîne bornée.
 * @returns {string|null} message d'erreur
 */
function normalizeSecretPath(paths, path, label, { allowClear }) {
  if (!(path in paths)) return null;
  const value = paths[path];
  if (value === null) {
    if (allowClear) paths[path] = '';
    else delete paths[path];
    return null;
  }
  if (typeof value !== 'string') return `${label} doit être une chaîne de caractères.`;
  const trimmed = value.trim();
  if (!trimmed) {
    delete paths[path];
    return null;
  }
  if (trimmed.length > MAX_SECRET_LENGTH) return `${label} dépasse ${MAX_SECRET_LENGTH} caractères.`;
  paths[path] = trimmed;
  return null;
}

/**
 * Contrôles et normalisations avant application (slug, type, URL, secrets, statuts interdits).
 * @param {Object<string,*>} paths modifiés sur place
 * @returns {string|null} message d'erreur
 */
function normalizeWritablePaths(paths) {
  if ('name' in paths && (typeof paths.name !== 'string' || !paths.name.trim())) {
    return 'Le nom du fournisseur est requis.';
  }
  if ('slug' in paths) {
    const slug = typeof paths.slug === 'string' ? paths.slug.trim().toLowerCase() : '';
    if (!SLUG_PATTERN.test(slug)) {
      return 'Le slug ne peut contenir que des lettres minuscules, des chiffres et des tirets (64 caractères au plus).';
    }
    paths.slug = slug;
  }
  if ('integrationType' in paths && !providerRegistry.INTEGRATION_TYPES.includes(paths.integrationType)) {
    return `Type d’intégration inconnu. Types acceptés : ${providerRegistry.INTEGRATION_TYPES.join(', ')}.`;
  }
  if (paths['apiConfig.requestFormat'] === 'xml') return 'Le format XML n’est pas pris en charge. Choisissez JSON ou formulaire.';
  if ('apiConfig.baseUrl' in paths) {
    if (typeof paths['apiConfig.baseUrl'] !== 'string') return 'L’URL de base doit être une chaîne de caractères.';
    paths['apiConfig.baseUrl'] = paths['apiConfig.baseUrl'].trim();
  }
  const secretError = normalizeSecretPath(paths, 'apiConfig.apiKey', 'La clé API', { allowClear: false })
    || normalizeSecretPath(paths, 'trackingConfig.webhookSecret', 'Le secret webhook', { allowClear: true });
  if (secretError) return secretError;
  const mappings = Array.isArray(paths.statusMapping) ? paths.statusMapping : [];
  if (mappings.some((m) => isPlainObject(m) && FORBIDDEN_MAPPED_STATUSES.includes(m.siteStatus))) {
    return '« Remboursé » et « Annulé » ne peuvent pas être la cible d’une correspondance de statuts : un remboursement passe uniquement par sa transition dédiée.';
  }
  return null;
}

const SECRET_PATHS = Object.freeze(['apiConfig.apiKey', 'trackingConfig.webhookSecret']);

/** Applique les chemins validés au document. Les secrets sont toujours enregistrés chiffrés. */
function applyWritablePaths(provider, paths) {
  for (const [path, value] of Object.entries(paths)) {
    provider.set(path, value && SECRET_PATHS.includes(path) ? encrypt(value) : value);
  }
}

function normalizeUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '').toLowerCase();
}

/** Métadonnées publiques d'un type d'intégration (jamais l'adaptateur lui-même). */
function describeIntegrationType(type) {
  try {
    const meta = providerRegistry.getAdapter(type).meta || {};
    return {
      type,
      label: meta.label || FALLBACK_TYPE_LABELS[type] || type,
      defaultBaseUrl: meta.defaultBaseUrl || null,
      authStyle: meta.authStyle || null,
      available: true,
    };
  } catch (err) {
    logger.warn(`[PROVIDER] Adaptateur « ${type} » indisponible : ${safeText(err && err.message)}`);
    return { type, label: FALLBACK_TYPE_LABELS[type] || type, defaultBaseUrl: null, authStyle: null, available: false };
  }
}

/**
 * URL de base : valeur par défaut de l'adaptateur si absente (ex. UnlockRapide API Pro), HTTPS obligatoire.
 * @returns {string|null} message d'erreur
 */
function finalizeBaseUrl(provider, { mustValidate }) {
  const type = provider.integrationType || 'generic_rest';
  const current = String((provider.apiConfig && provider.apiConfig.baseUrl) || '').trim();
  const baseUrl = current || describeIntegrationType(type).defaultBaseUrl || '';
  if (!baseUrl) return 'L’URL de base de l’API est requise.';
  if (!current) provider.set('apiConfig.baseUrl', baseUrl);
  else if (!mustValidate) return null;
  try {
    assertSafeBaseUrl(baseUrl);
    return null;
  } catch (err) {
    return isProviderErrorLike(err) ? err.message : 'URL de base invalide.';
  }
}

/** Valeurs dont le changement doit être détecté (comparées après application). */
function configFingerprint(provider) {
  return {
    baseUrl: normalizeUrl(provider.apiConfig && provider.apiConfig.baseUrl),
    integrationType: provider.integrationType || 'generic_rest',
    webhookSecret: (provider.trackingConfig && provider.trackingConfig.webhookSecret) || '',
    isActive: provider.isActive !== false,
  };
}

function detectChanges(before, provider, apiKeyProvided) {
  const after = configFingerprint(provider);
  const changes = [];
  if (after.baseUrl !== before.baseUrl) changes.push('baseUrl');
  if (apiKeyProvided) changes.push('apiKey');
  if (after.integrationType !== before.integrationType) changes.push('integrationType');
  if (after.webhookSecret !== before.webhookSecret) changes.push('webhookSecret');
  return changes;
}

/** Le test de connexion ne vaut plus : automatisation coupée jusqu'à un nouveau test et une nouvelle activation. */
function invalidateDiscovery(provider) {
  provider.set('automationEnabled', false);
  provider.set('capabilities.discoveredAt', null);
  provider.set('health.status', 'unknown');
}

function changeAuditMessage(changes, resetAutomation, activeChange) {
  const labels = changes.map((c) => CHANGE_LABELS[c]);
  if (activeChange) labels.push(activeChange);
  const reset = resetAutomation ? ' Automatisation désactivée : nouveau test de connexion et nouvelle activation requis.' : '';
  return `Configuration modifiée : ${labels.join(', ')}.${reset}`;
}

function describeValidationError(err) {
  const errors = err && err.errors ? Object.values(err.errors) : [err];
  if (errors.some((e) => e && e.path === 'apiConfig.orderEndpoint' && e.kind === 'required')) {
    return 'L’endpoint de commande est requis pour une API REST personnalisée.';
  }
  const paths = [...new Set(errors.map((e) => e && e.path).filter(Boolean))];
  return paths.length ? `Valeur invalide ou manquante : ${paths.join(', ')}.` : 'Données du fournisseur invalides.';
}

/** Erreurs d'enregistrement : slug en double et validation → 400 (jamais la valeur saisie en retour). */
function sendSaveError(res, err, fallbackMessage) {
  if (err && err.code === 11000) {
    return fail(res, 400, 'DUPLICATE_SLUG', 'Ce slug est déjà utilisé par un autre fournisseur.');
  }
  if (err && (err.name === 'ValidationError' || err.name === 'CastError')) {
    return fail(res, 400, 'INVALID_INPUT', describeValidationError(err));
  }
  return sendError(res, err, fallbackMessage);
}

// ════════════════════════════════════════════════════════════════════════
// FOURNISSEURS — routes
// ════════════════════════════════════════════════════════════════════════

/**
 * Middleware : refuse un :id qui n'est pas un identifiant Mongo (400), sans appeler le moteur.
 * @type {import('express').RequestHandler}
 */
exports.validateIdParam = (req, res, next) => {
  if (isObjectId(req.params.id)) return next();
  return fail(res, 400, 'INVALID_INPUT', 'Identifiant invalide.');
};

/**
 * GET /integration-types — types d'intégration disponibles (aucun secret).
 * @type {import('express').RequestHandler}
 */
exports.getIntegrationTypes = (req, res) => {
  try {
    return res.json({ success: true, data: providerRegistry.INTEGRATION_TYPES.map(describeIntegrationType) });
  } catch (err) {
    return sendError(res, err, 'Erreur lors du chargement des types d’intégration');
  }
};

/**
 * GET /providers
 * @type {import('express').RequestHandler}
 */
exports.getAllProviders = async (req, res) => {
  try {
    const providers = await Provider.find({}).sort({ createdAt: -1 });
    const withCounts = await Promise.all(providers.map(async (p) => {
      const linkedServices = await ProviderService.countDocuments({ providerId: p._id });
      return { ...sanitizeProvider(p), linkedServices };
    }));
    return res.json({ success: true, data: withCounts });
  } catch (err) {
    return sendError(res, err, 'Erreur lors du chargement des fournisseurs');
  }
};

/**
 * GET /providers/:id
 * @type {import('express').RequestHandler}
 */
exports.getProviderById = async (req, res) => {
  try {
    const provider = await Provider.findById(req.params.id);
    if (!provider) return fail(res, 404, 'NOT_FOUND', 'Fournisseur non trouvé');
    return res.json({ success: true, data: sanitizeProvider(provider) });
  } catch (err) {
    return sendError(res, err, 'Erreur lors du chargement du fournisseur');
  }
};

/**
 * POST /providers — création (liste blanche ; automatisation toujours désactivée au départ).
 * @type {import('express').RequestHandler}
 */
exports.createProvider = async (req, res) => {
  try {
    const { paths, error } = pickWritablePaths(req.body);
    const inputError = error || normalizeWritablePaths(paths);
    if (inputError) return fail(res, 400, 'INVALID_INPUT', inputError);
    if (!paths['apiConfig.apiKey']) return fail(res, 400, 'INVALID_INPUT', 'La clé API est requise.');

    const provider = new Provider();
    applyWritablePaths(provider, paths);
    const urlError = finalizeBaseUrl(provider, { mustValidate: true });
    if (urlError) return fail(res, 400, 'INVALID_INPUT', urlError);

    await provider.save();
    await recordAdminEvent(provider._id, actorOf(req), 'provider_created',
      `Fournisseur créé (${provider.integrationType || 'generic_rest'}) : automatisation désactivée tant qu’elle n’est pas activée explicitement.`);
    return res.status(201).json({ success: true, data: sanitizeProvider(provider) });
  } catch (err) {
    return sendSaveError(res, err, 'Erreur lors de la création du fournisseur');
  }
};

/**
 * PUT /providers/:id — mise à jour partielle (liste blanche). Un changement d'URL de base, de clé API
 * ou de type d'intégration désactive l'automatisation et invalide le dernier test.
 * @type {import('express').RequestHandler}
 */
exports.updateProvider = async (req, res) => {
  try {
    const provider = await Provider.findById(req.params.id);
    if (!provider) return fail(res, 404, 'NOT_FOUND', 'Fournisseur non trouvé');
    const { paths, error } = pickWritablePaths(req.body);
    const inputError = error || normalizeWritablePaths(paths);
    if (inputError) return fail(res, 400, 'INVALID_INPUT', inputError);

    const before = configFingerprint(provider);
    const automationWasEnabled = provider.automationEnabled === true;
    applyWritablePaths(provider, paths);
    const urlError = finalizeBaseUrl(provider, {
      mustValidate: normalizeUrl(provider.apiConfig && provider.apiConfig.baseUrl) !== before.baseUrl,
    });
    if (urlError) return fail(res, 400, 'INVALID_INPUT', urlError);

    const changes = detectChanges(before, provider, Boolean(paths['apiConfig.apiKey']));
    const resetAutomation = changes.some((c) => AUTOMATION_RESET_CHANGES.includes(c));
    if (resetAutomation) invalidateDiscovery(provider);
    const after = configFingerprint(provider);
    const activeChange = after.isActive === before.isActive ? null
      : (after.isActive ? 'fournisseur réactivé' : 'fournisseur désactivé');

    await provider.save();
    if (changes.length || activeChange) {
      await recordAdminEvent(provider._id, actorOf(req), resetAutomation ? 'config_reset' : 'config_changed',
        changeAuditMessage(changes, resetAutomation, activeChange),
        { changed: changes, automationWasEnabled, automationDisabled: resetAutomation && automationWasEnabled });
    }
    const response = { success: true, data: sanitizeProvider(provider) };
    if (resetAutomation && automationWasEnabled) {
      response.message = 'Configuration enregistrée. L’automatisation a été désactivée : relancez le test de connexion puis réactivez-la.';
    }
    return res.json(response);
  } catch (err) {
    return sendSaveError(res, err, 'Erreur lors de la mise à jour du fournisseur');
  }
};

/** Commandes payées et pas encore terminées, quel que soit leur état dans le moteur. */
const inFlightOrdersFilter = (providerId) => ({ providerId, status: { $in: LOCAL_ACTIVE_STATUSES } });

/**
 * DELETE /providers/:id — refusé tant que des services y sont associés ou que des commandes sont en cours.
 * @type {import('express').RequestHandler}
 */
exports.deleteProvider = async (req, res) => {
  try {
    const linked = await ProviderService.countDocuments({ providerId: req.params.id });
    if (linked > 0) {
      return fail(res, 400, 'INVALID_STATE',
        `Impossible de supprimer : ${linked} service(s) sont encore associés à ce fournisseur.`);
    }
    const onSale = await ProviderCatalogItem.countDocuments({ providerId: req.params.id, isPublished: true, removedAt: null });
    if (onSale > 0) {
      return fail(res, 409, 'INVALID_STATE',
        `Impossible de supprimer : ${onSale} produit(s) de ce fournisseur sont encore en vente. Retirez-les d’abord de la vente.`);
    }
    const inFlight = await Order.countDocuments(inFlightOrdersFilter(req.params.id));
    if (inFlight > 0) {
      return fail(res, 409, 'INVALID_STATE',
        `Impossible de supprimer : ${inFlight} commande(s) de ce fournisseur sont encore en cours de traitement ou de suivi.`);
    }
    const provider = await Provider.findByIdAndDelete(req.params.id);
    if (!provider) return fail(res, 404, 'NOT_FOUND', 'Fournisseur non trouvé');
    return res.json({ success: true, message: 'Fournisseur supprimé' });
  } catch (err) {
    return sendError(res, err, 'Erreur lors de la suppression du fournisseur');
  }
};

function connectionSuccessMessage(data) {
  const balance = data.balance === null || data.balance === undefined
    ? ''
    : ` Solde : ${data.balance}${data.currency ? ` ${data.currency}` : ''}.`;
  const warnings = data.warnings.length ? ` ${data.warnings.length} avertissement(s) à lire.` : '';
  return `Connexion réussie (lecture seule, aucune commande passée).${balance}${warnings}`;
}

/**
 * POST /providers/:id/test et /providers/:id/discover — test en LECTURE SEULE via le moteur
 * (solde, devise, capacités). Ne place jamais de commande.
 * @type {import('express').RequestHandler}
 */
exports.testProviderConnection = async (req, res) => {
  try {
    const result = (await providerEngine.discoverProvider(req.params.id)) || {};
    const ok = result.ok === true;
    const data = {
      balance: result.balance ?? null,
      currency: result.currency ?? null,
      capabilities: result.capabilities ?? null,
      warnings: Array.isArray(result.warnings) ? result.warnings.map((w) => safeText(w)) : [],
    };
    if (!ok) data.errorKind = (result.error && result.error.kind) || null;
    const message = ok
      ? connectionSuccessMessage(data)
      : `Échec du test de connexion. ${providerErrorMessage(result.error, 'Le fournisseur n’a pas validé la connexion.')}`;
    return res.json({ success: ok, data, message });
  } catch (err) {
    return sendError(res, err, 'Erreur lors du test de connexion');
  }
};

/**
 * POST /providers/:id/catalog/sync — synchronisation du catalogue (lecture seule) via le moteur.
 * @type {import('express').RequestHandler}
 */
exports.syncProviderCatalog = async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) return fail(res, 400, 'INVALID_INPUT', 'ID fournisseur invalide');
    const confirmMassChange = req.body && req.body.confirmMassChange === true;
    const result = await runLockedSync(req.params.id, { confirmMassChange });
    if (confirmMassChange) await logAdmin(req, 'CATALOG_MASS_PRICE_CHANGE_CONFIRMED', { providerId: req.params.id, ...result });
    if (result && result.aborted) {
      return fail(res, 409, 'MASS_PRICE_CHANGE',
        `Synchronisation annulée par sécurité : ${result.reason} Les ventes de ce fournisseur sont suspendues. Vérifiez les prix chez le fournisseur, puis confirmez le changement.`,
        { data: { changedCount: result.changedCount, publishedCount: result.publishedCount } });
    }
    const r = result || {};
    const message = `Catalogue synchronisé : ${r.total ?? 0} produit(s) — ${r.added ?? 0} ajouté(s), `
      + `${r.updated ?? 0} mis à jour, ${r.removed ?? 0} retiré(s).`;
    return res.json({ success: true, data: result ?? null, message });
  } catch (err) {
    if (err.name === 'SyncBusy' || err.name === 'SettingsRefused') return fail(res, err.httpStatus || 409, err.code, err.message);
    return sendError(res, err, 'Erreur lors de la synchronisation du catalogue');
  }
};

/** Filtre du catalogue : recherche (échappée), disponibilité, produits retirés, pagination. */
function parseCatalogQuery(query = {}) {
  const filter = {};
  const available = parseBooleanParam(query.available);
  const includeRemoved = parseBooleanParam(query.includeRemoved);
  if (available === INVALID) return { error: 'Le filtre « available » doit valoir true ou false.' };
  if (includeRemoved === INVALID) return { error: 'Le filtre « includeRemoved » doit valoir true ou false.' };
  if (available !== undefined) filter.available = available;
  if (!includeRemoved) filter.removedAt = null;
  if (query.q !== undefined && query.q !== '') {
    if (typeof query.q !== 'string') return { error: 'Recherche invalide.' };
    const text = query.q.trim().slice(0, MAX_SEARCH_LENGTH);
    if (text) {
      const pattern = new RegExp(escapeRegExp(text), 'i');
      filter.$or = [{ name: pattern }, { category: pattern }, { externalId: text }, { externalUuid: text }];
    }
  }
  return { filter, ...parsePagination(query, { defaultLimit: 100, maxLimit: 2000 }) };
}

/**
 * GET /providers/:id/catalog — produits synchronisés, triés par nom (q, available, includeRemoved, page, limit ≤ 1000).
 * @type {import('express').RequestHandler}
 */
exports.getProviderCatalog = async (req, res) => {
  try {
    const parsed = parseCatalogQuery(req.query);
    if (parsed.error) return fail(res, 400, 'INVALID_INPUT', parsed.error);
    const provider = await Provider.findById(req.params.id).select('name catalogSync').lean();
    if (!provider) return fail(res, 404, 'NOT_FOUND', 'Fournisseur non trouvé');

    const filter = { providerId: req.params.id, ...parsed.filter };
    const [items, total] = await Promise.all([
      ProviderCatalogItem.find(filter).sort({ name: 1, _id: 1 }).skip(parsed.skip).limit(parsed.limit).lean(),
      ProviderCatalogItem.countDocuments(filter),
    ]);
    return res.json({
      success: true,
      data: items,
      pagination: paginationOf(total, parsed.page, parsed.limit),
      sync: provider.catalogSync || null,
    });
  } catch (err) {
    return sendError(res, err, 'Erreur lors du chargement du catalogue');
  }
};

// ════════════════════════════════════════════════════════════════════════
// CATALOGUE — mise à jour prix de vente / publication
// ════════════════════════════════════════════════════════════════════════

/** { years, months, days, hours } en nombres entiers, ou null si la saisie est invalide. */
function readDuration(value) {
  const source = value === null ? {} : value;
  if (!isPlainObject(source)) return null;
  const duration = Object.fromEntries(['years', 'months', 'days', 'hours'].map((unit) => [unit, Number(source[unit] || 0)]));
  return Object.values(duration).every((n) => Number.isInteger(n) && n >= 0 && n <= 1000) ? duration : null;
}

exports.updateCatalogItem = async (req, res) => {
  try {
    if (!isObjectId(req.params.id))     return fail(res, 400, 'INVALID_INPUT', 'ID fournisseur invalide');
    if (!isObjectId(req.params.itemId)) return fail(res, 400, 'INVALID_INPUT', 'ID produit invalide');

    const item = await ProviderCatalogItem.findOne({ _id: req.params.itemId, providerId: req.params.id });
    if (!item) return fail(res, 404, 'NOT_FOUND', 'Produit introuvable dans ce catalogue');

    const { sellingPrice, benefitMode, benefitValue, isPublished, publishedCategory, publishedGroup, imageUrl, minQuantity, maxQuantity, guides, licenseDuration } = req.body;
    const updates = {};

    // Le prix de vente est calculé par le serveur (coût fournisseur + majoration + bénéfice) : il ne se saisit plus.
    if (sellingPrice !== undefined) {
      return fail(res, 400, 'SELLING_PRICE_COMPUTED', 'Le prix de vente est calculé par le serveur : envoyez le bénéfice (benefitMode, benefitValue).');
    }
    if (isPublished !== undefined && typeof isPublished !== 'boolean') return fail(res, 400, 'INVALID_INPUT', 'isPublished doit être un booléen');

    // Toute opération de prix exige les paramètres financiers (ADR-002) ; les autres modifications non.
    const willBePublished = isPublished !== undefined ? isPublished : item.isPublished;
    const touchesPrice = benefitMode !== undefined || benefitValue !== undefined
      || (willBePublished && (!item.isPublished || (item.pricing && item.pricing.blockedReason)));
    const settings = touchesPrice ? await currentSettings() : null;
    if (touchesPrice && !settings) {
      const refusal = notConfigured();
      return fail(res, refusal.httpStatus, refusal.code, refusal.message);
    }

    let benefit = null;
    if (benefitMode !== undefined || benefitValue !== undefined) {
      try {
        benefit = readBenefit(benefitMode, benefitValue, settings.values);
      } catch (err) {
        return fail(res, 400, err.code || 'INVALID_INPUT', err.message);
      }
    }

    if (isPublished === true && item.removedAt) return fail(res, 400, 'INVALID_INPUT', 'Ce produit a été retiré du catalogue fournisseur et ne peut pas être publié');
    if (isPublished === true && !item.available) return fail(res, 400, 'INVALID_INPUT', 'Ce produit est actuellement indisponible chez le fournisseur');

    // Recalcul obligatoire : nouveau bénéfice, publication, ou republication d'un produit bloqué par sécurité.
    const config = benefit || (item.pricing && item.pricing.benefitMode ? { benefitMode: item.pricing.benefitMode, benefitValue: item.pricing.benefitValue } : null);
    const mustPrice = benefit || (willBePublished && (!item.isPublished || (item.pricing && item.pricing.blockedReason)));
    let plan = null;
    let usedState = null;
    if (mustPrice) {
      if (!config) return fail(res, 400, 'BENEFIT_REQUIRED', 'Définissez un bénéfice avant de publier ce produit');
      const provider = await Provider.findById(item.providerId).select('capabilities.currency').lean();
      const rates = await currentRates(); // lu APRÈS le produit (voir services/finance/repricing.js)
      usedState = stateOf({ settings, rates });
      try {
        plan = planReprice(item.toObject(), {
          rates, settings, origin: 'admin', by: req.user._id, benefit: config,
          fallbackCurrency: (provider && provider.capabilities && provider.capabilities.currency) || null,
        });
      } catch (err) {
        if (err.name === 'PricingError') return fail(res, 400, err.code, err.message);
        throw err;
      }
      if (!coversCost(plan.set.sellingPrice, plan.pricing.markedCostGnf)) return fail(res, 400, 'BELOW_COST', FLOOR_MESSAGE); // défense en profondeur
      Object.assign(updates, plan.set);
    }

    if (isPublished !== undefined) {
      updates.isPublished = isPublished;
      if (isPublished && !item.isPublished) updates.publishedAt = new Date();
      if (!isPublished) updates.publishedAt = null;
    }

    if (publishedCategory !== undefined) {
      const validCats = ['IMEI', 'Server', 'Rental', 'Credit'];
      if (publishedCategory !== null && !validCats.includes(publishedCategory)) return fail(res, 400, 'INVALID_INPUT', 'Catégorie invalide');
      updates.publishedCategory = publishedCategory || null;
    }
    if (publishedGroup !== undefined) {
      updates.publishedGroup = publishedGroup ? String(publishedGroup).trim().slice(0, 100) : null;
    }
    if (imageUrl !== undefined) {
      updates.imageUrl = sanitizeImageUrl(imageUrl);
      if (imageUrl && !updates.imageUrl) return fail(res, 400, 'INVALID_INPUT', 'Adresse d’image invalide : elle doit commencer par http:// ou https://');
    }
    if (minQuantity !== undefined) {
      const v = minQuantity === null || minQuantity === '' ? null : Number(minQuantity);
      if (v !== null && (!Number.isFinite(v) || v < 0)) return fail(res, 400, 'INVALID_INPUT', 'Quantité minimale invalide');
      updates.minQuantity = v;
    }
    if (maxQuantity !== undefined) {
      const v = maxQuantity === null || maxQuantity === '' ? null : Number(maxQuantity);
      if (v !== null && (!Number.isFinite(v) || v < 0)) return fail(res, 400, 'INVALID_INPUT', 'Quantité maximale invalide');
      updates.maxQuantity = v;
    }
    if (guides !== undefined) {
      if (!Array.isArray(guides)) return fail(res, 400, 'INVALID_INPUT', 'guides doit être un tableau');
      updates.guides = guides.filter(isPlainObject)
        .map(g => ({ title: String(g.title || '').trim().slice(0, 200), content: String(g.content || '').trim().slice(0, 5000) }))
        .filter(g => g.title || g.content);
    }

    if (licenseDuration !== undefined) {
      updates.licenseDuration = readDuration(licenseDuration);
      if (!updates.licenseDuration) return fail(res, 400, 'INVALID_INPUT', 'Durée invalide : nombres entiers positifs attendus');
    }
    if (updates.minQuantity && updates.maxQuantity && updates.maxQuantity < updates.minQuantity) {
      return fail(res, 400, 'INVALID_INPUT', 'La quantité maximale doit être supérieure ou égale à la quantité minimale');
    }

    if (Object.keys(updates).length === 0) return fail(res, 400, 'INVALID_INPUT', 'Aucun champ à mettre à jour');

    // Écriture conditionnelle : si le produit a changé entre-temps (synchronisation, recalcul), le calcul est périmé.
    const updated = await ProviderCatalogItem.findOneAndUpdate(
      unchangedSince(item, plan ? ['price', 'currency', 'updatedAt'] : ['price', 'currency']),
      { $set: updates },
      { returnDocument: 'after' },
    ).lean();
    if (!updated) return fail(res, 409, 'PRICE_CHANGED', 'Le produit vient d\'être modifié (prix du fournisseur ou recalcul). Rouvrez-le pour voir le nouveau calcul.');
    if (plan) {
      await recordChanges([changeOf(item.toObject(), plan, { origin: 'admin', by: req.user._id })], 'admin');
      // Taux ou paramètres changés pendant le calcul : le produit est recalculé aussitôt sur l'état en vigueur
      // (un produit jusque-là non tarifé échappe au recalcul général déclenché par ce changement).
      if (usedState !== stateOf(await financialContext())) {
        const { item: fresh } = await repriceOne(updated._id, { origin: 'reprice', by: req.user._id });
        return res.json({ success: true, data: fresh || updated });
      }
    }
    return res.json({ success: true, data: updated });
  } catch (err) {
    return sendError(res, err, 'Erreur lors de la mise à jour du produit catalogue');
  }
};

// ════════════════════════════════════════════════════════════════════════
// CATALOGUE PUBLIC — produits publiés visibles côté client
// ════════════════════════════════════════════════════════════════════════

exports.getPublishedCatalog = async (req, res) => {
  const { category, search, lang } = req.query;
  const data = await publishedProducts({ lang, category, search });
  return res.json({ success: true, data, count: data.length });
};

// ════════════════════════════════════════════════════════════════════════
// GROUPES DU CATALOGUE
// ════════════════════════════════════════════════════════════════════════

exports.getCatalogGroups = async (req, res) => {
  try {
    const provider = await Provider.findById(req.params.id).select('catalogGroups').lean();
    if (!provider) return fail(res, 404, 'NOT_FOUND', 'Fournisseur introuvable');
    return res.json({ success: true, data: provider.catalogGroups || [] });
  } catch (err) {
    return sendError(res, err, 'Erreur chargement des groupes');
  }
};

const SAFE_URL_RE = /^https?:\/\//i;
const sanitizeImageUrl = (raw) => {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const u = raw.trim().slice(0, 2000);
  return SAFE_URL_RE.test(u) ? u : null;
};

exports.createCatalogGroup = async (req, res) => {
  try {
    const { name, imageUrl } = req.body;
    if (!name || typeof name !== 'string' || !name.trim()) return fail(res, 400, 'INVALID_INPUT', 'Nom de groupe requis');
    const trimmed = name.trim().slice(0, 100);
    const url     = sanitizeImageUrl(imageUrl);
    const provider = await Provider.findById(req.params.id);
    if (!provider) return fail(res, 404, 'NOT_FOUND', 'Fournisseur introuvable');
    const exists = (provider.catalogGroups || []).some(g => g.name.toLowerCase() === trimmed.toLowerCase());
    if (exists) return fail(res, 409, 'CONFLICT', 'Un groupe avec ce nom existe déjà');
    provider.catalogGroups = [...(provider.catalogGroups || []), { name: trimmed, imageUrl: url }];
    await provider.save();
    // Propager l'image aux items de ce groupe qui n'ont pas encore d'imageUrl propre
    if (url) {
      await ProviderCatalogItem.updateMany(
        { providerId: provider._id, publishedGroup: trimmed, $or: [{ imageUrl: null }, { imageUrl: '' }] },
        { $set: { imageUrl: url } },
      );
    }
    return res.status(201).json({ success: true, data: provider.catalogGroups });
  } catch (err) {
    return sendError(res, err, 'Erreur création du groupe');
  }
};

exports.updateCatalogGroup = async (req, res) => {
  try {
    const groupName = (req.params.groupName || '').trim();
    const { imageUrl } = req.body;
    if (!groupName) return fail(res, 400, 'INVALID_INPUT', 'Nom de groupe requis');
    const url = sanitizeImageUrl(imageUrl);
    const provider = await Provider.findById(req.params.id);
    if (!provider) return fail(res, 404, 'NOT_FOUND', 'Fournisseur introuvable');
    const group = (provider.catalogGroups || []).find(g => g.name === groupName);
    if (!group) return fail(res, 404, 'NOT_FOUND', 'Groupe introuvable');
    group.imageUrl = url;
    await provider.save();
    // Propager l'image aux items de ce groupe sans imageUrl propre
    if (url) {
      await ProviderCatalogItem.updateMany(
        { providerId: provider._id, publishedGroup: groupName, $or: [{ imageUrl: null }, { imageUrl: '' }] },
        { $set: { imageUrl: url } },
      );
    }
    return res.json({ success: true, data: provider.catalogGroups });
  } catch (err) {
    return sendError(res, err, 'Erreur mise à jour du groupe');
  }
};

exports.bulkAssignGroup = async (req, res) => {
  try {
    const { itemIds, publishedGroup } = req.body;
    if (!Array.isArray(itemIds) || itemIds.length === 0 || !itemIds.every(isObjectId)) return fail(res, 400, 'INVALID_INPUT', 'itemIds requis');
    const group = publishedGroup ? String(publishedGroup).trim().slice(0, 100) : null;
    const result = await ProviderCatalogItem.updateMany(
      { _id: { $in: itemIds }, providerId: req.params.id },
      { $set: { publishedGroup: group } },
    );
    // Propager l'image du groupe aux items nouvellement assignés qui n'ont pas d'imageUrl propre
    if (group) {
      const provider = await Provider.findById(req.params.id).select('catalogGroups').lean();
      const grp = (provider?.catalogGroups || []).find(g => g.name === group);
      if (grp?.imageUrl) {
        await ProviderCatalogItem.updateMany(
          { _id: { $in: itemIds }, providerId: req.params.id, $or: [{ imageUrl: null }, { imageUrl: '' }] },
          { $set: { imageUrl: grp.imageUrl } },
        );
      }
    }
    return res.json({ success: true, data: { modified: result.modifiedCount ?? result.nModified ?? 0 } });
  } catch (err) {
    return sendError(res, err, 'Erreur assignation des groupes');
  }
};

// ════════════════════════════════════════════════════════════════════════
// AUTOMATISATION — étape séparée et explicite
// ════════════════════════════════════════════════════════════════════════

function missingConfirmations(confirmations) {
  const given = isPlainObject(confirmations) ? confirmations : {};
  return Object.entries(AUTOMATION_CONFIRMATIONS)
    .filter(([key]) => given[key] !== true)
    .map(([, label]) => label);
}

// Ces types d'intégration implémentent le polling nativement dans leur adaptateur ;
// ils n'ont pas besoin d'un endpoint de statut configurable ni du flag orderStatus.available.
const NATIVE_POLLING_TYPES = new Set(['dhru_fusion_pro', 'unlockrapide_pro']);

/** Un moyen de suivre les commandes placées doit exister, sinon elles resteraient sans suite. */
function trackingGaps(provider) {
  const type = provider.integrationType || 'generic_rest';
  const mode = (provider.trackingConfig && provider.trackingConfig.mode) || 'polling';
  const polling = mode === 'polling' || mode === 'both';
  const callback = mode === 'webhook' || mode === 'both';
  if (NATIVE_POLLING_TYPES.has(type) && provider.apiConfig && provider.apiConfig.dhruFeedbackMode === 'callback' && !httpsCallbackBase()) {
    return ['Une adresse de retour HTTPS pour le mode callback : renseignez PROVIDER_CALLBACK_BASE_URL (adresse publique https du serveur), sinon aucune commande ne partira vers ce fournisseur.'];
  }
  if (type !== 'generic_rest') {
    // Les adaptateurs natifs gèrent le polling via leur propre implémentation.
    if (NATIVE_POLLING_TYPES.has(type)) return [];
    const orderStatus = provider.capabilities && provider.capabilities.orderStatus;
    if (polling && !(orderStatus && orderStatus.available === true)) {
      return ['La capacité « order_status » annoncée par le fournisseur, indispensable au suivi par polling : relancez le test de connexion ou choisissez le suivi par callback.'];
    }
    return [];
  }
  const canPoll = polling && Boolean(String((provider.apiConfig && provider.apiConfig.statusEndpoint) || '').trim());
  const canCallback = callback && Boolean(provider.trackingConfig && provider.trackingConfig.webhookSecret);
  return canPoll || canCallback
    ? []
    : ['Un moyen de suivi utilisable : endpoint de statut (polling) ou secret webhook (callback signé).'];
}

function configurationGaps(provider, activeLinks) {
  const gaps = [];
  const health = (provider.health && provider.health.status) || 'unknown';
  if (!provider.hasFreshCapabilities()) {
    gaps.push('Un test de connexion réussi pour la configuration actuelle : lancez « Tester la connexion ».');
  } else if (health !== 'ok') {
    gaps.push(`Un dernier test de connexion concluant (état actuel : ${HEALTH_LABELS[health] || health}) : relancez « Tester la connexion ».`);
  }
  if (activeLinks < 1) gaps.push('Au moins une association active entre un service du site et un produit de ce fournisseur.');
  return gaps.concat(trackingGaps(provider));
}

function automationWarnings(provider, now = new Date()) {
  const warnings = [];
  if (provider.isActive === false) {
    warnings.push('Le fournisseur est désactivé : aucune commande ne lui sera confiée tant qu’il n’est pas réactivé.');
  }
  const pausedUntil = provider.health && provider.health.pausedUntil;
  if (pausedUntil && pausedUntil > now) {
    warnings.push(`Le fournisseur est en pause jusqu’au ${new Date(pausedUntil).toISOString()} : les placements attendront cette échéance.`);
  }
  const orderStatus = provider.capabilities && provider.capabilities.orderStatus;
  const mode = provider.trackingConfig && provider.trackingConfig.mode;
  if ((provider.integrationType || 'generic_rest') !== 'generic_rest' && mode === 'webhook'
    && !(orderStatus && orderStatus.available === true)) {
    warnings.push('Suivi par callback sans capacité « order_status » : un callback ne pourra pas être revalidé par une lecture authentifiée et la commande devra être vérifiée à la main.');
  }
  return warnings;
}

/**
 * Filtre d'activation : la configuration testée ne doit pas avoir changé entre la vérification des
 * prérequis et l'écriture (sinon l'automatisation porterait sur une URL ou une clé jamais testée).
 */
function activationGuard(provider) {
  return {
    _id: provider._id,
    'apiConfig.baseUrl': provider.apiConfig.baseUrl,
    'apiConfig.apiKey': provider.apiConfig.apiKey,
    'capabilities.discoveredAt': provider.capabilities.discoveredAt,
    'health.status': 'ok',
  };
}

async function enableAutomation(req, res, confirmations) {
  const provider = await Provider.findById(req.params.id);
  if (!provider) return fail(res, 404, 'NOT_FOUND', 'Fournisseur non trouvé');
  // Compte les deux types de liaisons : ancien ProviderService ET nouveaux produits catalogue publiés
  const [legacyLinks, catalogLinks] = await Promise.all([
    ProviderService.countDocuments({ providerId: provider._id, isActive: true }),
    ProviderCatalogItem.countDocuments({ providerId: provider._id, isPublished: true, removedAt: null }),
  ]);
  const activeLinks = legacyLinks + catalogLinks;
  const missing = missingConfirmations(confirmations).concat(configurationGaps(provider, activeLinks));
  const warnings = automationWarnings(provider);
  if (missing.length) {
    return fail(res, 412, 'PRECONDITION', `Activation impossible : ${missing.length} prérequis manquant(s).`, { missing, warnings });
  }
  const updated = await Provider.findOneAndUpdate(activationGuard(provider), {
    $set: { automationEnabled: true, automationEnabledAt: new Date(), automationEnabledBy: actorOf(req) },
  }, { returnDocument: 'after' });
  if (!updated) {
    return fail(res, 409, 'INVALID_STATE',
      'La configuration du fournisseur a changé pendant l’activation : relancez le test de connexion puis réessayez.');
  }
  await releaseHeldOrders(updated._id);
  await recordAdminEvent(updated._id, actorOf(req), 'automation_enabled',
    'Automatisation activée par un administrateur (prérequis et confirmations vérifiés).',
    { confirmations: Object.fromEntries(Object.keys(AUTOMATION_CONFIRMATIONS).map((k) => [k, true])), activeLinks });
  return res.json({
    success: true,
    data: sanitizeProvider(updated),
    message: 'Automatisation activée : les nouvelles commandes des services associés seront placées automatiquement chez ce fournisseur.',
    warnings,
  });
}

async function disableAutomation(req, res) {
  const updated = await Provider.findOneAndUpdate(
    { _id: req.params.id, automationEnabled: true },
    { $set: { automationEnabled: false } },
    { returnDocument: 'after' },
  );
  const provider = updated || await Provider.findById(req.params.id);
  if (!provider) return fail(res, 404, 'NOT_FOUND', 'Fournisseur non trouvé');
  if (updated) {
    await releaseHeldOrders(provider._id); // relues tout de suite : elles passent en traitement manuel, avec une alerte
    await recordAdminEvent(provider._id, actorOf(req), 'automation_disabled', 'Automatisation désactivée par un administrateur.');
  }
  return res.json({
    success: true,
    data: sanitizeProvider(provider),
    message: 'Automatisation désactivée : les nouvelles commandes de ce fournisseur resteront en traitement manuel.',
  });
}

/**
 * POST /providers/:id/automation { enabled, confirmations } — la désactivation est toujours permise ;
 * l'activation exige les 4 confirmations, un test réussi, une association active et un moyen de suivi
 * (412 avec la liste des prérequis manquants sinon).
 * @type {import('express').RequestHandler}
 */
exports.setProviderAutomation = async (req, res) => {
  try {
    const { enabled, confirmations } = isPlainObject(req.body) ? req.body : {};
    if (typeof enabled !== 'boolean') {
      return fail(res, 400, 'INVALID_INPUT', 'Le champ « enabled » (true ou false) est requis.');
    }
    if (enabled) return await enableAutomation(req, res, confirmations);
    return await disableAutomation(req, res);
  } catch (err) {
    return sendError(res, err, 'Erreur lors du changement d’état de l’automatisation');
  }
};

// ════════════════════════════════════════════════════════════════════════
// ASSOCIATIONS SERVICE ↔ FOURNISSEUR (inchangées)
// ════════════════════════════════════════════════════════════════════════

const LINK_PEOPLE = [{ path: 'serviceId', select: 'name category' }, { path: 'providerId', select: 'name isActive' }];
const LINK_FIELDS = Object.freeze(['providerServiceCode', 'isPrimary', 'isBackup', 'priority', 'isActive']);
const pickLink = (body) => Object.fromEntries(LINK_FIELDS.filter((key) => body[key] !== undefined).map((key) => [key, body[key]]));

exports.getAllProviderServices = async (req, res) => {
  const links = await ProviderService.find({}).populate(LINK_PEOPLE).sort({ createdAt: -1 });
  return res.json({ success: true, data: links });
};

exports.createProviderService = async (req, res) => {
  try {
    const { serviceId, providerId } = req.body;
    if (!isObjectId(serviceId) || !isObjectId(providerId)) return fail(res, 400, 'INVALID_INPUT', 'Choisissez un service et un fournisseur.');
    const [service, provider] = await Promise.all([Service.exists({ _id: serviceId }), Provider.exists({ _id: providerId })]);
    if (!service || !provider) return fail(res, 404, 'NOT_FOUND', 'Service ou fournisseur introuvable.');
    const link = await ProviderService.create({ ...pickLink(req.body), serviceId, providerId });
    return res.status(201).json({ success: true, data: await link.populate(LINK_PEOPLE) });
  } catch (err) {
    if (err.code === 11000) return fail(res, 400, 'DUPLICATE', 'Ce service est déjà associé à ce fournisseur.');
    return sendError(res, err, 'Erreur lors de la création de l’association');
  }
};

// Le service et le fournisseur d'une association ne changent plus après sa création.
exports.updateProviderService = async (req, res) => {
  try {
    const link = await ProviderService.findByIdAndUpdate(req.params.id, { $set: pickLink(req.body) }, { returnDocument: 'after', runValidators: true }).populate(LINK_PEOPLE);
    if (!link) return fail(res, 404, 'NOT_FOUND', 'Association non trouvée');
    return res.json({ success: true, data: link });
  } catch (err) {
    return sendError(res, err, 'Erreur lors de la mise à jour de l’association');
  }
};

exports.deleteProviderService = async (req, res) => {
  const link = await ProviderService.findByIdAndDelete(req.params.id);
  if (!link) return fail(res, 404, 'NOT_FOUND', 'Association non trouvée');
  return res.json({ success: true, message: 'Association supprimée' });
};

// ════════════════════════════════════════════════════════════════════════
// COMMANDES FOURNISSEUR — tableau de bord et actions (via le moteur)
// ════════════════════════════════════════════════════════════════════════

/** providerState=queued,unknown… ; « none » = commande de l'ancien flux (providerState null). */
function parseStateFilter(value) {
  if (value === undefined || value === '') return {};
  if (typeof value !== 'string') return { error: 'Filtre d’état moteur invalide.' };
  const states = [...new Set(value.split(',').map((s) => s.trim()).filter(Boolean))];
  if (!states.length) return {};
  const unknown = states.filter((s) => s !== 'none' && !ENGINE_STATES.includes(s));
  if (unknown.length) return { error: `État moteur inconnu. Valeurs acceptées : ${ENGINE_STATES.join(', ')}, none.` };
  const mapped = states.map((s) => (s === 'none' ? null : s));
  return { value: mapped.length === 1 ? mapped[0] : { $in: mapped } };
}

function parseOrderQuery(query = {}) {
  const filter = { $or: [{ providerId: { $ne: null } }, { providerState: { $ne: null } }] };
  if (query.providerId !== undefined && query.providerId !== '') {
    if (!isObjectId(query.providerId)) return { error: 'Identifiant de fournisseur invalide.' };
    filter.providerId = query.providerId;
  }
  if (query.status !== undefined && query.status !== '') {
    if (typeof query.status !== 'string' || query.status.length > 40) return { error: 'Filtre de statut invalide.' };
    filter.status = query.status;
  }
  const state = parseStateFilter(query.providerState);
  if (state.error) return { error: state.error };
  if (state.value !== undefined) filter.providerState = state.value;
  return { filter, ...parsePagination(query, { defaultLimit: 20, maxLimit: 100 }) };
}

function plainData(value) {
  if (value instanceof Map) return Object.fromEntries(value);
  return isPlainObject(value) ? value : {};
}

/** Champs saisis par le client, masqués (IMEI, email…) : jamais la donnée complète dans la liste. */
function maskSubmittedData(data) {
  const masked = redact(plainData(data));
  if (!isPlainObject(masked)) return {};
  return Object.fromEntries(Object.entries(masked)
    .map(([key, value]) => [key, typeof value === 'string' ? safeText(value, 500) : value]));
}

function toOrderListItem(order) {
  const { userSubmittedData, providerResponse, ...rest } = order;
  return {
    ...rest,
    providerError: rest.providerError ? safeText(rest.providerError, 500) : null,
    providerLastError: rest.providerLastError ? safeText(rest.providerLastError, 500) : null,
    userSubmittedDataMasked: maskSubmittedData(userSubmittedData),
  };
}

/**
 * GET /provider-orders — commandes confiées à un fournisseur (filtres providerId, status, providerState),
 * sans la réponse brute du fournisseur ni les champs client en clair.
 * @type {import('express').RequestHandler}
 */
exports.getProviderOrders = async (req, res) => {
  try {
    const parsed = parseOrderQuery(req.query);
    if (parsed.error) return fail(res, 400, 'INVALID_INPUT', parsed.error);
    const [orders, total] = await Promise.all([
      Order.find(parsed.filter)
        .select('-providerResponse')
        .populate('userId', 'name email')
        .populate('providerId', 'name slug integrationType automationEnabled retryConfig')
        .sort({ createdAt: -1, _id: -1 })
        .skip(parsed.skip)
        .limit(parsed.limit)
        .lean(),
      Order.countDocuments(parsed.filter),
    ]);
    return res.json({
      success: true,
      data: orders.map(toOrderListItem),
      pagination: paginationOf(total, parsed.page, parsed.limit),
    });
  } catch (err) {
    return sendError(res, err, 'Erreur lors du chargement des commandes');
  }
};

/**
 * GET /provider-orders/:id/timeline — chronologie masquée (moteur).
 * @type {import('express').RequestHandler}
 */
exports.getProviderOrderTimeline = async (req, res) => {
  try {
    const events = await providerEngine.getOrderTimeline(req.params.id);
    return res.json({ success: true, data: Array.isArray(events) ? events : [] });
  } catch (err) {
    return sendError(res, err, 'Erreur lors du chargement de la chronologie');
  }
};

/** Fabrique un handler : appelle le moteur, répond { success, data, message } ou traduit l'erreur. */
function engineAction(run, describe, failureMessage) {
  return async (req, res) => {
    try {
      const result = await run(req);
      return res.json({ success: true, data: result ?? null, message: describe(result || {}) });
    } catch (err) {
      return sendError(res, err, failureMessage);
    }
  };
}

function resolveInput(req) {
  const body = isPlainObject(req.body) ? req.body : {};
  const decision = typeof body.decision === 'string' ? body.decision.trim() : '';
  if (!decision) throw invalidInput('La décision est requise : attach_uuid, confirm_not_placed ou take_over.');
  const uuid = body.providerOrderUuid;
  if (uuid !== undefined && uuid !== null && typeof uuid !== 'string') {
    throw invalidInput('L’identifiant de commande fournisseur doit être un texte.');
  }
  return {
    decision,
    providerOrderUuid: typeof uuid === 'string' && uuid.trim() ? uuid.trim() : undefined,
    note: optionalText(body.note, 'La note'),
    adminId: req.user._id,
  };
}

function requeueInput(req) {
  const body = isPlainObject(req.body) ? req.body : {};
  const note = optionalText(body.note, 'La note');
  return note ? { adminId: req.user._id, note } : { adminId: req.user._id };
}

function refundInput(req) {
  const body = isPlainObject(req.body) ? req.body : {};
  const reason = optionalText(body.reason, 'Le motif', 500);
  return { reason: reason || DEFAULT_REFUND_REASON, adminId: req.user._id };
}

/**
 * POST /provider-orders/:id/check — lecture authentifiée immédiate du statut (moteur).
 * @type {import('express').RequestHandler}
 */
exports.checkProviderOrder = engineAction(
  (req) => providerEngine.checkOrderNow(req.params.id),
  (r) => `Statut vérifié auprès du fournisseur${r.engineState ? ` (état : ${r.engineState})` : ''} : ${r.changed ? 'commande mise à jour' : 'aucun changement'}.`,
  'Erreur lors de la vérification de la commande',
);

/**
 * POST /provider-orders/:id/reconcile — réconciliation d'une issue inconnue ; ne rachète jamais.
 * @type {import('express').RequestHandler}
 */
exports.reconcileProviderOrder = engineAction(
  (req) => providerEngine.reconcileUnknownOrder(req.params.id),
  (r) => (typeof r.message === 'string' && r.message.trim() ? safeText(r.message) : 'Réconciliation effectuée.'),
  'Erreur lors de la réconciliation de la commande',
);

/**
 * POST /provider-orders/:id/resolve { decision, providerOrderUuid, note } — décision admin auditée.
 * @type {import('express').RequestHandler}
 */
exports.resolveProviderOrder = engineAction(
  (req) => providerEngine.resolveOrderManually(req.params.id, resolveInput(req)),
  (r) => `Décision enregistrée.${r.engineState ? ` Nouvel état : ${r.engineState}.` : ''}`,
  'Erreur lors de l’enregistrement de la décision',
);

/**
 * POST /provider-orders/:id/retry — remise en file GARDÉE : seulement si l'on sait que la commande
 * n'a pas été placée (refusé pour unknown, submitted, processing… : jamais de second placement payant).
 * @type {import('express').RequestHandler}
 */
exports.retryProviderOrder = engineAction(
  (req) => providerEngine.requeueOrder(req.params.id, requeueInput(req)),
  () => 'Commande remise en file : le moteur la placera au prochain cycle.',
  'Erreur lors de la remise en file de la commande',
);

/**
 * POST /provider-orders/:id/refund { reason } — remboursement UNIQUE et atomique (moteur) ;
 * un second appel ne crédite rien.
 * @type {import('express').RequestHandler}
 */
exports.refundProviderOrder = engineAction(
  (req) => providerEngine.refundOrderOnce(req.params.id, refundInput(req)),
  (r) => {
    if (r.alreadyRefunded) return 'Cette commande était déjà remboursée : aucun nouveau crédit.';
    return r.refunded ? 'Commande remboursée (crédit unique).' : 'Aucun remboursement effectué.';
  },
  'Erreur lors du remboursement',
);

// Exposés pour les tests et la réutilisation (aucun effet de bord).
exports.sanitizeProvider = sanitizeProvider;
exports.WRITABLE_FIELDS = Object.freeze({ topLevel: WRITABLE_TOP_LEVEL, nested: WRITABLE_NESTED, lists: WRITABLE_LISTS });
