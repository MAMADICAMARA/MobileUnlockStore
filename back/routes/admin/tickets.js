'use strict';
// Support : conversations ouvertes par les clients.

const express = require('express');
const Ticket = require('../../models/Ticket');
const support = require('../../services/support');
const { logAdmin } = require('../../utils/activityLogger');
const { BadRequest, oneOf, pageOf, requireIds } = require('../../utils/input');

const router = express.Router();
requireIds(router, 'id');

const STATUSES = Object.values(support.STATUS);
const notFound = () => new BadRequest('Ticket non trouvé', { status: 404 });

router.get('/tickets', async (req, res) => {
  const { skip, limit, describe } = pageOf(req.query, { limit: 50 });
  const status = oneOf(req.query.status, STATUSES);
  const filter = status ? { status } : {};
  const [tickets, total] = await Promise.all([
    Ticket.find(filter).populate('user', 'name email').sort({ lastUpdate: -1 }).skip(skip).limit(limit).lean(),
    Ticket.countDocuments(filter),
  ]);
  res.json({ success: true, data: tickets, pagination: describe(total) });
});

router.get('/tickets/:id', async (req, res) => {
  const ticket = await Ticket.findById(req.params.id).populate('user', 'name email').lean();
  if (!ticket) throw notFound();
  res.json({ success: true, data: ticket });
});

router.post('/tickets/:id/messages', async (req, res) => {
  const ticket = await support.adminReply({ ticketId: req.params.id, message: req.body.message });
  if (!ticket) throw notFound();
  await logAdmin(req, 'ADMIN_TICKET_REPLY', { ticketId: req.params.id });
  res.status(201).json({ success: true, data: ticket });
});

router.patch('/tickets/:id', async (req, res) => {
  const status = oneOf(req.body.status, STATUSES);
  if (!status) throw new BadRequest('Statut inconnu.');
  const ticket = await Ticket.findByIdAndUpdate(req.params.id, { $set: { status, lastUpdate: new Date() } }, { returnDocument: 'after' }).populate('user', 'name email');
  if (!ticket) throw notFound();
  res.json({ success: true, data: ticket });
});

module.exports = router;
