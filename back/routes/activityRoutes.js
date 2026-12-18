'use strict';
// Journaux : activité des comptes, événements du système, échanges avec les fournisseurs.

const express = require('express');
const ActivityLog = require('../models/ActivityLog');
const ProviderRequestLog = require('../models/ProviderRequestLog');
const { protect, admin } = require('../middleware/authMiddleware');
const { BadRequest, isId, oneOf, searchPattern, pageOf, requireIds } = require('../utils/input');

const router = express.Router();
requireIds(router, 'userId');

const CATEGORIES = ['auth', 'order', 'payment', 'account', 'admin', 'system'];
const STATUSES = ['success', 'failure', 'info'];

function readDate(value, endOfDay) {
  if (!value) return null;
  const date = new Date(typeof value === 'string' ? value : NaN);
  if (Number.isNaN(date.getTime())) throw new BadRequest('Date invalide.');
  if (endOfDay) date.setHours(23, 59, 59, 999);
  return date;
}

/** Période demandée, ou rien. Le dernier jour est compris en entier. */
function period(query, field) {
  const from = readDate(query.startDate);
  const to = readDate(query.endDate, true);
  return from || to ? { [field]: { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) } } : {};
}

function logFilter(query) {
  const status = oneOf(query.status, STATUSES);
  const action = searchPattern(query.action);
  return { ...(status ? { status } : {}), ...(action ? { action } : {}), ...period(query, 'createdAt') };
}

async function list(Model, filter, query, { fallback = 30, max = 100, sort = { createdAt: -1 }, populate = [] } = {}) {
  const { page, limit, skip } = pageOf(query, { limit: fallback, max });
  const [logs, total] = await Promise.all([
    Model.find(filter).sort(sort).skip(skip).limit(limit).populate(populate).lean(),
    Model.countDocuments(filter),
  ]);
  return { success: true, logs, total, page, pages: Math.ceil(total / limit) };
}

router.get('/me', protect, async (req, res) => {
  res.json(await list(ActivityLog, { userId: req.user._id }, req.query, { fallback: 20, max: 50 }));
});

router.get('/', protect, admin, async (req, res) => {
  const category = oneOf(req.query.category, CATEGORIES);
  const filter = { ...logFilter(req.query), ...(isId(req.query.userId) ? { userId: req.query.userId } : {}), ...(category ? { category } : {}) };
  res.json(await list(ActivityLog, filter, req.query));
});

router.get('/system', protect, admin, async (req, res) => {
  const count = (action) => ActivityLog.countDocuments({ category: 'system', action });
  const [page, errors, starts, maintenances] = await Promise.all([
    list(ActivityLog, { ...logFilter(req.query), category: 'system' }, req.query),
    count('SERVER_ERROR'), count('SERVER_START'), count({ $in: ['MAINTENANCE_ON', 'MAINTENANCE_OFF'] }),
  ]);
  res.json({ ...page, summary: { errors, starts, maintenances } });
});

router.get('/provider-logs', protect, admin, async (req, res) => {
  const httpStatus = Number.parseInt(req.query.httpStatus, 10);
  const filter = {
    ...(isId(req.query.providerId) ? { providerId: req.query.providerId } : {}),
    ...(Number.isInteger(httpStatus) ? { httpStatus } : {}),
    ...(typeof req.query.purpose === 'string' && req.query.purpose ? { purpose: req.query.purpose } : {}),
    ...period(req.query, 'at'),
  };
  const last24h = { at: { $gte: new Date(Date.now() - 24 * 3600 * 1000) } };
  const [page, total, errors] = await Promise.all([
    list(ProviderRequestLog, filter, req.query, { sort: { at: -1 }, populate: [{ path: 'providerId', select: 'name' }, { path: 'orderId', select: 'transactionId' }] }),
    ProviderRequestLog.countDocuments(last24h),
    ProviderRequestLog.countDocuments({ ...last24h, httpStatus: { $gte: 400 } }),
  ]);
  res.json({ ...page, stats24h: { total, errors, errorRate: total ? Math.round((errors / total) * 100) : 0 } });
});

router.get('/user/:userId', protect, admin, async (req, res) => {
  res.json(await list(ActivityLog, { userId: req.params.userId }, req.query));
});

module.exports = router;
