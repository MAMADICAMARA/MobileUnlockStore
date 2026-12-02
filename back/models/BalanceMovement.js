// back/models/BalanceMovement.js
// Journal comptable des mouvements de solde : recharges admin, remboursements.
const mongoose = require('mongoose');

const BalanceMovementSchema = new mongoose.Schema({
  userId:         { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  adminId:        { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  type:           { type: String, enum: ['recharge', 'refund_cancel', 'refund_dispute'], required: true },
  amount:         { type: Number, required: true },
  balanceBefore:  { type: Number, required: true },
  balanceAfter:   { type: Number, required: true },
  orderId:        { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
  idempotencyKey: { type: String },
  note:           { type: String },
}, { timestamps: true });

BalanceMovementSchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

module.exports = mongoose.model('BalanceMovement', BalanceMovementSchema);
