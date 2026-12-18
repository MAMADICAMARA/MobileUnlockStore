'use strict';
const mongoose = require('mongoose');

const ForumThreadSchema = new mongoose.Schema({
  title:    { type: String, required: true, trim: true, minlength: 5, maxlength: 200 },
  body:     { type: String, required: true, trim: true, minlength: 10, maxlength: 10000 },
  category: { type: mongoose.Schema.Types.ObjectId, ref: 'ForumCategory', required: true, index: true },
  author:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  // Type de sujet choisi à la création (classification affichée en badge).
  type:     { type: String, enum: ['question', 'discussion', 'tutorial'], default: 'question' },
  imageUrl:  { type: String, default: '' },   // image facultative d'une question
  youtubeId: { type: String, default: '' },   // vidéo d'un tutoriel
  // Service de la boutique à commander : Service ou ProviderCatalogItem (voir utils/forumProduct).
  productId: { type: mongoose.Schema.Types.ObjectId, default: null },
  // Compteurs tenus à jour depuis ForumReaction (moyenne = ratingSum / ratingCount).
  likeCount:   { type: Number, default: 0 },
  ratingCount: { type: Number, default: 0 },
  ratingSum:   { type: Number, default: 0 },
  isPinned:   { type: Boolean, default: false },
  isClosed:   { type: Boolean, default: false },
  isDeleted:  { type: Boolean, default: false },
  replyCount: { type: Number, default: 0 },
  lastReplyAt: { type: Date, default: null },
}, { timestamps: true });

ForumThreadSchema.index({ category: 1, isDeleted: 1, createdAt: -1 });
ForumThreadSchema.index({ author: 1, createdAt: -1 });
// Fils épinglés en tête, puis par date de dernière réponse
ForumThreadSchema.index({ category: 1, isDeleted: 1, isPinned: -1, lastReplyAt: -1 });
// Onglet « Tout » : toutes catégories confondues
ForumThreadSchema.index({ isDeleted: 1, isPinned: -1, lastReplyAt: -1 });

module.exports = mongoose.model('ForumThread', ForumThreadSchema);
