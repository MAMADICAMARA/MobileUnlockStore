// back/models/Order.js
const mongoose = require('mongoose');

// Instantané financier figé à la création (services/orders.js). Jamais modifié ensuite : les changements
// de prix, de taux ou de charges ne réécrivent pas l'historique. null = commande sans ces données.
const frozen = (type) => ({ type, default: null, immutable: true });
const FinancialSchema = new mongoose.Schema({
  sourcePrice:        frozen(Number),
  sourceCurrency:     frozen(String),
  rateGnf:            frozen(Number),   // taux de la devise source ; null si GNF
  rates:              { type: { USD: Number, USDT: Number }, default: null, immutable: true }, // pour convertir le coût réel
  convertedGnf:       frozen(Number),
  markupBps:          frozen(Number),
  markupGnf:          frozen(Number),
  markedCostGnf:      frozen(Number),   // unitaire
  benefitMode:        frozen(String),
  benefitValue:       frozen(Number),
  sellingPriceGnf:    frozen(Number),   // unitaire, payé par le client
  quantity:           frozen(Number),
  markedCostTotalGnf: frozen(Number),
  amountGnf:          frozen(Number),   // total débité
  estimatedProfitGnf: frozen(Number),   // total
  clientFeesGnf:      frozen(Number),   // frais payés à part par le client ; null tant que la règle n'est pas validée
  settingsVersion:    frozen(Number),   // version des paramètres financiers appliquée (ADR-002)
  recordedAt:         frozen(Date),
}, { _id: false });

const OrderSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  serviceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Service',
    default: null,
  },
  catalogItemId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ProviderCatalogItem',
    default: null,
  },
  serviceDetails: {
    name: String,
    price: Number,
    category: {
      type: String,
      enum: ['IMEI', 'Server', 'Rental', 'Credit'],
      required: true,
      index: true,
    }
  },

  // ✅ Statuts uniquement en français — base migrée
  // Échoué/Rejeté ajoutés pour le flux automatique fournisseur (statusMapping)
  status: {
    type: String,
    enum: ['en cours', 'En cours', 'Terminé', 'Annulé', 'Remboursé', 'Échoué', 'Rejeté'],
    default: 'En cours',
    index: true,
  },

  // ─── Flux automatique fournisseur (null si traitement manuel) ─────────────
  providerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Provider',
    default: null,
  },
  providerOrderId: { type: String, default: null },
  providerStatus:  { type: String, default: null },
  providerResponse: { type: mongoose.Schema.Types.Mixed, default: null },
  providerError:    { type: String, default: null },

  retryCount:  { type: Number, default: 0 },
  lastRetryAt: { type: Date, default: null },
  nextRetryAt: { type: Date, default: null },

  sentToProviderAt: { type: Date, default: null },

  // ─── Moteur fournisseur (services/providerEngine) ─────────────────────────
  // Cycle de vie : voir services/providers/core/states.js (ENGINE_STATE).
  // null = commande non confiée au moteur (traitement manuel ou ancien flux).
  providerState: {
    type: String,
    enum: [null, 'queued', 'placing', 'retry_wait', 'unknown', 'submitted', 'processing',
      'unavailable', 'success', 'rejected', 'not_placed', 'manual'],
    default: null,
  },
  // Référence envoyée au fournisseur (reference_id / CLIENT_REFERENCE), enregistrée AVANT l'envoi.
  providerReferenceId: { type: String, default: null },
  providerAttempt:     { type: Number, default: 0 },
  providerProductId:   { type: String, default: null }, // code produit fournisseur au moment de la commande
  providerOrderUuid:   { type: String, default: null }, // identifiant de suivi (Dhru order_uuid, Classic REFERENCEID)
  providerAmount:      { type: Number, default: null }, // montant facturé par le fournisseur
  providerCurrency:    { type: String, default: null },
  providerReplay:      { type: String, default: null }, // résultat livré (texte en clair)
  providerWorkflow:    { type: String, enum: [null, 'polling', 'callback'], default: null },
  providerSentAt:       { type: Date, default: null },
  providerLastPolledAt: { type: Date, default: null },
  providerNextActionAt: { type: Date, default: null },
  providerLockedUntil:  { type: Date, default: null },
  providerPlacementErrors:  { type: Number, default: 0 }, // essais « jamais partis » consommés
  providerPollCount:        { type: Number, default: 0 },
  providerUnavailableCount: { type: Number, default: 0 },
  providerTerminalAt:   { type: Date, default: null },
  providerLastError:    { type: String, default: null },
  // ────────────────────────────────────────────────────────────────────────

  userSubmittedData: {
    type: Map,
    of: mongoose.Schema.Types.Mixed,
    default: {},
  },

  userSubmittedDataMetadata: {
    type: [{ name: String, label: String, type: String }],
    default: [],
  },

  deliveryData: {
    type: Map,
    of: mongoose.Schema.Types.Mixed,
    default: {},
  },

  amount: {
    type: Number,
    required: true,
  },

  quantity: {
    type: Number,
    default: 1,
    min: 1,
  },

  transactionId: {
    type: String,
    unique: true,
    sparse: true,
    index: true,
  },

  // F08 : clé d'idempotence envoyée par le front — empêche la double soumission
  idempotencyKey: {
    type: String,
    default: null,
  },

  adminNotes: {
    type: String,
    default: '',
  },

  financial: { type: FinancialSchema, default: null, immutable: true },
  // Coût réellement facturé par le fournisseur, converti au taux du jour de la commande (services/finance/actualCost.js).
  financialActual: {
    type: new mongoose.Schema({
      amount:     { type: Number, default: null },  // montant du fournisseur
      currency:   { type: String, default: null },
      costGnf:    { type: Number, default: null },  // null si la devise ne se convertit pas
      alert:      { type: String, enum: [null, 'over_marked_cost', 'loss', 'unknown_currency'], default: null },
      recordedAt: { type: Date, default: null },
    }, { _id: false }),
    default: null,
  },

  // Remboursement (services/refunds.js) : refundKind dit pourquoi, refundPending = décidé mais pas encore versé.
  refundKind:    { type: String, enum: [null, 'cancel', 'dispute', 'failed'], default: null },
  refundPending: { type: Boolean, default: false },
  refundReason: { type: String, default: '' },
  refundedAt:   Date,
  refundedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },

  processedAt: Date,
  completedAt: Date,

}, {
  timestamps: true,
});

