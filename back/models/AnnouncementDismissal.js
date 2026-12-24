'use strict';
// Un client a fermé une annonce : enregistré côté serveur, donc valable sur tous ses appareils.
// « revision » est la version qu'il a fermée : une annonce modifiée depuis lui est montrée à nouveau.

const mongoose = require('mongoose');

const AnnouncementDismissalSchema = new mongoose.Schema({
  announcementId: { type: mongoose.Schema.Types.ObjectId, ref: 'Announcement', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  revision: { type: Number, required: true, min: 1 },
}, { timestamps: true });

AnnouncementDismissalSchema.index({ announcementId: 1, userId: 1 }, { unique: true });
AnnouncementDismissalSchema.index({ userId: 1 });

module.exports = mongoose.model('AnnouncementDismissal', AnnouncementDismissalSchema);
