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
const Order               = require('../models/Order');
const User                = require('../models/User');
const Service             = require('../models/Service');
const ProviderCatalogItem = require('../models/ProviderCatalogItem');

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

// GET /api/services/popular — Top 8 les plus commandés (services + catalogue, tout depuis la DB)
router.get('/popular', async (req, res) => {
  try {
    const [fromServices, fromCatalog] = await Promise.all([
      Order.aggregate([
        { $match: { serviceId: { $ne: null } } },
        { $group: { _id: '$serviceId', orderCount: { $sum: 1 } } },
        { $sort: { orderCount: -1 } },
        { $limit: 50 },
        { $lookup: { from: 'services', localField: '_id', foreignField: '_id', as: 's' } },
        { $unwind: '$s' },
        { $match: { 's.isActive': { $ne: false } } },
        { $limit: 20 },
        { $project: { _id: '$s._id', name: '$s.name', price: '$s.price', category: '$s.category', description: '$s.description', imageUrl: '$s.image', orderCount: 1 } },
      ]),
      Order.aggregate([
        { $match: { catalogItemId: { $ne: null } } },
        { $group: { _id: '$catalogItemId', orderCount: { $sum: 1 } } },
        { $sort: { orderCount: -1 } },
        { $limit: 100 },
        { $lookup: { from: 'providercatalogitems', localField: '_id', foreignField: '_id', as: 'c' } },
        { $unwind: '$c' },
        { $match: { 'c.removedAt': null, 'c.available': true, 'c.isPublished': true } },
        { $limit: 20 },
        { $project: { _id: '$c._id', name: '$c.name', price: '$c.sellingPrice', category: '$c.category', description: '$c.description', imageUrl: '$c.imageUrl', orderCount: 1 } },
      ]),
    ]);

    const popular = [...fromServices, ...fromCatalog]
      .sort((a, b) => b.orderCount - a.orderCount)
      .slice(0, 8);

    res.json({ success: true, services: popular });
  } catch (err) {
    console.error('[POPULAR SERVICES]', err.message);
    res.status(500).json({ success: false, message: 'Erreur serveur.' });
  }
});

// GET /api/services/recent — 20 ajouts récents (services + catalogue, tout depuis la DB)
router.get('/recent', async (req, res) => {
  try {
    const [services, catalog] = await Promise.all([
      Service.find({ isActive: { $ne: false } }).sort({ createdAt: -1 }).limit(20).lean(),
      ProviderCatalogItem.find({ removedAt: null, available: true, isPublished: true }).sort({ createdAt: -1 }).limit(20).lean(),
    ]);

    const normalize = (arr) => arr.map((i) => ({
      _id:         i._id,
      name:        i.name,
      price:       i.sellingPrice ?? i.price,
      category:    i.category,
      description: i.description,
      imageUrl:    i.imageUrl || i.image || null,
      createdAt:   i.createdAt,
    }));

    const recent = [...normalize(services), ...normalize(catalog)]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 20);

    res.json({ success: true, services: recent });
  } catch (err) {
    console.error('[RECENT SERVICES]', err.message);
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