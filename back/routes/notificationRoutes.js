'use strict';
// La cloche : notifications de la personne connectée, et vue d'ensemble pour l'admin.

const express = require('express');
const { protect, admin } = require('../middleware/authMiddleware');
const Notification = require('../models/Notification');
const { BadRequest, pageOf, requireIds } = require('../utils/input');

const router = express.Router();
router.use(protect);
requireIds(router, 'id');

async function list(filter, query, populate = []) {
  const { page, limit, skip } = pageOf(query, { limit: 50, max: 100 });
  const [data, total, unread] = await Promise.all([
    Notification.find(filter).populate(populate).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Notification.countDocuments(filter),
    Notification.countDocuments({ ...filter, isRead: false }),
  ]);
  return { success: true, data, total, unread, page, pages: Math.ceil(total / limit) };
}

router.get('/me', async (req, res) => res.json(await list({ userId: req.user._id }, req.query)));
router.get('/all', admin, async (req, res) => res.json(await list({}, req.query, [{ path: 'userId', select: 'name email' }])));

router.put('/mark-all-read', async (req, res) => {
  await Notification.updateMany({ userId: req.user._id, isRead: false }, { $set: { isRead: true } });
  res.json({ success: true, message: 'Toutes les notifications marquées comme lues.' });
});

// Une notification d'une autre personne est « non trouvée », sauf pour un admin.
const reachable = (req) => ({ _id: req.params.id, ...(req.user.role === 'admin' ? {} : { userId: req.user._id }) });
const notFound = () => new BadRequest('Notification non trouvée', { status: 404 });

router.put('/:id/read', async (req, res) => {
  const { matchedCount } = await Notification.updateOne(reachable(req), { $set: { isRead: true } });
  if (!matchedCount) throw notFound();
  res.json({ success: true, message: 'Notification marquée comme lue' });
});

router.delete('/:id', async (req, res) => {
  const { deletedCount } = await Notification.deleteOne(reachable(req));
  if (!deletedCount) throw notFound();
  res.json({ success: true, message: 'Notification supprimée' });
});

module.exports = router;
