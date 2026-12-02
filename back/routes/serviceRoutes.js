// back/routes/serviceRoutes.js
const express = require('express');
const router = express.Router();
const {
  getServices,
  getServiceById,
  createService,
  updateService,
  deleteService,
  getUserFieldsForCategory
} = require('../controllers/serviceController');

const { protect, admin } = require('../middleware/authMiddleware');
const Order   = require('../models/Order');
const User    = require('../models/User');
const Service = require('../models/Service');

/**
 * Routes PUBLIQUES - Consultation des services
 */

// GET /api/services - Tous les services (avec filtre par category)
router.get('/', getServices);

// GET /api/services/stats — Statistiques publiques (homepage)
router.get('/stats', async (req, res) => {
  try {
    const [totalOrders, completedOrders, totalUsers, totalServices] = await Promise.all([
      Order.countDocuments(),
      Order.countDocuments({ status: 'Terminé' }),
      User.countDocuments(),
      Service.countDocuments({ isActive: { $ne: false } }),
    ]);

    const successRate = totalOrders > 0
      ? Math.round((completedOrders / totalOrders) * 1000) / 10
      : null;

    res.json({ success: true, data: { totalOrders, completedOrders, totalUsers, totalServices, successRate } });
  } catch (err) {
    console.error('[PUBLIC STATS]', err.message);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// GET /api/services/popular — Top 8 services les plus commandés (doit être AVANT /:id)
router.get('/popular', async (req, res) => {
  try {
    const popular = await Order.aggregate([
      { $match: { serviceId: { $ne: null } } },
      { $group: { _id: '$serviceId', orderCount: { $sum: 1 } } },
      { $sort: { orderCount: -1 } },
      { $limit: 8 },
      { $lookup: { from: 'services', localField: '_id', foreignField: '_id', as: 'service' } },
      { $unwind: '$service' },
      { $project: {
        _id:         '$service._id',
        name:        '$service.name',
        price:       '$service.price',
        category:    '$service.category',
        description: '$service.description',
        image:       '$service.image',
        orderCount:  1,
      }},
    ]);
    res.json({ success: true, services: popular });
  } catch (err) {
    console.error('[POPULAR SERVICES]', err.message);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// GET /api/services/:id - Détail d'un service
router.get('/:id', getServiceById);

// GET /api/services/category/:category/user-fields - Champs utilisateur pour une catégorie
router.get('/category/:category/user-fields', getUserFieldsForCategory);

/**
 * Routes ADMIN - Gestion des services
 */

// POST /api/admin/services - Créer un service
router.post('/', protect, admin, createService);

// PUT /api/admin/services/:id - Modifier un service
router.put('/:id', protect, admin, updateService);

// DELETE /api/admin/services/:id - Désactiver un service
router.delete('/:id', protect, admin, deleteService);

module.exports = router;