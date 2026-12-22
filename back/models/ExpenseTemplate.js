// back/models/ExpenseTemplate.js
// Modèle de charge saisi par l'admin (ex. hébergement mensuel, abonnement trimestriel, activation) pour
// préremplir le formulaire des charges. Aucun modèle n'est livré dans le code (ADR-002). Jamais supprimé :
// un modèle se désactive ; chaque modification est historisée.
const mongoose = require('mongoose');
const Expense = require('./Expense');

const HistorySchema = new mongoose.Schema({
  at:     { type: Date, default: Date.now },
  by:     { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  action: { type: String, enum: ['create', 'update', 'deactivate'], required: true },
  before: { type: mongoose.Schema.Types.Mixed, default: null },
  after:  { type: mongoose.Schema.Types.Mixed, default: null },
}, { _id: false });

const ExpenseTemplateSchema = new mongoose.Schema({
  label:     { type: String, required: true, trim: true, maxlength: 120 },
  category:  { type: String, enum: Expense.CATEGORIES, required: true },
  kind:      { type: String, enum: Expense.KINDS, required: true },
  amount:    { type: Number, required: true, min: 0 },
  currency:  { type: String, enum: ['GNF', 'USD', 'USDT'], required: true },
  frequency: { type: String, enum: ['monthly', 'quarterly', 'yearly', null], default: null },
  status:    { type: String, enum: ['planned', 'paid'], default: null },
  amortizationMonths: { type: Number, default: null },
  note:      { type: String, default: '', maxlength: 500 },
  active:    { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  history:   { type: [HistorySchema], default: [] },
}, { timestamps: true });

for (const op of ['deleteOne', 'deleteMany', 'findOneAndDelete']) {
  ExpenseTemplateSchema.pre(op, function refuse() { throw new Error('Un modèle de charge ne se supprime pas : désactivez-le.'); });
}

module.exports = mongoose.model('ExpenseTemplate', ExpenseTemplateSchema);
