'use strict';
const mongoose = require('mongoose');

const ActivityLogSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  userEmail: { type: String, required: true },
  userName:  { type: String, default: '' },
  action:    { type: String, required: true },
  category:  {
    type: String,
    enum: ['auth', 'order', 'payment', 'account', 'admin', 'system'],
    required: true,
  },
  details:   { type: mongoose.Schema.Types.Mixed, default: {} },
  ip:        { type: String, default: '' },
  userAgent: { type: String, default: '' },
  status:    { type: String, enum: ['success', 'failure', 'info'], default: 'success' },
}, { timestamps: true });

ActivityLogSchema.index({ userId: 1, createdAt: -1 });
ActivityLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model('ActivityLog', ActivityLogSchema);
