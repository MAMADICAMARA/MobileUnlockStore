'use strict';
// Conversation entre un client et l'équipe : chaque message prévient l'autre côté.

const Ticket = require('../models/Ticket');
const { notifyUser, notifyAllAdmins } = require('../utils/notifications');
const { sendTicketReply } = require('../utils/sendEmail');
const { BadRequest, text } = require('../utils/input');

const STATUS = Object.freeze({ OPEN: 'Ouvert', ANSWERED: 'Répondu', CLOSED: 'Fermé' });
const MAX_MESSAGES = 200;

const readMessage = (value) => text(value, 'Message', { min: 1, max: 5000 });

async function openTicket({ user, subject, message }) {
  const ticket = await Ticket.create({
    user: user._id,
    subject: text(subject, 'Sujet', { min: 3, max: 200 }),
    messages: [{ sender: 'client', content: readMessage(message) }],
  });
  await notifyAllAdmins({ title: '🎫 Nouveau ticket', message: `${user.name} : « ${ticket.subject} »`, type: 'info' });
  return ticket;
}

/** Ajoute un message à une conversation ; null si le ticket n'existe pas (ou n'appartient pas au client). */
async function addMessage(filter, { sender, content, status }) {
  const ticket = await Ticket.findOneAndUpdate(
    { ...filter, [`messages.${MAX_MESSAGES - 1}`]: { $exists: false } },
    { $push: { messages: { sender, content } }, $set: { status, lastUpdate: new Date() } },
    { returnDocument: 'after' },
  ).populate('user', 'name email language');
  if (!ticket && await Ticket.exists(filter)) throw new BadRequest('Cette conversation est trop longue. Ouvrez un nouveau ticket.', { status: 409 });
  return ticket;
}

/** Une réponse du client rouvre la conversation, même fermée. */
async function clientReply({ ticketId, user, message }) {
  const ticket = await addMessage({ _id: ticketId, user: user._id }, { sender: 'client', content: readMessage(message), status: STATUS.OPEN });
  if (ticket) await notifyAllAdmins({ title: '💬 Réponse d\'un client', message: `${user.name} a répondu au ticket « ${ticket.subject} »`, type: 'info' });
  return ticket;
}

async function adminReply({ ticketId, message }) {
  const content = readMessage(message);
  const ticket = await addMessage({ _id: ticketId }, { sender: 'admin', content, status: STATUS.ANSWERED });
  if (ticket && ticket.user) {
    await notifyUser({ userId: ticket.user._id, title: '💬 Réponse du support', message: `Votre ticket « ${ticket.subject} » a reçu une réponse.`, type: 'info' });
    sendTicketReply(ticket.user, { ticketId: ticket._id, subject: ticket.subject, message: content })
      .catch((err) => console.error('[EMAIL] Réponse du support non envoyée :', err.message));
  }
  return ticket;
}

module.exports = { openTicket, clientReply, adminReply, STATUS };
