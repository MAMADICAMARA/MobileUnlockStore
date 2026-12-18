// back/models/ProviderEvent.js
// Historique des événements d'une commande fournisseur (placement, statut, callback, réconciliation,
// décision admin). Sert de chronologie à l'admin ET de garde d'idempotence : un événement porteur
// d'un dedupeKey déjà vu pour ce fournisseur est rejeté par l'index unique.
const mongoose = require('mongoose');

const EVENT_TYPES = [
  'enqueued', 'placement', 'status', 'feedback', 'reconciliation',
  'delivery', 'rejection', 'refund', 'admin', 'alert', 'discovery', 'catalog',
];

const ProviderEventSchema = new mongoose.Schema({
  providerId:  { type: mongoose.Schema.Types.ObjectId, ref: 'Provider', required: true, index: true },
  orderId:     { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null, index: true },
  type:        { type: String, enum: EVENT_TYPES, required: true },
  outcome:     { type: String, default: null },          // ex. 'submitted', 'unknown', 'success', 'duplicate'
  stateBefore: { type: String, default: null },          // ENGINE_STATE avant
  stateAfter:  { type: String, default: null },          // ENGINE_STATE après
  providerStatus: { type: String, default: null },       // statut brut du fournisseur
  message:     { type: String, default: null },          // texte lisible, sans secret ni donnée client complète
  dedupeKey:   { type: String, default: null },          // clé d'idempotence (callbacks, transitions terminales)
  payloadHash: { type: String, default: null },
  details:     { type: mongoose.Schema.Types.Mixed, default: null }, // données masquées (core/redact)
  actorId:     { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, // admin auteur d'une décision
}, {
  timestamps: { createdAt: true, updatedAt: false },
});

ProviderEventSchema.index(
  { providerId: 1, dedupeKey: 1 },
  { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } },
);
ProviderEventSchema.index({ orderId: 1, createdAt: 1 });

ProviderEventSchema.statics.EVENT_TYPES = EVENT_TYPES;

module.exports = mongoose.model('ProviderEvent', ProviderEventSchema);
