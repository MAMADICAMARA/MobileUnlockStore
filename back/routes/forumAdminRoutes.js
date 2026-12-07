'use strict';
const express  = require('express');
const router   = express.Router();
const mongoose = require('mongoose');

const ForumCategory = require('../models/ForumCategory');
const ForumThread   = require('../models/ForumThread');
const ForumReply    = require('../models/ForumReply');
const ActivityLog   = require('../models/ActivityLog');
const { protect, admin } = require('../middleware/authMiddleware');

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const logAction = (req, action, details = {}) =>
  ActivityLog.create({
    userId:    req.user._id,
    userEmail: req.user.email,
    userName:  req.user.name,
    action,
    category: 'admin',
    status:   'success',
    ip:       req.ip || '',
    userAgent: req.headers['user-agent'] || '',
    details,
  }).catch(() => {});

// ─── POST /api/admin/forum/categories ────────────────────────────────────────
// Créer une catégorie
router.post('/categories', protect, admin, async (req, res) => {
  try {
    const { name, description, icon, order } = req.body;
    if (!name?.trim()) return res.status(400).json({ success: false, message: 'Le nom est requis.' });

    // Générer le slug depuis le nom
    const slug = name.trim()
      .toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    const existing = await ForumCategory.findOne({ slug });
    if (existing) return res.status(409).json({ success: false, message: 'Une catégorie avec ce nom existe déjà.' });

    const category = await ForumCategory.create({
      name: name.trim(),
      slug,
      description: description?.trim() || '',
      icon: icon || 'MessageSquare',
      order: typeof order === 'number' ? order : 0,
    });

    logAction(req, 'FORUM_CATEGORY_CREATE', { categoryId: category._id, name: category.name });
    res.status(201).json({ success: true, data: category });
  } catch (err) {
    if (err.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: Object.values(err.errors)[0].message });
    }
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ─── PATCH /api/admin/forum/categories/:id ────────────────────────────────────
// Modifier une catégorie (nom, description, icon, order, isActive)
router.patch('/categories/:id', protect, admin, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ success: false, message: 'ID invalide.' });

    const allowed = ['name', 'description', 'icon', 'order', 'isActive'];
    const updates = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    }

    const category = await ForumCategory.findByIdAndUpdate(req.params.id, { $set: updates }, { new: true, runValidators: true });
    if (!category) return res.status(404).json({ success: false, message: 'Catégorie introuvable.' });

    logAction(req, 'FORUM_CATEGORY_UPDATE', { categoryId: category._id, updates });
    res.json({ success: true, data: category });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ─── PATCH /api/admin/forum/threads/:id/pin ───────────────────────────────────
// Épingler / désépingler un fil
router.patch('/threads/:id/pin', protect, admin, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ success: false, message: 'ID invalide.' });

    const thread = await ForumThread.findOne({ _id: req.params.id, isDeleted: false });
    if (!thread) return res.status(404).json({ success: false, message: 'Discussion introuvable.' });

    thread.isPinned = !thread.isPinned;
    await thread.save();

    logAction(req, thread.isPinned ? 'FORUM_THREAD_PIN' : 'FORUM_THREAD_UNPIN', { threadId: thread._id, title: thread.title });
    res.json({ success: true, data: { _id: thread._id, isPinned: thread.isPinned } });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ─── PATCH /api/admin/forum/threads/:id/close ─────────────────────────────────
// Fermer / rouvrir un fil
router.patch('/threads/:id/close', protect, admin, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ success: false, message: 'ID invalide.' });

    const thread = await ForumThread.findOne({ _id: req.params.id, isDeleted: false });
    if (!thread) return res.status(404).json({ success: false, message: 'Discussion introuvable.' });

    thread.isClosed = !thread.isClosed;
    await thread.save();

    logAction(req, thread.isClosed ? 'FORUM_THREAD_CLOSE' : 'FORUM_THREAD_REOPEN', { threadId: thread._id, title: thread.title });
    res.json({ success: true, data: { _id: thread._id, isClosed: thread.isClosed } });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ─── DELETE /api/admin/forum/threads/:id ──────────────────────────────────────
// Soft-delete d'un fil (et ses réponses)
router.delete('/threads/:id', protect, admin, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ success: false, message: 'ID invalide.' });

    const thread = await ForumThread.findByIdAndUpdate(
      req.params.id,
      { $set: { isDeleted: true } },
      { new: true }
    );
    if (!thread) return res.status(404).json({ success: false, message: 'Discussion introuvable.' });

    // Soft-delete toutes les réponses du fil
    await ForumReply.updateMany({ thread: thread._id }, { $set: { isDeleted: true } });

    logAction(req, 'FORUM_THREAD_DELETE', { threadId: thread._id, title: thread.title });
    res.json({ success: true, message: 'Discussion supprimée.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ─── DELETE /api/admin/forum/replies/:id ──────────────────────────────────────
// Soft-delete d'une réponse
router.delete('/replies/:id', protect, admin, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ success: false, message: 'ID invalide.' });

    const reply = await ForumReply.findByIdAndUpdate(
      req.params.id,
      { $set: { isDeleted: true } },
      { new: true }
    );
    if (!reply) return res.status(404).json({ success: false, message: 'Réponse introuvable.' });

    // Décrémenter le compteur du fil
    await ForumThread.findByIdAndUpdate(reply.thread, { $inc: { replyCount: -1 } });

    logAction(req, 'FORUM_REPLY_DELETE', { replyId: reply._id, threadId: reply.thread });
    res.json({ success: true, message: 'Réponse supprimée.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// ─── GET /api/admin/forum/threads ─────────────────────────────────────────────
// Liste tous les fils (y compris supprimés) pour la page modération
router.get('/threads', protect, admin, async (req, res) => {
  try {
    const page      = Math.max(1, parseInt(req.query.page)  || 1);
    const limit     = Math.min(50, parseInt(req.query.limit) || 20);
    const skip      = (page - 1) * limit;
    const deleted   = req.query.deleted === 'true';
    const filter    = deleted ? { isDeleted: true } : {};

    const [threads, total] = await Promise.all([
      ForumThread.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip).limit(limit)
        .populate('author', 'name email')
        .populate('category', 'name slug')
        .lean(),
      ForumThread.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: { threads, pagination: { total, page, pages: Math.ceil(total / limit), limit } },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

module.exports = router;
