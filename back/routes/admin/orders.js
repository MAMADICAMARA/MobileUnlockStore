'use strict';
// Commandes : liste filtrée par le serveur, recherche, décision de statut, remboursement de litige.

const express = require('express');
const Order = require('../../models/Order');
const User = require('../../models/User');
const { changeOrderStatus } = require('../../services/orderStatus');
const { refundOrder } = require('../../services/refunds');
const { LOCAL_STATUS, LOCAL_ACTIVE_STATUSES } = require('../../services/providers/core/states');
const { adminOrder } = require('../../utils/publicOrder');
const { logAdmin } = require('../../utils/activityLogger');
const { BadRequest, isId, text, oneOf, searchPattern, pageOf, requireIds } = require('../../utils/input');

const router = express.Router();
requireIds(router, 'id');

const STATUSES = Object.freeze(Object.values(LOCAL_STATUS));
const CATEGORIES = Object.freeze(['IMEI', 'Server', 'Rental', 'Credit']);
const SORTS = Object.freeze({ date: 'createdAt', price: 'amount', service: 'serviceDetails.name' });
const MAX_CLIENTS = 500;

const notFound = () => new BadRequest('Commande non trouvée', { status: 404 });

const paidAmount = { $ifNull: ['$amount', { $ifNull: ['$serviceDetails.price', 0] }] };
const statusFilter = (status) => (status === LOCAL_STATUS.IN_PROGRESS ? { $in: LOCAL_ACTIVE_STATUSES } : status);

const withPeople = (query) => query
  .populate('userId', 'name email role balance isActive employeeCode createdAt')
  .populate('serviceId', 'name category price');

/** Un numéro saisi par le client, quel que soit le nom du champ chez le fournisseur (imei, IMEI, Serial…). */
const submittedValue = (value) => ({
  $expr: {
    $in: [value, {
      $map: {
        input: { $objectToArray: { $ifNull: ['$userSubmittedData', {}] } },
        in: { $convert: { input: '$$this.v', to: 'string', onError: '', onNull: '' } },
      },
    }],
  },
});

async function clientsMatching(pattern) {
  const users = await User.find({ $or: [{ name: pattern }, { email: pattern }] }).select('_id').limit(MAX_CLIENTS).lean();
  return users.map((u) => u._id);
}

async function readFilter(query) {
  const status = oneOf(query.status, STATUSES);
  const category = oneOf(query.category, CATEGORIES);
  const filter = {
    ...(status ? { status: statusFilter(status) } : {}),
    ...(category ? { 'serviceDetails.category': category } : {}),
    ...(isId(query.userId) ? { userId: query.userId } : {}),
  };
  const pattern = searchPattern(query.search);
  if (pattern) {
    const term = query.search.trim();
    filter.$or = [
      { userId: { $in: await clientsMatching(pattern) } },
      { 'serviceDetails.name': pattern },
      { transactionId: pattern },
      ...(isId(term) ? [{ _id: term }] : []),
      ...(/^\w{6,40}$/.test(term) ? [submittedValue(term)] : []),
    ];
  }
  return filter;
}

async function totalsOf(filter) {
  const rows = await Order.aggregate([
    { $match: Order.find(filter).cast(Order) },
    { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: paidAmount } } },
  ]);
  const sum = (statuses, field) => rows.filter((r) => statuses.includes(r._id)).reduce((n, r) => n + r[field], 0);
  return {
    total: rows.reduce((n, r) => n + r.count, 0),
    completed: sum([LOCAL_STATUS.DONE], 'count'),
    pending: sum(LOCAL_ACTIVE_STATUSES, 'count'),
    revenue: sum([LOCAL_STATUS.DONE], 'amount'),
  };
}

// GET /orders?page&limit&status&category&search&userId&sort=date|price|service&direction=asc|desc
router.get('/orders', async (req, res) => {
  const { skip, limit, describe } = pageOf(req.query);
  const filter = await readFilter(req.query);
  const field = SORTS[oneOf(req.query.sort, Object.keys(SORTS)) || 'date'];
  const direction = req.query.direction === 'asc' ? 1 : -1;
  const [orders, stats] = await Promise.all([
    withPeople(Order.find(filter)).sort({ [field]: direction, _id: -1 }).skip(skip).limit(limit).lean(),
    totalsOf(filter),
  ]);
  res.json({ success: true, count: orders.length, data: orders.map((o) => adminOrder(o)), pagination: describe(stats.total), stats });
});

// ─── Recherche ───────────────────────────────────────────────────────────────

const found = async (query) => (await withPeople(query).sort({ createdAt: -1 }).limit(200).lean()).map((o) => adminOrder(o));

router.get('/orders/by-email/:email', async (req, res) => {
  const pattern = searchPattern(req.params.email, 254);
  res.json({ success: true, data: pattern ? await found(Order.find({ userId: { $in: await clientsMatching(pattern) } })) : [] });
});

router.get('/orders/transaction/:txId', async (req, res) => {
  const [order] = await found(Order.find({ transactionId: req.params.txId }));
  if (!order) throw notFound();
  res.json({ success: true, data: order });
});

router.get('/orders/imei/:imei', async (req, res) => {
  const orders = await found(Order.find(submittedValue(req.params.imei.trim())));
  if (!orders.length) throw new BadRequest('Aucune commande trouvée pour cet IMEI', { status: 404 });
  res.json({ success: true, data: orders.length === 1 ? orders[0] : orders });
});

router.get('/orders/code/:code', async (req, res) => {
  const [order] = isId(req.params.code) ? await found(Order.find({ _id: req.params.code })) : [];
  if (!order) throw notFound();
  res.json({ success: true, data: order });
});

// ─── Décisions ───────────────────────────────────────────────────────────────

router.put('/orders/:id/status', async (req, res) => {
  const { status, confirm } = req.body;
  if (!status) throw new BadRequest('Statut requis');
  const { refundedAmount } = await changeOrderStatus(req.params.id, { status, confirm, adminId: req.user._id });
  await logAdmin(req, 'ADMIN_ORDER_STATUS', { orderId: req.params.id, status, refundedAmount });
  const order = await withPeople(Order.findById(req.params.id)).lean();
  res.json({ success: true, refundedAmount, data: adminOrder(order) });
});

// Litige : la commande est terminée, mais le service n'a pas été rendu.
router.post('/refund', async (req, res) => {
  const { orderId } = req.body;
  if (!isId(orderId)) throw new BadRequest('ID de commande requis');
  const reason = text(req.body.refundReason, 'Motif', { max: 500 }) || 'Litige technique — service non rendu';
  const refund = await refundOrder(orderId, { kind: 'dispute', from: [LOCAL_STATUS.DONE], reason, adminId: req.user._id });
  if (refund.code === 'NOT_FOUND') throw notFound();
  if (refund.alreadyRefunded) throw new BadRequest('Cette commande a déjà été remboursée', { status: 409, code: 'ALREADY_REFUNDED' });
  if (refund.code === 'INVALID_STATE') throw new BadRequest("Seules les commandes terminées peuvent faire l'objet d'un remboursement de litige");
  if (refund.code) throw new BadRequest(refund.error, { status: 409, code: refund.code });
  await logAdmin(req, 'ADMIN_REFUND', { orderId, amount: refund.amount, reason });
  res.json({ success: true, message: 'Remboursement effectué avec succès', refundedAmount: refund.refunded ? refund.amount : 0, newBalance: refund.balance });
});

module.exports = router;
