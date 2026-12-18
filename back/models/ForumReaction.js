'use strict';
const mongoose = require('mongoose');

// Un « J'aime » ou une note (1 à 5) d'un utilisateur sur une publication du forum.
// L'index unique garantit un seul like et une seule note par personne.
const ForumReactionSchema = new mongoose.Schema({
  thread: { type: mongoose.Schema.Types.ObjectId, ref: 'ForumThread', required: true },
  user:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  kind:   { type: String, enum: ['like', 'rating'], required: true },
  value:  { type: Number, min: 1, max: 5, default: 1 },
}, { timestamps: true });

ForumReactionSchema.index({ thread: 1, user: 1, kind: 1 }, { unique: true });

module.exports = mongoose.model('ForumReaction', ForumReactionSchema);
