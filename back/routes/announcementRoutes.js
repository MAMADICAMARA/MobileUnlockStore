'use strict';
// Annonces côté client (montées sur /api/announcements) : réservées aux clients connectés.
const express = require('express');
const { protect } = require('../middleware/authMiddleware');
const { BadRequest, requireIds } = require('../utils/input');
const announcements = require('../services/announcements');

const router = express.Router();
router.use(protect);
requireIds(router, 'id');

const isClient = (req) => req.user && req.user.role === 'client';

// GET /api/announcements/current — l'annonce à afficher, ou null (admin, employé, rien en cours, déjà fermée)
router.get('/current', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: isClient(req) ? await announcements.currentFor(req.user._id) : null });
});

// POST /api/announcements/:id/dismiss { revision } — le client ferme l'annonce
router.post('/:id/dismiss', async (req, res) => {
  if (!isClient(req)) throw new BadRequest('Réservé aux clients.', { status: 403 });
  await announcements.dismiss(req.user._id, req.params.id, (req.body || {}).revision);
  res.json({ success: true });
});

module.exports = router;
