// back/models/PendingRegistration.js
'use strict';

// Inscription en attente de confirmation par le code reçu par email.
// Le compte n'est créé dans `users` qu'après la saisie du bon code
// (authController.verifyEmail) : une adresse inventée ou jamais confirmée
// ne laisse aucun compte. MongoDB supprime seul les demandes abandonnées (index TTL).
const mongoose = require('mongoose');

// Demande effacée 1 h après l'expiration de son code (le code vit 15 min).
const PENDING_TTL_SECONDS = 60 * 60;

const PendingRegistrationSchema = new mongoose.Schema({
  email:        { type: String, required: true, unique: true, lowercase: true, trim: true },
  name:         { type: String, required: true, trim: true },
  passwordHash: { type: String, required: true },          // bcrypt, jamais le mot de passe en clair
  phone:        { type: String, default: '' },
  country:      { type: String, default: 'GN' },
  language:     { type: String, default: 'fr' },
  // Empreinte du jeton remis au navigateur qui s'est inscrit : sans lui, le code
  // seul ne suffit pas. Une nouvelle inscription sur la même adresse change le jeton.
  tokenHash:    { type: String, required: true, index: true },
  codeHash:     { type: String, required: true },          // sha256 du code à 6 chiffres
  codeExpires:  { type: Date,   required: true },
  codeSentAt:   { type: Date,   required: true },
  attempts:     { type: Number, default: 0 },
}, { timestamps: true });

PendingRegistrationSchema.index({ codeExpires: 1 }, { expireAfterSeconds: PENDING_TTL_SECONDS });

module.exports = mongoose.model('PendingRegistration', PendingRegistrationSchema);
