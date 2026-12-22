// back/models/PriceChange.js
// Piste d'audit des prix de vente : avant / après, origine, auteur, horodatage. Ajout seul.
const mongoose = require('mongoose');

const SnapshotSchema = new mongoose.Schema({
  price:          { type: Number, default: null },   // prix fournisseur source
  currency:       { type: String, default: null },
  rateGnf:        { type: Number, default: null },
  markedCostGnf:  { type: Number, default: null },
  benefitMode:    { type: String, default: null },
  benefitValue:   { type: Number, default: null },
  sellingPrice:   { type: Number, default: null },
  isPublished:    { type: Boolean, default: null },
}, { _id: false });

const PriceChangeSchema = new mongoose.Schema({
  catalogItemId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProviderCatalogItem', required: true, index: true },
  providerId:    { type: mongoose.Schema.Types.ObjectId, ref: 'Provider', default: null },
  origin:        { type: String, enum: ['admin', 'sync', 'rate', 'reprice', 'settings'], required: true },
  outcome:       { type: String, enum: ['repriced', 'blocked'], required: true },
  reason:        { type: String, default: null },        // code du blocage (COST_JUMP, BELOW_COST_LEGACY…)
  by:            { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, // null = automatique
  before:        { type: SnapshotSchema, default: null },
  after:         { type: SnapshotSchema, default: null },
}, { timestamps: { createdAt: true, updatedAt: false } });

PriceChangeSchema.index({ createdAt: -1 });

for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
  PriceChangeSchema.pre(op, function refuse() { throw new Error('Le journal des prix ne se modifie pas.'); });
}

module.exports = mongoose.model('PriceChange', PriceChangeSchema);
