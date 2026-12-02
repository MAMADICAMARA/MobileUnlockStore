// back/models/ProviderCatalogItem.js
// Produit du catalogue d'un fournisseur, synchronisé en lecture seule (GET /products, imeiservicelist…).
// Un produit disparu du catalogue n'est jamais supprimé : il est marqué « retiré » (removedAt)
// pour conserver l'historique et les commandes existantes (CONCEPTION_UI_UX §11 et §29.11).
const mongoose = require('mongoose');

const CatalogFieldSchema = new mongoose.Schema({
  name:         { type: String, required: true },
  label:        { type: String, default: '' },
  type:         { type: String, default: 'text' },
  required:     { type: Boolean, default: false },
  options:      { type: [String], default: [] },
  regex:        { type: String, default: '' },
  minLength:    { type: Number, default: null },
  maxLength:    { type: Number, default: null },
  min:          { type: Number, default: null },
  max:          { type: Number, default: null },
  adminOnly:    { type: Boolean, default: false },
  isPrimary:    { type: Boolean, default: false },
  defaultValue: { type: mongoose.Schema.Types.Mixed, default: null },
  description:  { type: String, default: '' },
}, { _id: false });

const ProviderCatalogItemSchema = new mongoose.Schema({
  providerId:   { type: mongoose.Schema.Types.ObjectId, ref: 'Provider', required: true, index: true },
  externalId:   { type: String, required: true },          // id numérique / SERVICEID
  externalUuid: { type: String, default: null },           // product_uuid (Dhru)
  name:         { type: String, required: true },
  category:     { type: String, default: null },
  groupName:    { type: String, default: null },
  serviceType:  { type: String, default: null },
  price:        { type: Number, default: null },           // coût fournisseur unitaire, dans `currency`
  currency:     { type: String, default: null },
  available:    { type: Boolean, default: true },
  quantity: {
    enabled: { type: Boolean, default: false },
    min:     { type: Number, default: null },
    max:     { type: Number, default: null },
  },
  fields:       { type: [CatalogFieldSchema], default: [] },
  deliveryTime: { type: String, default: null },
  info:         { type: String, default: null },

  // ─── Configuration admin ──────────────────────────────────────────────────
  sellingPrice: { type: Number, default: null, min: 0 },   // prix de vente sur le site (FG), déduit du solde client
  isPublished:  { type: Boolean, default: false },          // visible et commandable côté client
  publishedAt:  { type: Date, default: null },

  schemaHash:   { type: String, default: null },           // empreinte des champs + quantité : détecte un changement de schéma
  rawHash:      { type: String, default: null },           // empreinte de l'enregistrement complet
  firstSeenAt:  { type: Date, default: Date.now },
  lastSyncedAt: { type: Date, default: Date.now },
  lastChangedAt: { type: Date, default: null },
  removedAt:    { type: Date, default: null },             // absent du dernier catalogue : plus de nouvelles ventes

  // ─── Configuration admin avancée ─────────────────────────────────────────
  publishedCategory: { type: String, default: null, enum: ['IMEI', 'Server', 'Rental', 'Credit', null] },
  publishedGroup:    { type: String, default: null, trim: true },
  imageUrl:          { type: String, default: null, trim: true },
  minQuantity:       { type: Number, default: null },
  maxQuantity:       { type: Number, default: null },
  guides:            { type: [{ _id: false, title: { type: String, default: '' }, content: { type: String, default: '' } }], default: [] },
  licenseDuration: {
    years:  { type: Number, default: 0, min: 0 },
    months: { type: Number, default: 0, min: 0 },
    days:   { type: Number, default: 0, min: 0 },
    hours:  { type: Number, default: 0, min: 0 },
  },

  previous: {
    price:      { type: Number, default: null },
    schemaHash: { type: String, default: null },
    changedAt:  { type: Date, default: null },
  },

  // T-1/T-2 fix : traductions générées par DeepL (EN→FR). Stockées à la sync, jamais écrasées par le fournisseur.
  // { fr: { name: '...', info: '...' } }
  translations: {
    type: Map,
    of: new mongoose.Schema({ name: { type: String, default: '' }, info: { type: String, default: '' } }, { _id: false }),
    default: {},
  },
}, {
  timestamps: true,
});

ProviderCatalogItemSchema.index({ providerId: 1, externalId: 1 }, { unique: true });
ProviderCatalogItemSchema.index({ providerId: 1, removedAt: 1, available: 1 });
ProviderCatalogItemSchema.index({ name: 'text', category: 'text', groupName: 'text' });

module.exports = mongoose.model('ProviderCatalogItem', ProviderCatalogItemSchema);
