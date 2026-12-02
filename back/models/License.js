// back/models/License.js
const mongoose = require('mongoose');

const LicenseSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  orderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Order',
    default: null,
  },
  productName: {
    type: String,
    required: true,
  },
  key: {
    type: String,
    required: true,
    unique: true,
  },
  activatedAt: {
    type: Date,
    default: null,
  },
  expiryDate: {
    type: Date,
    default: null,
  },
},
{ timestamps: true }
);

// Empêche les doublons si deux webhooks/pollings complètent la même commande en même temps
LicenseSchema.index({ orderId: 1 }, { unique: true, sparse: true });

const License = mongoose.model('License', LicenseSchema);
module.exports = License;