// ─── Index ────────────────────────────────────────────────────────────────────
OrderSchema.index({ userId: 1, createdAt: -1 });
OrderSchema.index({ status: 1, createdAt: -1 });
OrderSchema.index({ 'serviceDetails.category': 1, status: 1 });
// Moteur fournisseur : file des actions dues, recherche par identifiant fournisseur, référence unique.
OrderSchema.index({ providerState: 1, providerNextActionAt: 1 });
OrderSchema.index({ providerId: 1, providerOrderUuid: 1 });
OrderSchema.index(
  { providerReferenceId: 1 },
  { unique: true, partialFilterExpression: { providerReferenceId: { $type: 'string' } } },
);
// Remboursements décidés mais pas encore versés : repris par services/walletRecovery.js
OrderSchema.index({ refundPending: 1 }, { partialFilterExpression: { refundPending: true } });
// F08 : index unique partiel sur (idempotencyKey, userId) — rejette les doubles soumissions par client
OrderSchema.index(
  { idempotencyKey: 1, userId: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);

// ─── Middleware dates ─────────────────────────────────────────────────────────
// Sans next() : Mongoose 9 ne le transmet plus aux hooks (et Mongoose 8 s'en passe très bien).
OrderSchema.pre('save', function() {
  if (this.isModified('status')) {
    if (this.status === 'En cours' && !this.processedAt) {
      this.processedAt = new Date();
    }
    if (this.status === 'Terminé' && !this.completedAt) {
      this.completedAt = new Date();
    }
    if (this.status === 'Remboursé' && !this.refundedAt) {
      this.refundedAt = new Date();
    }
  }
});

// ─── Virtual ─────────────────────────────────────────────────────────────────
OrderSchema.virtual('formattedUserData').get(function() {
  if (!this.userSubmittedData || !this.userSubmittedDataMetadata) return [];
  return this.userSubmittedDataMetadata.map(meta => ({
    label: meta.label,
    value: this.userSubmittedData.get(meta.name) || '',
    type:  meta.type,
  }));
});

const Order = mongoose.model('Order', OrderSchema);
module.exports = Order;
