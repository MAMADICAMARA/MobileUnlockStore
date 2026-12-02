// back/models/ProviderRequestLog.js
// Journal technique des appels aux API fournisseur (CONCEPTION_UI_UX §19, SOLUTIONS §17.4).
// Ne contient JAMAIS : jeton, clé API, en-têtes, corps de requête ou de réponse, données client.
// Seulement des métadonnées et l'empreinte SHA-256 du corps envoyé. Conservé 90 jours.
const mongoose = require('mongoose');

const ProviderRequestLogSchema = new mongoose.Schema({
  providerId:  { type: mongoose.Schema.Types.ObjectId, ref: 'Provider', required: true, index: true },
  orderId:     { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null, index: true },
  referenceId: { type: String, default: null },
  purpose:     { type: String, enum: ['read', 'placement'], required: true },
  bucket:      { type: String, default: null },
  method:      { type: String, required: true },
  path:        { type: String, required: true },
  httpStatus:  { type: Number, default: null },
  errorKind:   { type: String, default: null },
  durationMs:  { type: Number, default: null },
  retryAfterMs: { type: Number, default: null },
  payloadHash: { type: String, default: null },
  at:          { type: Date, default: Date.now },
}, {
  versionKey: false,
});

ProviderRequestLogSchema.index({ at: 1 }, { expireAfterSeconds: 90 * 24 * 3600 });
ProviderRequestLogSchema.index({ providerId: 1, at: -1 });

module.exports = mongoose.model('ProviderRequestLog', ProviderRequestLogSchema);
