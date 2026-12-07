'use strict';
const express  = require('express');
const router   = express.Router();
const mongoose = require('mongoose');

const ForumCategory = require('../models/ForumCategory');
const ForumThread   = require('../models/ForumThread');
const ForumReply    = require('../models/ForumReply');
const { protect }   = require('../middleware/authMiddleware');

// ─── Helpers ──────────────────────────────────────────────────────────────────

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const threadProjection = {
  _id: 1, title: 1, category: 1, author: 1,
  isPinned: 1, isClosed: 1, replyCount: 1, lastReplyAt: 1, createdAt: 1,
};

// ─── GET /api/forum/categories ────────────────────────────────────────────────
// Liste des catégories actives, triées par order
router.get('/categories', async (req, res) => {
  try {
    const categories = await ForumCategory.find({ isActive: true }).sort({ order: 1 }).lean();

    // Compter les fils non supprimés par catégorie en une seule agrégation
    const counts = await ForumThread.aggregate([
      { $match: { isDeleted: false } },
      { $group: { _id: '$category', threadCount: { $sum: 1 } } },
    ]);
    const countMap = Object.fromEntries(counts.map(c => [String(c._id), c.threadCount]));

    const data = categories.map(cat => ({
      ...cat,
      threadCount: countMap[String(cat._id)] || 0,
    }));

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ─── GET /api/forum/categories/:slug/threads ──────────────────────────────────
// Fils d'une catégorie, paginés, épinglés en tête
router.get('/categories/:slug/threads', async (req, res) => {
  try {
    const category = await ForumCategory.findOne({ slug: req.params.slug, isActive: true }).lean();
    if (!category) return res.status(404).json({ success: false, message: 'Catégorie introuvable.' });

    const page  = Math.max(1, parseInt(req.query.page)  || 1);
    const limit = Math.min(50, parseInt(req.query.limit) || 20);
    const skip  = (page - 1) * limit;

    const filter = { category: category._id, isDeleted: false };

    const [threads, total] = await Promise.all([
      ForumThread.find(filter, threadProjection)
        .sort({ isPinned: -1, lastReplyAt: -1, createdAt: -1 })
        .skip(skip).limit(limit)
        .populate('author', 'name role')
        .lean(),
      ForumThread.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: { category, threads, pagination: { total, page, pages: Math.ceil(total / limit), limit } },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ─── GET /api/forum/threads/:id ───────────────────────────────────────────────
// Détail d'un fil + ses réponses paginées
router.get('/threads/:id', async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ success: false, message: 'ID invalide.' });

    const thread = await ForumThread.findOne({ _id: req.params.id, isDeleted: false })
      .populate('author', 'name role createdAt')
      .populate('category', 'name slug')
      .lean();

    if (!thread) return res.status(404).json({ success: false, message: 'Discussion introuvable.' });

    const page  = Math.max(1, parseInt(req.query.page)  || 1);
    const limit = Math.min(50, parseInt(req.query.limit) || 20);
    const skip  = (page - 1) * limit;

    const replyFilter = { thread: thread._id, isDeleted: false };

    const [replies, totalReplies] = await Promise.all([
      ForumReply.find(replyFilter)
        .sort({ createdAt: 1 })
        .skip(skip).limit(limit)
        .populate('author', 'name role')
        .lean(),
      ForumReply.countDocuments(replyFilter),
    ]);

    res.json({
      success: true,
      data: {
        thread,
        replies,
        pagination: { total: totalReplies, page, pages: Math.ceil(totalReplies / limit), limit },
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ─── POST /api/forum/threads ──────────────────────────────────────────────────
// Créer un fil — authentification requise
router.post('/threads', protect, async (req, res) => {
  try {
    const { title, body, categoryId } = req.body;

    if (!title?.trim() || !body?.trim() || !categoryId) {
      return res.status(400).json({ success: false, message: 'Titre, contenu et catégorie sont requis.' });
    }
    if (!isValidId(categoryId)) {
      return res.status(400).json({ success: false, message: 'Catégorie invalide.' });
    }

    const category = await ForumCategory.findOne({ _id: categoryId, isActive: true }).lean();
    if (!category) return res.status(404).json({ success: false, message: 'Catégorie introuvable.' });

    const thread = await ForumThread.create({
      title:    title.trim(),
      body:     body.trim(),
      category: categoryId,
      author:   req.user._id,
    });

    await thread.populate('author', 'name role');
    await thread.populate('category', 'name slug');

    res.status(201).json({ success: true, data: thread });
  } catch (err) {
    if (err.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: Object.values(err.errors)[0].message });
    }
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ─── POST /api/forum/threads/:id/replies ─────────────────────────────────────
// Répondre à un fil — authentification requise
router.post('/threads/:id/replies', protect, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ success: false, message: 'ID invalide.' });

    const { body } = req.body;
    if (!body?.trim()) return res.status(400).json({ success: false, message: 'Le contenu est requis.' });

    const thread = await ForumThread.findOne({ _id: req.params.id, isDeleted: false });
    if (!thread) return res.status(404).json({ success: false, message: 'Discussion introuvable.' });
    if (thread.isClosed) return res.status(403).json({ success: false, message: 'Cette discussion est fermée.' });

    const reply = await ForumReply.create({
      body:   body.trim(),
      thread: thread._id,
      author: req.user._id,
    });

    // Mettre à jour les compteurs du fil
    await ForumThread.findByIdAndUpdate(thread._id, {
      $inc: { replyCount: 1 },
      $set: { lastReplyAt: new Date() },
    });

    await reply.populate('author', 'name role');

    res.status(201).json({ success: true, data: reply });
  } catch (err) {
    if (err.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: Object.values(err.errors)[0].message });
    }
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

module.exports = router;
