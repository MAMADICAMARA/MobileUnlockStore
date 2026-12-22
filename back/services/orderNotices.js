'use strict';
// Ce que le client apprend de sa commande : la cloche et l'e-mail disent la même chose, et un
// remboursement n'est annoncé qu'une fois l'argent réellement recrédité (services/refunds.js).

const User = require('../models/User');
const { notifyUser, notifyAllAdmins } = require('../utils/notifications');
const { sendOrderStatus, sendOrderConfirmation, sendAdminNewOrder } = require('../utils/sendEmail');
const { LOCAL_STATUS } = require('./providers/core/states');

const formatFG = (n) => `${new Intl.NumberFormat('fr-FR').format(n)} FG`;
const serviceNameOf = (order) => (order.serviceDetails && order.serviceDetails.name) || 'Service';
const toObject = (data) => (data instanceof Map ? Object.fromEntries(data) : data);

function bellFor(order, refundedAmount) {
  const name = serviceNameOf(order);
  const credited = `${formatFG(refundedAmount)} ont été recrédités sur votre solde.`;
  switch (order.status) {
    case LOCAL_STATUS.IN_PROGRESS:
      return { title: '⚙️ Commande en cours', message: `Votre commande « ${name} » est de nouveau en cours de traitement.`, type: 'info' };
    case LOCAL_STATUS.DONE:
      return {
        title: '✅ Commande terminée',
        message: `Votre commande « ${name} » est terminée${order.providerReplay ? ` — Résultat : ${String(order.providerReplay).slice(0, 300)}` : ''}.`,
        type: 'success',
      };
    case LOCAL_STATUS.CANCELLED:
      return { title: '💰 Commande annulée et remboursée', message: `Votre commande « ${name} » a été annulée. ${credited}`, type: 'info' };
    case LOCAL_STATUS.REFUNDED:
      return order.refundKind === 'dispute'
        ? { title: '💰 Litige remboursé', message: `Suite à votre litige, votre commande « ${name} » a été remboursée. ${credited}`, type: 'info' }
        : { title: '💰 Commande non aboutie et remboursée', message: `Votre commande « ${name} » n'a pas pu être réalisée. ${credited}`, type: 'info' };
    default: // Échoué, Rejeté : l'argent n'est pas encore rendu, on ne dit surtout pas le contraire
      return { title: '❌ Commande non aboutie', message: `Votre commande « ${name} » n'a pas pu être réalisée. Notre équipe l'examine et revient vers vous.`, type: 'error' };
  }
}

/** Commande enregistrée : confirmation au client et alerte aux admins. Ne bloque pas et n'échoue jamais. */
async function noticeCreated(order) {
  const name = serviceNameOf(order);
  const label = order.quantity > 1 ? `« ${name} » × ${order.quantity}` : `« ${name} »`;
  const amount = formatFG(order.amount);
  await notifyUser({
    userId: order.userId,
    title: '🛒 Commande confirmée',
    message: `Votre commande ${label} a été enregistrée. Montant débité : ${amount}.`,
    type: 'success',
  });
  try {
    const user = await User.findById(order.userId).select('email name language').lean();
    if (!user) return;
    const details = { orderId: order._id, serviceName: name, amount: order.amount, quantity: order.quantity, date: order.createdAt };
    // Attendue (ne lève jamais) : la cloche admin est écrite avant la réponse, sinon elle arrive après coup,
    // dans le désordre ; seuls les e-mails, lents, partent en arrière-plan.
    await notifyAllAdmins({ title: '🛒 Nouvelle commande', message: `${user.name} a commandé ${label} — ${amount}.`, type: 'info' });
    sendOrderConfirmation(user, details).catch((err) => console.error('[EMAIL] Confirmation de commande non envoyée :', err.message));
    sendAdminNewOrder({ clientName: user.name, clientEmail: user.email, ...details }).catch((err) => console.error('[EMAIL] Alerte de commande non envoyée :', err.message));
  } catch (err) {
    console.error('[ORDER] Confirmation incomplète :', err.message);
  }
}

/**
 * Prévient le client du statut actuel de sa commande. Ne bloque pas et n'échoue jamais.
 * @param {Object} order commande à jour
 * @param {{refundedAmount?:number}} [options] montant recrédité, obligatoire pour Annulé et Remboursé
 */
async function noticeStatus(order, { refundedAmount = 0 } = {}) {
  await notifyUser({ userId: order.userId, ...bellFor(order, refundedAmount) });
  if (order.status === LOCAL_STATUS.IN_PROGRESS) return;
  try {
    const user = await User.findById(order.userId).select('email name language').lean();
    if (user) {
      sendOrderStatus(user, serviceNameOf(order), order.status, {
        orderId: order._id, deliveryData: toObject(order.deliveryData), replay: order.providerReplay, refundedAmount,
      }).catch((err) => console.error('[EMAIL] Statut de commande non envoyé :', err.message));
    }
  } catch (err) {
    console.error('[ORDER] Client non prévenu par e-mail :', err.message);
  }
}

module.exports = { noticeCreated, noticeStatus, serviceNameOf, formatFG };
