'use strict';
// Annonces : gestion par l'administration. Monté dans routes/adminRoutes.js, donc protégé par protect + admin.
const express = require('express');
const announcements = require('../../services/announcements');
const { requireIds } = require('../../utils/input');
const { receiveImage, storeImage } = require('../../utils/imageUpload');
const { logAdmin } = require('../../utils/activityLogger');

const router = express.Router();
requireIds(router, 'id');

const summary = (a) => ({ announcementId: a._id, title: a.title && a.title.fr, isActive: a.isActive, revision: a.revision });

router.get('/announcements', async (req, res) => {
  res.json({
    success: true,
    data: await announcements.list(),
    meta: { styles: announcements.STYLES, limits: announcements.LIMITS },
  });
});

// POST /api/admin/announcements/image — image envoyée sur Cloudinary, l'adresse est renvoyée pour le formulaire
router.post('/announcements/image', receiveImage, async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: 'Choisissez une image JPG, PNG ou WebP.' });
  if (!process.env.CLOUDINARY_CLOUD_NAME) {
    return res.status(503).json({ success: false, message: 'Cloudinary n\'est pas configuré sur le serveur.' });
  }
  try {
    return res.json({ success: true, url: await storeImage(req.file.buffer, { folder: 'announcements', maxSide: 1200 }) });
  } catch (err) {
    console.error('❌ Image d\'annonce, Cloudinary:', err.message, err.http_code || '');
    const badFile = err.http_code === 400;
    return res.status(badFile ? 400 : 502).json({
      success: false,
      message: badFile ? 'Ce fichier n\'est pas une image valide.' : 'Envoi de l\'image impossible. Réessayez dans un instant.',
    });
  }
});

router.post('/announcements', async (req, res) => {
  const created = await announcements.create(req.body, req.user._id);
  await logAdmin(req, 'ANNOUNCEMENT_CREATE', summary(created));
  res.status(201).json({ success: true, data: created });
});

router.patch('/announcements/:id', async (req, res) => {
  const { announcement, contentChanged } = await announcements.update(req.params.id, req.body, req.user._id);
  await logAdmin(req, 'ANNOUNCEMENT_UPDATE', { ...summary(announcement), contentChanged });
  res.json({ success: true, data: announcement, meta: { contentChanged } });
});

router.delete('/announcements/:id', async (req, res) => {
  const removed = await announcements.remove(req.params.id);
  await logAdmin(req, 'ANNOUNCEMENT_DELETE', summary(removed));
  res.json({ success: true });
});

module.exports = router;
