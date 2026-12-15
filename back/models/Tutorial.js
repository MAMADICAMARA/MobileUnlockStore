const mongoose = require('mongoose');
const { VIDEO_ID } = require('../utils/youtube');

const CLOUDINARY_IMAGE = /^https:\/\/res\.cloudinary\.com\/[\w-]+\/image\/upload\/[\w./-]+$/;

const TutorialSchema = new mongoose.Schema(
  {
    title:       { type: String, required: [true, 'Le titre est requis.'], trim: true, maxlength: [150, 'Titre : 150 caractères maximum.'] },
    description: { type: String, default: '', trim: true, maxlength: [400, 'Description : 400 caractères maximum.'] },
    category:    { type: String, required: [true, 'La catégorie est requise.'], trim: true, maxlength: [40, 'Catégorie : 40 caractères maximum.'] },
    topic:       { type: String, default: '', trim: true, maxlength: [40, 'Sujet : 40 caractères maximum.'] },
    // Seul l'identifiant de la vidéo est enregistré, jamais le lien collé par l'admin :
    // aucune URL arbitraire ne peut donc atteindre la page publique.
    youtubeId:   { type: String, required: [true, 'Le lien YouTube est requis.'], match: [VIDEO_ID, 'Identifiant YouTube invalide.'] },
    // Miniature choisie par l'admin, hébergée sur Cloudinary. Vide : celle de YouTube est affichée.
    thumbnailUrl: { type: String, default: '', match: [CLOUDINARY_IMAGE, 'Image de miniature invalide.'] },
    order:       { type: Number, default: 0, min: [0, 'L\'ordre doit être positif.'], max: [9999, 'Ordre : 9999 maximum.'] },
    isPublished: { type: Boolean, default: false },
  },
  { timestamps: true }
);

TutorialSchema.index({ isPublished: 1, order: 1, createdAt: -1 });

module.exports = mongoose.model('Tutorial', TutorialSchema);
