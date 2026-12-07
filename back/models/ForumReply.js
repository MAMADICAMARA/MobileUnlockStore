'use strict';
const mongoose = require('mongoose');

const ForumReplySchema = new mongoose.Schema({
  body:      { type: String, required: true, trim: true, minlength: 2, maxlength: 5000 },
  thread:    { type: mongoose.Schema.Types.ObjectId, ref: 'ForumThread', required: true, index: true },
  author:    { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  isDeleted: { type: Boolean, default: false },
}, { timestamps: true });

ForumReplySchema.index({ thread: 1, isDeleted: 1, createdAt: 1 });

module.exports = mongoose.model('ForumReply', ForumReplySchema);
