// back/models/SecuritySettings.js
// Seuils de sécurité des comptes (connexion et confirmation des actions sensibles par code). Une version
// complète par modification, JAMAIS modifiée ni supprimée : la version en vigueur est la plus récente.
// Aucune valeur par défaut : la version 1 vient des variables du serveur au premier démarrage, les suivantes
// d'un admin (services/accountSecurity.js).
const mongoose = require('mongoose');
const { writeOnce } = require('../utils/writeOnce');

/** Clés obligatoires de chaque version, toutes en nombres entiers. */
const SECURITY_KEYS = Object.freeze(['maxFailedAttempts', 'lockMinutes', 'totpToleranceSeconds']);

/** environment : version 1, lue dans les variables du serveur ; admin : saisie dans l'administration. */
const ORIGINS = Object.freeze(['environment', 'admin']);

const integer = { type: Number, required: true, validate: { validator: Number.isSafeInteger, message: 'Nombre entier attendu' } };

const SecuritySettingsSchema = new mongoose.Schema({
  version:         { type: Number, required: true, min: 1, validate: { validator: Number.isSafeInteger, message: 'Version entière attendue' } },
  values:          new mongoose.Schema(Object.fromEntries(SECURITY_KEYS.map((key) => [key, integer])), { _id: false, strict: 'throw' }),
  origin:          { type: String, required: true, enum: ORIGINS },
  reason:          { type: String, required: true, trim: true, minlength: 3, maxlength: 500 },
  createdBy:       { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, required: function byAdmin() { return this.origin === 'admin'; } },
  previousVersion: { type: Number, default: null },
}, { timestamps: { createdAt: true, updatedAt: false }, strict: 'throw' });

// Deux enregistrements simultanés (deux admins, ou deux démarrages) ne peuvent pas créer la même version.
SecuritySettingsSchema.index({ version: 1 }, { unique: true });

writeOnce(SecuritySettingsSchema, 'Une version des seuils de sécurité ne se modifie pas : enregistrez-en une nouvelle.');

SecuritySettingsSchema.statics.SECURITY_KEYS = SECURITY_KEYS;
SecuritySettingsSchema.statics.ORIGINS = ORIGINS;

module.exports = mongoose.model('SecuritySettings', SecuritySettingsSchema);
