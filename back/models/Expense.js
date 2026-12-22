// back/models/Expense.js
// Charge de GSMFacile (Render, GSMPayme, activation LengoPay, autres). Jamais supprimée :
// une charge récurrente se termine (endDate), une charge ponctuelle s'annule ; chaque changement est historisé.
// Le montant en GNF est figé à la saisie, au taux du jour : un nouveau taux ne réécrit pas les rapports passés.
const mongoose = require('mongoose');

const KINDS = ['recurring', 'one_off', 'variable'];
const CATEGORIES = ['hosting', 'subscription', 'activation', 'payment_fees', 'other'];

const HistorySchema = new mongoose.Schema({
  at:     { type: Date, default: Date.now },
  by:     { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  action: { type: String, enum: ['create', 'update', 'deactivate', 'cancel', 'replace'], required: true },
  reason: { type: String, default: '' },
  before: { type: mongoose.Schema.Types.Mixed, default: null },
  after:  { type: mongoose.Schema.Types.Mixed, default: null },
}, { _id: false });

const ExpenseSchema = new mongoose.Schema({
  label:     { type: String, required: true, trim: true, maxlength: 120 },
  category:  { type: String, enum: CATEGORIES, required: true },   // choisie par l'admin, aucune valeur par défaut
  kind:      { type: String, enum: KINDS, required: true },
  amount:    { type: Number, required: true, min: 0 },        // montant saisi, dans « currency »
  currency:  { type: String, enum: ['GNF', 'USD', 'USDT'], required: true }, // saisie, aucune valeur par défaut
  rateGnf:   { type: Number, default: null },                 // taux appliqué à la saisie ; null si GNF
  amountGnf: { type: Number, required: true, min: 0 },        // montant retenu, en GNF entiers
  frequency: { type: String, enum: ['monthly', 'quarterly', 'yearly', null], default: null }, // récurrente seulement
  startDate: { type: Date, required: true },                  // début (récurrente) ou date de la charge
  endDate:   { type: Date, default: null },                   // fin exclue (récurrente) ; null = en cours
  status:    { type: String, enum: ['planned', 'paid', 'cancelled'], default: 'planned' },
  amortizationMonths: { type: Number, default: null },        // ponctuelle amortie sur N mois civils
  note:      { type: String, default: '', maxlength: 500 },
  previousId: { type: mongoose.Schema.Types.ObjectId, ref: 'Expense', default: null }, // version précédente
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  history:   { type: [HistorySchema], default: [] },
}, { timestamps: true });

ExpenseSchema.index({ kind: 1, startDate: 1 });

for (const op of ['deleteOne', 'deleteMany', 'findOneAndDelete']) {
  ExpenseSchema.pre(op, function refuse() { throw new Error('Une charge ne se supprime pas : désactivez-la ou annulez-la.'); });
}

ExpenseSchema.statics.KINDS = KINDS;
ExpenseSchema.statics.CATEGORIES = CATEGORIES;

module.exports = mongoose.model('Expense', ExpenseSchema);
