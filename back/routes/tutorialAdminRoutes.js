'use strict';
const express  = require('express');
const router   = express.Router();
const mongoose = require('mongoose');

const Tutorial    = require('../models/Tutorial');
const ActivityLog = require('../models/ActivityLog');
const { protect, admin } = require('../middleware/authMiddleware');
const { extractYoutubeId } = require('../utils/youtube');
const { receiveImage, storeImage } = require('../utils/imageUpload');

// Appliqué au routeur entier : aucune route ci-dessous ne peut être ajoutée sans protection.
router.use(protect, admin);

const FIELDS = ['title', 'description', 'category', 'topic', 'thumbnailUrl', 'order', 'isPublished'];
const BAD_LINK = 'Lien YouTube non reconnu. Collez le lien d\'une vidéo, par exemple https://youtu.be/…';

const logAction = (req, action, tutorial) =>
  ActivityLog.create({
    userId:    req.user._id,
    userEmail: req.user.email,
    userName:  req.user.name,
    action,
    category:  'admin',
    status:    'success',
    ip:        req.ip || '',
    userAgent: req.headers['user-agent'] || '',
    details:   { tutorialId: tutorial._id, title: tutorial.title, isPublished: tutorial.isPublished },
  }).catch(() => {});

// Ne retient que les champs autorisés et remplace le lien par l'identifiant de la vidéo.
const readFields = (body = {}) => {
  const fields = {};
  for (const key of FIELDS) {
    if (body[key] !== undefined) fields[key] = body[key];
  }
  if (body.youtubeUrl !== undefined) fields.youtubeId = extractYoutubeId(body.youtubeUrl);
  return fields;
};

const sendError = (res, err) => {
  if (err.name === 'ValidationError') {
    const first = Object.values(err.errors)[0];
    const message = first.name === 'CastError' ? `Valeur invalide pour le champ « ${first.path} ».` : first.message;
    return res.status(400).json({ success: false, message });
  }
  console.error('❌ Erreur tutoriels:', err.message);
  return res.status(500).json({ success: false, message: 'Erreur serveur.' });
};

router.param('id', (req, res, next, id) => {
  if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: 'ID invalide.' });
  next();
});

// GET /api/admin/tutorials — brouillons compris
router.get('/', async (req, res) => {
  try {
    const tutorials = await Tutorial.find().sort({ order: 1, createdAt: -1 }).lean();
    res.json({ success: true, data: tutorials });
  } catch (err) {
    sendError(res, err);
  }
});

// POST /api/admin/tutorials/thumbnail — envoie l'image sur Cloudinary et renvoie son adresse
router.post('/thumbnail', receiveImage, async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: 'Choisissez une image JPG, PNG ou WebP.' });
  if (!process.env.CLOUDINARY_CLOUD_NAME) {
    return res.status(503).json({ success: false, message: 'Cloudinary n\'est pas configuré sur le serveur.' });
  }
  try {
    res.json({ success: true, url: await storeImage(req.file.buffer, { folder: 'tutorials', maxSide: 1200 }) });
  } catch (err) {
    console.error('❌ Miniature tutoriel, Cloudinary:', err.message, err.http_code || '');
    // 400 : Cloudinary a refusé le fichier lui-même. Tout le reste (clé, réseau, quota) ne regarde pas le navigateur.
    const badFile = err.http_code === 400;
    res.status(badFile ? 400 : 502).json({
      success: false,
      message: badFile ? 'Ce fichier n\'est pas une image valide.' : 'Envoi de l\'image impossible. Réessayez dans un instant.',
    });
  }
});

// POST /api/admin/tutorials
router.post('/', async (req, res) => {
  try {
    const fields = readFields(req.body);
    if (fields.youtubeId === null) return res.status(400).json({ success: false, message: BAD_LINK });
    const tutorial = await Tutorial.create(fields);
    logAction(req, 'TUTORIAL_CREATE', tutorial);
    res.status(201).json({ success: true, data: tutorial });
  } catch (err) {
    sendError(res, err);
  }
});

// PATCH /api/admin/tutorials/:id — modification partielle, y compris publier / dépublier
router.patch('/:id', async (req, res) => {
  try {
    const fields = readFields(req.body);
    if (fields.youtubeId === null) return res.status(400).json({ success: false, message: BAD_LINK });
    const tutorial = await Tutorial.findById(req.params.id);
    if (!tutorial) return res.status(404).json({ success: false, message: 'Tutoriel introuvable.' });
    tutorial.set(fields);
    await tutorial.save();
    logAction(req, 'TUTORIAL_UPDATE', tutorial);
    res.json({ success: true, data: tutorial });
  } catch (err) {
    sendError(res, err);
  }
});

// DELETE /api/admin/tutorials/:id
router.delete('/:id', async (req, res) => {
  try {
    const tutorial = await Tutorial.findByIdAndDelete(req.params.id);
    if (!tutorial) return res.status(404).json({ success: false, message: 'Tutoriel introuvable.' });
    logAction(req, 'TUTORIAL_DELETE', tutorial);
    res.json({ success: true });
  } catch (err) {
    sendError(res, err);
  }
});

module.exports = router;
