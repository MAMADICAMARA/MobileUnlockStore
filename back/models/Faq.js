const mongoose = require('mongoose');

const FaqSchema = new mongoose.Schema(
  {
    question: { type: String, required: true, trim: true },
    answer:   { type: String, required: true, trim: true },
    category: { type: String, default: 'général', trim: true },
    order:    { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

FaqSchema.index({ isActive: 1, order: 1 });

module.exports = mongoose.model('Faq', FaqSchema);
