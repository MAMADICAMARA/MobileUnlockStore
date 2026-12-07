'use strict';
const mongoose = require('mongoose');

const ForumThreadSchema = new mongoose.Schema({
  title:    { type: String, required: true, trim: true, minlength: 5, maxlength: 200 },
  body:     { type: String, required: true, trim: true, minlength: 10, maxlength: 10000 },
  category: { type: mongoose.Schema.Types.ObjectId, ref: 'ForumCategory', required: true, index: true },
  author:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  isPinned:   { type: Boolean, default: false },
  isClosed:   { type: Boolean, default: false },
  isDeleted:  { type: Boolean, default: false },
  replyCount: { type: Number, default: 0 },
  lastReplyAt: { type: Date, default: null },
}, { timestamps: true });

ForumThreadSchema.index({ category: 1, isDeleted: 1, createdAt: -1 });
ForumThreadSchema.index({ author: 1, createdAt: -1 });
// Fils épinglés en tête, puis par date de dernière réponse
ForumThreadSchema.index({ category: 1, isDeleted: 1, isPinned: -1, lastReplyAt: -1 });

module.exports = mongoose.model('ForumThread', ForumThreadSchema);
