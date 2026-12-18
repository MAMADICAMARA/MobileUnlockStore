'use strict';
// Chiffres du tableau de bord. Le chiffre d'affaires ne compte que les commandes terminées :
// une commande remboursée ou encore en cours n'a rien rapporté.

const express = require('express');
const Order = require('../../models/Order');
const User = require('../../models/User');
const Provider = require('../../models/Provider');
const { LOCAL_STATUS, LOCAL_ACTIVE_STATUSES } = require('../../services/providers/core/states');

const router = express.Router();
const DAY_MS = 24 * 60 * 60 * 1000;

const paid = { $ifNull: ['$amount', { $ifNull: ['$serviceDetails.price', 0] }] };
const earned = { $cond: [{ $eq: ['$status', LOCAL_STATUS.DONE] }, paid, 0] };
const day = { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } };
const since = (date) => ({ createdAt: { $gte: date } });

const countByStatus = async () => Object.fromEntries(
  (await Order.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }])).map((row) => [row._id, row.count]),
);
const revenue = async (match = {}) => {
  const [row] = await Order.aggregate([{ $match: { ...match, status: LOCAL_STATUS.DONE } }, { $group: { _id: null, total: { $sum: paid } } }]);
  return row ? row.total : 0;
};
const sumOf = (counts, statuses) => statuses.reduce((n, status) => n + (counts[status] || 0), 0);

router.get('/dashboard-stats', async (req, res) => {
  const now = new Date();
  const month = new Date(now.getFullYear(), now.getMonth(), 1);
  const [counts, total, ordersThisMonth, salesLast30Days, newUsers, [balances], providers] = await Promise.all([
    countByStatus(),
    revenue(),
    Order.countDocuments(since(month)),
    Order.aggregate([
      { $match: { ...since(new Date(now - 30 * DAY_MS)), status: LOCAL_STATUS.DONE } },
      { $group: { _id: day, sales: { $sum: paid } } },
      { $sort: { _id: 1 } },
      { $project: { _id: 0, date: '$_id', sales: 1 } },
    ]),
    User.countDocuments(since(month)),
    User.aggregate([{ $group: { _id: null, total: { $sum: '$balance' } } }]),
    Provider.find({}).select('name slug isActive automationEnabled capabilities').lean(),
  ]);
  res.json({
    success: true,
    data: {
      total: sumOf(counts, Object.keys(counts)),
      completed: sumOf(counts, [LOCAL_STATUS.DONE]),
      inProgress: sumOf(counts, LOCAL_ACTIVE_STATUSES),
      revenue: total,
      ordersThisMonth,
      newUsers,
      salesLast30Days,
      totalClientBalance: balances ? balances.total : 0,
      providerBalances: providers.map(({ _id, name, slug, isActive, automationEnabled, capabilities }) => ({
        _id, name, slug, isActive, automationEnabled,
        balance: capabilities?.balance ?? null,
        currency: capabilities?.currency ?? null,
      })),
    },
  });
});

router.get('/analytics', async (req, res) => {
  const month = since(new Date(Date.now() - 30 * DAY_MS));
  const week = since(new Date(Date.now() - 7 * DAY_MS));
  const [users, usersMonth, usersWeek, byStatus, ordersMonth, ordersWeek, revenueMonth, revenueWeek, topServices, ordersByDay] = await Promise.all([
    User.countDocuments(), User.countDocuments(month), User.countDocuments(week),
    countByStatus(), Order.countDocuments(month), Order.countDocuments(week),
    revenue(month), revenue(week),
    Order.aggregate([
      { $match: { 'serviceDetails.name': { $exists: true } } },
      { $group: { _id: '$serviceDetails.name', count: { $sum: 1 } } },
      { $sort: { count: -1, _id: 1 } },
      { $limit: 5 },
    ]),
    Order.aggregate([
      { $match: month },
      { $group: { _id: day, count: { $sum: 1 }, revenue: { $sum: earned } } },
      { $sort: { _id: 1 } },
    ]),
  ]);
  res.json({
    success: true,
    stats: {
      users: { total: users, month: usersMonth, week: usersWeek },
      orders: { total: sumOf(byStatus, Object.keys(byStatus)), month: ordersMonth, week: ordersWeek, byStatus },
      revenue: { month: revenueMonth, week: revenueWeek },
      topServices,
      ordersByDay,
    },
  });
});

module.exports = router;
