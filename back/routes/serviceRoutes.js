'use strict';
// Catalogue public des services manuels, et blocs de la page d'accueil.
// La gestion des services est réservée aux admins : routes/admin/services.js.

const express = require('express');
const Order = require('../models/Order');
const User = require('../models/User');
const Service = require('../models/Service');
const { CATEGORIES, ON_SALE_SERVICE, publicService, productCards } = require('../services/catalogView');
const { BadRequest, pageOf, requireIds } = require('../utils/input');

const router = express.Router();
requireIds(router, 'id');

router.get('/', async (req, res) => {
  const { category } = req.query;
  if (category && !CATEGORIES.includes(category)) throw new BadRequest(`La catégorie doit être l'une des suivantes : ${CATEGORIES.join(', ')}`);
  const { page, limit, skip } = pageOf(req.query, { limit: 1000, max: 1000 });
  const filter = { ...ON_SALE_SERVICE, ...(category ? { category } : {}) };
  const [services, total] = await Promise.all([
    Service.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Service.countDocuments(filter),
  ]);
  res.json({ success: true, count: services.length, total, page, totalPages: Math.ceil(total / limit), data: services.map(publicService) });
});

router.get('/stats', async (req, res) => {
  const [totalOrders, completedOrders, totalUsers, totalServices] = await Promise.all([
    Order.countDocuments(), Order.countDocuments({ status: 'Terminé' }), User.countDocuments(), Service.countDocuments(ON_SALE_SERVICE),
  ]);
  const successRate = totalOrders > 0 ? Math.round((completedOrders / totalOrders) * 1000) / 10 : null;
  res.json({ success: true, data: { totalOrders, completedOrders, totalUsers, totalServices, successRate } });
});

const mostOrdered = (field) => Order.aggregate([
  { $match: { [field]: { $ne: null } } },
  { $group: { _id: `$${field}`, orderCount: { $sum: 1 } } },
  { $sort: { orderCount: -1 } },
  { $limit: 100 },
]);

router.get('/popular', async (req, res) => {
  const ranking = (await Promise.all([mostOrdered('serviceId'), mostOrdered('catalogItemId')])).flat();
  const counts = new Map(ranking.map((row) => [String(row._id), row.orderCount]));
  const services = (await productCards({ ids: ranking.map((row) => row._id) }))
    .map((product) => ({ ...product, orderCount: counts.get(String(product._id)) }))
    .sort((a, b) => b.orderCount - a.orderCount)
    .slice(0, 8);
  res.json({ success: true, services });
});

router.get('/recent', async (req, res) => {
  const services = (await productCards({ limit: 20 })).sort((a, b) => b.createdAt - a.createdAt).slice(0, 20);
  res.json({ success: true, services });
});

router.get('/:id', async (req, res) => {
  const service = await Service.findOne({ _id: req.params.id, ...ON_SALE_SERVICE }).lean();
  if (!service) throw new BadRequest('Service non trouvé', { status: 404 });
  res.json({ success: true, data: publicService(service) });
});

module.exports = router;
