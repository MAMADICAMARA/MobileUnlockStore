'use strict';
const mongoose = require('mongoose');

const ForumCategorySchema = new mongoose.Schema({
  name:        { type: String, required: true, trim: true, maxlength: 100 },
  slug:        { type: String, required: true, unique: true, lowercase: true, trim: true },
  description: { type: String, default: '', maxlength: 500 },
  icon:        { type: String, default: 'MessageSquare' }, // nom d'icône lucide
  order:       { type: Number, default: 0 },
  isActive:    { type: Boolean, default: true },
}, { timestamps: true });

ForumCategorySchema.index({ order: 1, isActive: 1 });

module.exports = mongoose.model('ForumCategory', ForumCategorySchema);
