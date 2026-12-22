'use strict';
// Commandes du client, et fiche d'une commande côté admin.
// Le métier est ailleurs : services/orders.js (achat), services/orderStatus.js (décision d'un admin).

const express = require('express');
const { protect, admin } = require('../middleware/authMiddleware');
const { requireIds, BadRequest } = require('../utils/input');
const { publicOrder, adminOrder } = require('../utils/publicOrder');
const { logAdmin } = require('../utils/activityLogger');
const computeExpiresAt = require('../utils/computeExpiresAt');
const { createOrder } = require('../services/orders');
const { changeOrderStatus } = require('../services/orderStatus');
const { noticeCreated } = require('../services/orderNotices');
const Order = require('../models/Order');

const router = express.Router();
requireIds(router, 'id');

const notFound = () => new BadRequest('Commande non trouvée', { status: 404 });

/** Commande du client, avec la date de fin quand le produit livré a une durée. */
function withExpiry(order) {
  const visible = publicOrder(order);
  const product = order.serviceId || order.catalogItemId;
  if (order.status === 'Terminé' && product && product.licenseDuration) {
    const expiresAt = computeExpiresAt(order.completedAt || order.providerTerminalAt || order.createdAt, product.licenseDuration);
    if (expiresAt) visible.expiresAt = expiresAt;
  }
  return visible;
}

// GET /api/orders/my — commandes de la personne connectée
router.get('/my', protect, async (req, res) => {
  const orders = await Order.find({ userId: req.user._id })
    .populate('serviceId', 'name category price deliveryTime fieldsRequired licenseDuration')
    .populate('catalogItemId', 'licenseDuration')
    .sort({ createdAt: -1 });
  res.json({ success: true, count: orders.length, data: orders.map(withExpiry) });
});

const adminView = (id) => Order.findById(id)
  .populate('userId', 'name email balance role createdAt isActive employeeCode')
  .populate('serviceId', 'name category price deliveryTime fieldsRequired description');

// GET /api/orders/admin/:id — fiche complète (admin)
router.get('/admin/:id', protect, admin, async (req, res) => {
  const order = await adminView(req.params.id);
  if (!order) throw notFound();
  res.json({ success: true, data: adminOrder(order, { open: true }) });
});

// PUT /api/orders/admin/:id — statut, livraison, note (admin)
router.put('/admin/:id', protect, admin, async (req, res) => {
  const { status, confirm, deliveryData, adminNotes } = req.body;
  const { refundedAmount } = await changeOrderStatus(req.params.id, { status, confirm, deliveryData, adminNotes, adminId: req.user._id });
  if (status) await logAdmin(req, 'ADMIN_ORDER_STATUS', { orderId: req.params.id, status, refundedAmount });
  res.json({ success: true, refundedAmount, data: adminOrder(await adminView(req.params.id), { open: true }) });
});

// GET /api/orders/:id — une commande, pour son propriétaire ou un admin
router.get('/:id', protect, async (req, res) => {
  const order = await Order.findById(req.params.id)
    .populate('serviceId', 'name category price fieldsRequired licenseDuration')
    .populate('catalogItemId', 'licenseDuration');
  if (!order) throw notFound();
  if (String(order.userId) !== req.user.id && req.user.role !== 'admin') throw new BadRequest('Accès non autorisé', { status: 403 });
  res.json({ success: true, data: withExpiry(order) });
});

// POST /api/orders — passer une commande
router.post('/', protect, async (req, res) => {
  const { serviceId, catalogItemId, userSubmittedData, quantity, idempotencyKey, expectedUnitPrice } = req.body;
  const { order, duplicate, balance } = await createOrder({ userId: req.user._id, serviceId, catalogItemId, userSubmittedData, quantity, idempotencyKey, expectedUnitPrice });
  if (!duplicate) await noticeCreated(order);
  res.status(duplicate ? 200 : 201).json({
    success: true,
    ...(duplicate ? { duplicate: true } : {}),
    data: publicOrder(order),
    order: { _id: order._id, transactionId: order.transactionId, serviceName: order.serviceDetails.name, servicePrice: order.amount, status: order.status },
    newBalance: balance,
  });
});

module.exports = router;
