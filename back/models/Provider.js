// back/models/Provider.js
const mongoose = require('mongoose');

const INTEGRATION_TYPES = ['generic_rest', 'dhru_fusion_pro', 'unlockrapide_pro'];

const FieldMappingSchema = new mongoose.Schema({
  siteField:     { type: String, required: true, trim: true },
  providerField: { type: String, required: true, trim: true },
  required:      { type: Boolean, default: false },
  defaultValue:  { type: String, default: '' },
}, { _id: false });

// Mapping libre réservé à l'intégration REST générique. Les adaptateurs natifs (Dhru, UnlockRapide)
// fixent eux-mêmes les statuts critiques : un mapping libre ne doit jamais pouvoir déclencher
// « Remboursé » ou « Annulé » sans passer par la transition de remboursement (FAILLES F23).
const StatusMappingSchema = new mongoose.Schema({
  providerStatus: { type: String, required: true, trim: true },
  siteStatus: {
    type: String,
    enum: ['En attente', 'En cours', 'Terminé', 'Annulé', 'Échoué', 'Rejeté', 'Remboursé'],
    required: true,
  },
}, { _id: false });

const ProviderSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
  description: { type: String, default: '' },
  logoUrl: { type: String, default: '' },
  isActive: { type: Boolean, default: true },

  // Adaptateur utilisé (services/providers). 'generic_rest' = comportement historique configurable.
  integrationType: { type: String, enum: INTEGRATION_TYPES, default: 'generic_rest', index: true },

  // Activation de l'automatisation : étape séparée et explicite (CONCEPTION_UI_UX §14).
  // Tant qu'elle est fausse, les commandes des services associés restent en traitement manuel.
  automationEnabled: { type: Boolean, default: false },
  automationEnabledAt: { type: Date, default: null },
  automationEnabledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },

  apiConfig: {
    baseUrl:       { type: String, required: true, trim: true },
    authType:      { type: String, enum: ['api_key', 'bearer', 'basic'], default: 'api_key' },
    apiKey:        { type: String, required: true }, // stocké chiffré (utils/encryption.js), jamais renvoyé au front
    authHeader:    { type: String, default: 'Authorization' },
    requestFormat: { type: String, enum: ['json', 'xml', 'form-data'], default: 'json' },
    httpMethod:    { type: String, enum: ['POST', 'GET'], default: 'POST' },
    orderEndpoint: {
      type: String,
      default: '',
      // Obligatoire uniquement pour le REST générique : les adaptateurs natifs connaissent leurs chemins.
      required: [function requiredForGeneric() {
        return (this.integrationType || 'generic_rest') === 'generic_rest';
      }, "L'endpoint de commande est requis pour une API REST personnalisée."],
    },
    statusEndpoint: { type: String, default: '' },
    environment:    { type: String, enum: ['sandbox', 'production'], default: 'sandbox' },
    readTimeoutMs:      { type: Number, default: 30000, min: 5000, max: 120000 },
    placementTimeoutMs: { type: Number, default: 45000, min: 10000, max: 180000 },
    // Dhru / UnlockRapide Pro : forme de « fields » dans POST /order.
    // 'array' = [{ IMEI, reference_id, Quantity }] (documentation Dhru Fusion Pro) ;
    // 'object' = { IMEI, reference_id } (variante relevée dans RAPPORT_INTEGRATION_UNLOCKRAPIDE).
    dhruFieldsShape: { type: String, enum: ['array', 'object'], default: 'array' },
    // Dhru / UnlockRapide Pro : retour des résultats de commande.
    // 'polling' = aucune adresse de retour, le statut est lu chez le fournisseur (comportement historique) ;
    // 'callback' = adresse HTTPS jointe à chaque commande, obligatoire quand le compte n'annonce pas
    // capabilities.order_status (ex. GSM Africa). Un callback n'est jamais une preuve : le statut est relu.
    dhruFeedbackMode: { type: String, enum: ['polling', 'callback'], default: 'polling' },
  },

  trackingConfig: {
    mode:                   { type: String, enum: ['webhook', 'polling', 'both'], default: 'polling' },
    webhookSecret:          { type: String, default: '' },
    pollingIntervalMinutes: { type: Number, default: 15, min: 1 }, // REST générique (historique)
    statusField:            { type: String, default: 'status' },
    orderIdField:           { type: String, default: 'order_id' },
    resultField:            { type: String, default: 'unlock_code' },
    // Suivi adaptatif (adaptateurs natifs), en secondes.
    initialPollSeconds:        { type: Number, default: 30, min: 10, max: 3600 },
    pollSeconds:               { type: Number, default: 60, min: 15, max: 3600 },
    maxPollSeconds:            { type: Number, default: 900, min: 60, max: 21600 },
    unavailableBackoffSeconds: { type: Number, default: 300, min: 60, max: 21600 },
  },

  fieldMapping:  { type: [FieldMappingSchema], default: [] },
  statusMapping: { type: [StatusMappingSchema], default: [] },

  retryConfig: {
    // Nombre d'essais de placement quand la requête n'a CERTAINEMENT PAS été reçue.
    // Une issue inconnue (timeout…) n'est jamais renvoyée automatiquement, quel que soit ce réglage.
    maxRetries:           { type: Number, default: 3, min: 0, max: 10 },
    retryDelays:          { type: [Number], default: [60, 300, 900] },
    autoRefundOnFailure:  { type: Boolean, default: true },
  },

  // Capacités découvertes en lecture seule (GET /account), liées à l'URL de base qui les a fournies.
  capabilities: {
    discoveredAt: { type: Date, default: null },
    baseUrl:      { type: String, default: null },
    balance:      { type: Number, default: null },
    currency:     { type: String, default: null },
    orderStatus: {
      available:        { type: Boolean, default: false },
      version:          { type: Number, default: null },
      path:             { type: String, default: null },
      lookups:          { type: [String], default: [] },
      bulk:             { type: Boolean, default: false },
      maxItems:         { type: Number, default: null },
      maxBodyBytes:     { type: Number, default: null },
      maxResponseBytes: { type: Number, default: null },
      unavailableState: { type: String, default: null },
    },
    feedback: {
      callback: { type: Boolean, default: false },
      polling:  { type: Boolean, default: false },
    },
    warnings: { type: [String], default: [] },
  },

  // Santé et coupe-circuit : 401/402 répétés, solde insuffisant, pauses sur 429/503.
  health: {
    status: {
      type: String,
      enum: ['unknown', 'ok', 'degraded', 'auth_failed', 'insufficient_funds', 'paused'],
      default: 'unknown',
    },
    lastCheckAt:             { type: Date, default: null },
    lastSuccessAt:           { type: Date, default: null },
    lastError:               { type: String, default: null },
    consecutiveAuthFailures: { type: Number, default: 0 },
    pausedUntil:             { type: Date, default: null },
    pauseReason:             { type: String, default: null },
  },

  catalogSync: {
    lastSyncAt:       { type: Date, default: null },
    lastSuccessAt:    { type: Date, default: null },
    lastError:        { type: String, default: null },
    itemCount:        { type: Number, default: 0 },
    availableCount:   { type: Number, default: 0 },
    unavailableCount: { type: Number, default: 0 },
    removedCount:     { type: Number, default: 0 },
    // Synchronisation automatique (services/providerEngine/catalogScheduler.js)
    lockedUntil:      { type: Date, default: null },     // une seule synchronisation à la fois, même après un redémarrage
    nextAutoSyncAt:   { type: Date, default: null },
    lastAttemptAt:    { type: Date, default: null },
    // Ventes suspendues : changement de prix massif à vérifier (coupe-circuit global)
    pricingHold: {
      active: { type: Boolean, default: false },
      reason: { type: String, default: null },
      since:  { type: Date, default: null },
      changedCount:   { type: Number, default: 0 },
      publishedCount: { type: Number, default: 0 },
    },
  },

  catalogGroups: { type: [{ _id: false, name: { type: String, required: true, trim: true }, imageUrl: { type: String, default: null } }], default: [] },
}, {
  timestamps: true,
});

