'use strict';
// Support côté client. Côté équipe : routes/admin/tickets.js. Les règles communes : services/support.js.

const Ticket = require('../models/Ticket');
const support = require('../services/support');
const { sendContactMessage } = require('../utils/sendEmail');
const { BadRequest, text } = require('../utils/input');

const notFound = () => new BadRequest('Ticket non trouvé', { status: 404 });

exports.createTicket = async (req, res) => {
  const ticket = await support.openTicket({ user: req.user, subject: req.body.subject, message: req.body.message });
  res.status(201).json(ticket);
};

exports.getMyTickets = async (req, res) => {
  res.json(await Ticket.find({ user: req.user._id }).sort({ lastUpdate: -1 }).lean());
};

exports.getMyTicket = async (req, res) => {
  const ticket = await Ticket.findOne({ _id: req.params.id, user: req.user._id }).lean();
  if (!ticket) throw notFound();
  res.json(ticket);
};

exports.replyToTicket = async (req, res) => {
  const ticket = await support.clientReply({ ticketId: req.params.id, user: req.user, message: req.body.message });
  if (!ticket) throw notFound();
  res.status(201).json(ticket);
};

/** Formulaire public « Contact » : e-mail à l'administrateur. */
exports.contact = async (req, res) => {
  const name = text(req.body.name, 'Nom', { min: 2, max: 100 });
  const email = text(req.body.email, 'Email', { min: 1, max: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequest('Adresse email invalide.');
  const subject = text(req.body.subject, 'Sujet', { min: 3, max: 200 });
  const message = text(req.body.message, 'Message', { min: 10, max: 2000 });
  const sent = await sendContactMessage({ name, email, subject, message });
  if (!sent) throw new BadRequest('Votre message n\'a pas pu être envoyé. Écrivez-nous sur WhatsApp ou réessayez plus tard.', { status: 409 });
  res.json({ success: true, message: 'Votre message a bien été envoyé.' });
};
