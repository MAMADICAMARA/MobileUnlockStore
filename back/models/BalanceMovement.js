// back/models/BalanceMovement.js
// Journal comptable : UNE ligne par mouvement de solde, sans exception.
// Toute écriture passe par services/wallet.js (voir ce fichier pour le déroulé) : la somme des
// lignes « applied » d'un client explique donc son solde.
const mongoose = require('mongoose');

const MOVEMENT_TYPES = [
  'recharge',        // + recharge faite par un admin
  'payment',         // + recharge par paiement en ligne
  'purchase',        // − achat d'une commande
  'purchase_void',   // + achat annulé car la commande n'a pas pu être enregistrée
  'refund_cancel',   // + commande annulée
  'refund_dispute',  // + litige sur une commande terminée
  'refund_failed',   // + commande refusée ou jamais placée chez le fournisseur
];

const BalanceMovementSchema = new mongoose.Schema({
  userId:         { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  adminId:        { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  type:           { type: String, enum: MOVEMENT_TYPES, required: true },
  // Montant signé : positif = crédit, négatif = débit.
  amount:         { type: Number, required: true },
  // pending : ligne écrite, solde pas encore confirmé (repris par services/walletRecovery.js).
  state:          { type: String, enum: ['pending', 'applied'], default: 'applied' },
  balanceBefore:  { type: Number, default: null },
  balanceAfter:   { type: Number, default: null },
  orderId:        { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
  paymentRef:     { type: String },
  // Une opération = une clé : la même opération rejouée ne peut pas bouger le solde deux fois.
  idempotencyKey: { type: String },
  note:           { type: String },
  appliedAt:      { type: Date, default: null },
  checkedAt:      { type: Date, default: null }, // achat dont la commande a été vérifiée (walletRecovery)
}, { timestamps: true });

BalanceMovementSchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);
BalanceMovementSchema.index({ state: 1, createdAt: 1 });
BalanceMovementSchema.index({ orderId: 1 });

BalanceMovementSchema.statics.MOVEMENT_TYPES = MOVEMENT_TYPES;

module.exports = mongoose.model('BalanceMovement', BalanceMovementSchema);