/** Les capacités en cache ne valent que pour l'URL de base qui les a fournies. */
ProviderSchema.methods.hasFreshCapabilities = function hasFreshCapabilities() {
  const caps = this.capabilities || {};
  if (!caps.discoveredAt || !caps.baseUrl) return false;
  const normalize = (u) => String(u || '').trim().replace(/\/+$/, '').toLowerCase();
  return normalize(caps.baseUrl) === normalize(this.apiConfig && this.apiConfig.baseUrl);
};

/** Le fournisseur peut-il recevoir des commandes payantes automatiquement ? */
ProviderSchema.methods.canAutomate = function canAutomate(now = new Date()) {
  if (!this.isActive || !this.automationEnabled) return false;
  // Pause temporaire (429, 503…) : levée automatiquement à l'échéance.
  const pausedUntil = this.health && this.health.pausedUntil;
  if (pausedUntil && pausedUntil > now) return false;
  // Authentification refusée ou solde insuffisant : exige une action admin (nouveau test réussi).
  const status = this.health && this.health.status;
  return status !== 'auth_failed' && status !== 'insufficient_funds';
};

ProviderSchema.statics.INTEGRATION_TYPES = INTEGRATION_TYPES;

const Provider = mongoose.model('Provider', ProviderSchema);
module.exports = Provider;
