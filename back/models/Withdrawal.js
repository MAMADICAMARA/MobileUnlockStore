// back/models/Withdrawal.js
// Retrait LengoPay : montant retiré, taux et frais RÉELLEMENT facturés (frais variable de GSMFacile).
// Jamais supprimé : une erreur de saisie s'annule (voidedAt), avec son motif et son auteur.
const mongoose = require('mongoose');

const WithdrawalSchema = new mongoose.Schema({
  date:       { type: Date, required: true },
  amountGnf:  { type: Number, required: true, min: 1 },
  feeRateBps: { type: Number, default: null },   // 200 = 2 %
  feeGnf:     { type: Number, required: true, min: 0 },
  note:       { type: String, default: '', maxlength: 500 },
  createdBy:  { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  voidedAt:   { type: Date, default: null },
  voidedBy:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  voidReason: { type: String, default: '' },
}, { timestamps: true });

WithdrawalSchema.index({ date: 1 });

for (const op of ['deleteOne', 'deleteMany', 'findOneAndDelete']) {
  WithdrawalSchema.pre(op, function refuse() { throw new Error('Un retrait ne se supprime pas : annulez-le.'); });
}

module.exports = mongoose.model('Withdrawal', WithdrawalSchema);
