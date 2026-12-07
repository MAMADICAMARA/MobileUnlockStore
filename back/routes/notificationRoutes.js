// backend/routes/notificationRoutes.js
const express = require('express');
const router = express.Router();
// Importer les middlewares depuis authMiddleware.js et garder les noms attendus
const { protect: authenticate, admin: authorizeAdmin } = require('../middleware/authMiddleware');
const Notification = require('../models/Notification');

// GET /api/notifications/me - Notifications de l'utilisateur connecté
// ?limit=5 → aperçu cloche | ?page=N → pagination page complète
router.get('/me', authenticate, async (req, res) => {
  try {
    const limit   = Math.min(parseInt(req.query.limit)  || 50, 100);
    const page    = Math.max(parseInt(req.query.page)   || 1, 1);
    const skip    = (page - 1) * limit;
    const userId  = req.user.id || req.user._id;

    const [notifications, total] = await Promise.all([
      Notification.find({ userId }).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Notification.countDocuments({ userId }),
    ]);

    res.json({
      success: true,
      data: notifications,
      total,
      unread: await Notification.countDocuments({ userId, isRead: false }),
      page,
      pages: Math.ceil(total / limit),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la récupération des notifications',
    });
  }
});

// GET /api/notifications/all - Toutes les notifications (admin, paginées)
router.get('/all', authenticate, authorizeAdmin, async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 50, 100);
    const page  = Math.max(parseInt(req.query.page)  || 1, 1);
    const skip  = (page - 1) * limit;

    const [notifications, total] = await Promise.all([
      Notification.find().populate('userId', 'name email').sort({ createdAt: -1 }).skip(skip).limit(limit),
      Notification.countDocuments(),
    ]);

    res.json({
      success: true,
      data: notifications,
      total,
      unread: await Notification.countDocuments({ isRead: false }),
      page,
      pages: Math.ceil(total / limit),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la récupération des notifications',
    });
  }
});

// PUT /api/notifications/mark-all-read - Marquer toutes comme lues (doit être AVANT /:id)
router.put('/mark-all-read', authenticate, async (req, res) => {
  try {
    const userId = req.user.id || req.user._id;
    await Notification.updateMany({ userId, isRead: false }, { $set: { isRead: true } });
    res.json({ success: true, message: 'Toutes les notifications marquées comme lues.' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Erreur lors du marquage.' });
  }
});

// PUT /api/notifications/:id/read - Marquer comme lu
router.put('/:id/read', authenticate, async (req, res) => {
  try {
    const notification = await Notification.findById(req.params.id);
    
    if (!notification) {
      return res.status(404).json({
        success: false,
        message: 'Notification non trouvée'
      });
    }
    
    // Vérifier que la notification appartient à l'utilisateur
    if (notification.userId.toString() !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Non autorisé'
      });
    }
    
    notification.isRead = true;
    await notification.save();
    
    res.json({
      success: true,
      message: 'Notification marquée comme lue'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Erreur lors du marquage de la notification'
    });
  }
});

// DELETE /api/notifications/:id - Supprimer une notification
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const notification = await Notification.findById(req.params.id);
    
    if (!notification) {
      return res.status(404).json({
        success: false,
        message: 'Notification non trouvée'
      });
    }
    
    // Vérifier que la notification appartient à l'utilisateur
    if (notification.userId.toString() !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Non autorisé'
      });
    }
    
    await notification.deleteOne();
    
    res.json({
      success: true,
      message: 'Notification supprimée'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la suppression de la notification'
    });
  }
});

module.exports = router;