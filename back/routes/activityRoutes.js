'use strict';
const express     = require('express');
const router      = express.Router();
const mongoose    = require('mongoose');
const ActivityLog = require('../models/ActivityLog');
const { protect, admin } = require('../middleware/authMiddleware');

// GET /api/activity/me — historique de l'utilisateur connecté
router.get('/me', protect, async (req, res) => {
  try {
    const userId = req.user.id || req.user._id;
    const page   = Math.max(1, parseInt(req.query.page)  || 1);
    const limit  = Math.min(50, parseInt(req.query.limit) || 20);
    const skip   = (page - 1) * limit;

    const [logs, total] = await Promise.all([
      ActivityLog.find({ userId })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      ActivityLog.countDocuments({ userId }),
    ]);

    res.json({ success: true, logs, total, page, pages: Math.ceil(total / limit) });
  } catch (err) {
    console.error('[ACTIVITY] /me error:', err.message);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// GET /api/activity — tous les logs (admin uniquement)
router.get('/', protect, admin, async (req, res) => {
  try {
    const page   = Math.max(1, parseInt(req.query.page)   || 1);
    const limit  = Math.min(100, parseInt(req.query.limit) || 30);
    const skip   = (page - 1) * limit;
    const filter = {};

    if (req.query.userId && mongoose.Types.ObjectId.isValid(req.query.userId)) {
      filter.userId = req.query.userId;
    }
    const VALID_CATEGORIES = ['auth', 'order', 'payment', 'account', 'admin', 'system'];
    const VALID_STATUSES   = ['success', 'failure', 'info'];
    if (req.query.category && VALID_CATEGORIES.includes(req.query.category)) filter.category = req.query.category;
    if (req.query.status   && VALID_STATUSES.includes(req.query.status))     filter.status   = req.query.status;
    if (req.query.action) {
      const escapeRE = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.action = { $regex: escapeRE(req.query.action), $options: 'i' };
    }
    if (req.query.startDate || req.query.endDate) {
      filter.createdAt = {};
      if (req.query.startDate) filter.createdAt.$gte = new Date(req.query.startDate);
      if (req.query.endDate)   filter.createdAt.$lte = new Date(req.query.endDate);
    }

    const [logs, total] = await Promise.all([
      ActivityLog.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      ActivityLog.countDocuments(filter),
    ]);

    res.json({ success: true, logs, total, page, pages: Math.ceil(total / limit) });
  } catch (err) {
    console.error('[ACTIVITY] / error:', err.message);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// GET /api/activity/system — logs système uniquement (admin)
router.get('/system', protect, admin, async (req, res) => {
  try {
    const page  = Math.max(1, parseInt(req.query.page)   || 1);
    const limit = Math.min(100, parseInt(req.query.limit) || 30);
    const skip  = (page - 1) * limit;
    const filter = { category: 'system' };
    const VALID_STATUSES = ['success', 'failure', 'info'];

    if (req.query.status && VALID_STATUSES.includes(req.query.status)) filter.status = req.query.status;
    if (req.query.action) {
      const escapeRE = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.action = { $regex: escapeRE(req.query.action), $options: 'i' };
    }
    if (req.query.startDate || req.query.endDate) {
      filter.createdAt = {};
      if (req.query.startDate) filter.createdAt.$gte = new Date(req.query.startDate);
      if (req.query.endDate)   filter.createdAt.$lte = new Date(new Date(req.query.endDate).setHours(23, 59, 59, 999));
    }

    const [logs, total] = await Promise.all([
      ActivityLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      ActivityLog.countDocuments(filter),
    ]);

    // Résumé compteurs
    const [errors, starts, maintenances] = await Promise.all([
      ActivityLog.countDocuments({ category: 'system', action: 'SERVER_ERROR' }),
      ActivityLog.countDocuments({ category: 'system', action: 'SERVER_START' }),
      ActivityLog.countDocuments({ category: 'system', action: { $in: ['MAINTENANCE_ON', 'MAINTENANCE_OFF'] } }),
    ]);

    res.json({ success: true, logs, total, page, pages: Math.ceil(total / limit), summary: { errors, starts, maintenances } });
  } catch (err) {
    console.error('[ACTIVITY] /system error:', err.message);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// GET /api/activity/provider-logs — appels API fournisseurs (admin)
router.get('/provider-logs', protect, admin, async (req, res) => {
  try {
    const ProviderRequestLog = require('../models/ProviderRequestLog');
    const page  = Math.max(1, parseInt(req.query.page)   || 1);
    const limit = Math.min(100, parseInt(req.query.limit) || 30);
    const skip  = (page - 1) * limit;
    const filter = {};

    if (req.query.providerId && mongoose.Types.ObjectId.isValid(req.query.providerId)) {
      filter.providerId = req.query.providerId;
    }
    if (req.query.httpStatus) filter.httpStatus = parseInt(req.query.httpStatus);
    if (req.query.purpose)    filter.purpose    = req.query.purpose;
    if (req.query.startDate || req.query.endDate) {
      filter.at = {};
      if (req.query.startDate) filter.at.$gte = new Date(req.query.startDate);
      if (req.query.endDate)   filter.at.$lte = new Date(new Date(req.query.endDate).setHours(23, 59, 59, 999));
    }

    const [logs, total] = await Promise.all([
      ProviderRequestLog.find(filter)
        .populate('providerId', 'name')
        .populate('orderId', 'orderRef')
        .sort({ at: -1 }).skip(skip).limit(limit).lean(),
      ProviderRequestLog.countDocuments(filter),
    ]);

    // Stats rapides : taux d'erreur 24h
    const since24h = new Date(Date.now() - 24 * 3600 * 1000);
    const [total24h, errors24h] = await Promise.all([
      ProviderRequestLog.countDocuments({ at: { $gte: since24h } }),
      ProviderRequestLog.countDocuments({ at: { $gte: since24h }, httpStatus: { $gte: 400 } }),
    ]);

    res.json({
      success: true, logs, total, page, pages: Math.ceil(total / limit),
      stats24h: { total: total24h, errors: errors24h, errorRate: total24h ? Math.round(errors24h / total24h * 100) : 0 },
    });
  } catch (err) {
    console.error('[ACTIVITY] /provider-logs error:', err.message);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// GET /api/activity/user/:userId — logs d'un utilisateur précis (admin)
router.get('/user/:userId', protect, admin, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.userId)) {
      return res.status(400).json({ success: false, message: 'userId invalide.' });
    }
    const page  = Math.max(1, parseInt(req.query.page)   || 1);
    const limit = Math.min(100, parseInt(req.query.limit) || 30);
    const skip  = (page - 1) * limit;

    const [logs, total] = await Promise.all([
      ActivityLog.find({ userId: req.params.userId })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      ActivityLog.countDocuments({ userId: req.params.userId }),
    ]);

    res.json({ success: true, logs, total, page, pages: Math.ceil(total / limit) });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

module.exports = router;
