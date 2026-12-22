// back/models/FinanceSettings.js
// Paramètres financiers (ADR-002). Une version complète par modification, JAMAIS modifiée ni supprimée :
// la version en vigueur est la plus récente. Aucune valeur par défaut : tout est saisi par un admin.
const mongoose = require('mongoose');

/** Clés obligatoires de chaque version, toutes en nombres entiers. */
const SETTING_KEYS = Object.freeze([
  'markupBps', 'priceStepGnf', 'maxBenefitGnf', 'maxBenefitPercentBps',
  'rateMinGnf', 'rateMaxGnf', 'rateMaxStepBps',
  'autoSyncIntervalMinutes', 'staleAfterMinutes', 'syncLockMinutes', 'syncRetryMinutes', 'schedulerTickMinutes',
  'massChangeRatioBps', 'massChangeMinProducts', 'syncMaxCostChangeBps',
  'withdrawalFeeMinBps', 'withdrawalFeeMaxBps', 'amortizationMinMonths', 'amortizationMaxMonths',
]);

const integer = { type: Number, required: true, validate: { validator: Number.isSafeInteger, message: 'Nombre entier attendu' } };

const FinanceSettingsSchema = new mongoose.Schema({
  version:         { type: Number, required: true, min: 1, validate: { validator: Number.isSafeInteger, message: 'Version entière attendue' } },
  values:          new mongoose.Schema(Object.fromEntries(SETTING_KEYS.map((key) => [key, integer])), { _id: false, strict: 'throw' }),
  reason:          { type: String, required: true, trim: true, minlength: 3, maxlength: 500 },
  createdBy:       { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  previousVersion: { type: Number, default: null },
}, { timestamps: { createdAt: true, updatedAt: false }, strict: 'throw' });

// Deux admins qui enregistrent en même temps ne peuvent pas créer la même version.
FinanceSettingsSchema.index({ version: 1 }, { unique: true });

const immutable = function refuse() { throw new Error('Une version des paramètres financiers ne se modifie pas : enregistrez-en une nouvelle.'); };
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
  FinanceSettingsSchema.pre(op, immutable);
}

FinanceSettingsSchema.statics.SETTING_KEYS = SETTING_KEYS;

module.exports = mongoose.model('FinanceSettings', FinanceSettingsSchema);
