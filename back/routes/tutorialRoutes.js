'use strict';
const express  = require('express');
const router   = express.Router();
const Tutorial = require('../models/Tutorial');
const SystemSettings = require('../models/SystemSettings');
const { BadRequest } = require('../utils/input');

// GET /api/tutorials — public : uniquement les tutoriels publiés, et seulement si l'administration affiche la rubrique
router.get('/', async (req, res) => {
  const settings = await SystemSettings.getSettings();
  if (!settings.tutorialsEnabled) throw new BadRequest('Les tutoriels sont actuellement indisponibles.', { status: 403, code: 'TUTORIALS_DISABLED' });
  try {
    const tutorials = await Tutorial.find({ isPublished: true })
      .sort({ order: 1, createdAt: -1 })
      .select('title description category topic youtubeId thumbnailUrl')
      .lean();
    res.json({ success: true, data: tutorials });
  } catch (err) {
    console.error('❌ Erreur tutoriels:', err.message);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

module.exports = router;
