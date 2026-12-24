'use strict';
// Annonce affichée aux clients connectés dans un modal, entre sa date de début et sa date de fin.
// Le contenu est du texte brut (jamais du HTML) : la page l'affiche tel quel, sans pouvoir y injecter de code.
// « revision » augmente à chaque modification du contenu : un client qui avait fermé l'annonce la revoit.

const mongoose = require('mongoose');

const STYLES = Object.freeze(['info', 'promo', 'alert']);
const CLOUDINARY_IMAGE = /^https:\/\/res\.cloudinary\.com\/[\w-]+\/image\/upload\/[\w./-]+$/;
const LIMITS = Object.freeze({ title: 120, body: 2000, buttonLabel: 40, buttonUrl: 500, priority: 1000 });

/** Lien du bouton : une page du site (/…) ou une adresse https, sans identifiants. Rien d'autre (javascript:, //…). */
function isSafeLink(value) {
  if (typeof value !== 'string' || !value) return false;
  if (value.length > LIMITS.buttonUrl || /[\s\\]/.test(value)) return false;
  if (value.startsWith('/')) return !value.startsWith('//');
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && Boolean(url.hostname);
  } catch {
    return false;
  }
}

const bilingual = (label, max, required) => ({
  fr: {
    type: String, trim: true, default: '', maxlength: [max, `${label} (français) : ${max} caractères maximum.`],
    ...(required ? { required: [true, `${label} (français) : champ requis.`] } : {}),
  },
  en: { type: String, trim: true, default: '', maxlength: [max, `${label} (anglais) : ${max} caractères maximum.`] },
});

const AnnouncementSchema = new mongoose.Schema({
  title: bilingual('Titre', LIMITS.title, true),
  body: bilingual('Message', LIMITS.body, true),
  imageUrl: { type: String, default: '', match: [CLOUDINARY_IMAGE, 'Image invalide : envoyez-la depuis le formulaire.'] },
  button: {
    label: bilingual('Texte du bouton', LIMITS.buttonLabel, false),
    url: { type: String, trim: true, default: '' },
  },
  style: { type: String, enum: { values: STYLES, message: 'Style inconnu.' }, default: 'info' },
  startsAt: { type: Date, required: [true, 'Date de début requise.'] },
  endsAt: { type: Date, default: null },
  priority: {
    type: Number, default: 0,
    min: [0, 'Priorité : 0 au minimum.'], max: [LIMITS.priority, `Priorité : ${LIMITS.priority} au maximum.`],
    validate: { validator: Number.isInteger, message: 'Priorité : nombre entier attendu.' },
  },
  isActive: { type: Boolean, default: false },
  revision: { type: Number, default: 1, min: 1 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true, strict: 'throw' });

AnnouncementSchema.pre('validate', function checkConsistency() {
  if (this.endsAt && this.startsAt && this.endsAt <= this.startsAt) {
    this.invalidate('endsAt', 'La date de fin doit être après la date de début.');
  }
  const url = this.button && this.button.url;
  if (url && !isSafeLink(url)) {
    this.invalidate('button.url', 'Lien du bouton invalide : une page du site (/…) ou une adresse https://…');
  }
  if (url && !(this.button.label && this.button.label.fr)) {
    this.invalidate('button.label.fr', 'Texte du bouton (français) requis quand un lien est renseigné.');
  }
  if (!url && this.button && this.button.label && (this.button.label.fr || this.button.label.en)) {
    this.invalidate('button.url', 'Lien du bouton requis quand un texte de bouton est renseigné.');
  }
});

AnnouncementSchema.index({ isActive: 1, startsAt: 1, endsAt: 1, priority: -1 });

AnnouncementSchema.statics.STYLES = STYLES;
AnnouncementSchema.statics.LIMITS = LIMITS;
AnnouncementSchema.statics.isSafeLink = isSafeLink;

module.exports = mongoose.model('Announcement', AnnouncementSchema);
