// back/models/ExchangeRate.js
// Historique des taux de conversion vers le GNF. Une ligne par changement, JAMAIS modifiée :
// le taux en vigueur est la ligne la plus récente. Les calculs passés gardent le taux qu'ils ont utilisé.
const mongoose = require('mongoose');

const RATE_CURRENCIES = ['USD', 'USDT'];

const ExchangeRateSchema = new mongoose.Schema({
  currency:      { type: String, enum: RATE_CURRENCIES, required: true },
  rateGnf:       { type: Number, required: true, min: 1, validate: { validator: Number.isSafeInteger, message: 'Taux entier attendu' } },
  effectiveFrom: { type: Date, default: Date.now },
  createdBy:     { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  note:          { type: String, default: '', maxlength: 500 },
  // Taux remplacé par celui-ci (absent pour le premier taux d'une devise) : l'historique est une chaîne.
  previousRateId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExchangeRate' },
  seed:          { type: Boolean, default: false }, // ancienne valeur initiale (avant ADR-002) : ignorée partout
}, { timestamps: true });

ExchangeRateSchema.index({ currency: 1, effectiveFrom: -1, _id: -1 });
// Un taux n'est remplacé qu'une fois : deux nouveaux taux enregistrés en même temps sur la même base → le second est refusé.
ExchangeRateSchema.index({ previousRateId: 1 }, { unique: true, partialFilterExpression: { previousRateId: { $type: 'objectId' } } });
// Anciennes valeurs initiales : une seule par devise (lignes ignorées depuis l'ADR-002).
ExchangeRateSchema.index({ currency: 1 }, { unique: true, partialFilterExpression: { seed: true } });

// L'historique ne se réécrit pas : toute modification ou suppression est refusée.
const immutable = function refuse() { throw new Error('Un taux enregistré ne se modifie pas : ajoutez un nouveau taux.'); };
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
  ExchangeRateSchema.pre(op, immutable);
}

ExchangeRateSchema.statics.RATE_CURRENCIES = RATE_CURRENCIES;

module.exports = mongoose.model('ExchangeRate', ExchangeRateSchema);
