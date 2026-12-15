'use strict';
const express  = require('express');
const router   = express.Router();
const Tutorial = require('../models/Tutorial');

// GET /api/tutorials — public : uniquement les tutoriels publiés
router.get('/', async (req, res) => {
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
