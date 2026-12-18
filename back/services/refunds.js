'use strict';
// Remboursement d'une commande : une seule porte, un seul crédit possible par commande.
//
// Le changement de statut et l'intention de rembourser (refundPending) sont écrits ensemble, puis le
// crédit part par le porte-monnaie avec la clé « refund:<commande> ». Si le serveur s'arrête entre
// les deux, services/walletRecovery.js termine le versement ; s'il est rejoué, la clé bloque le doublon.

const Order = require('../models/Order');
const User = require('../models/User');
const BalanceMovement = require('../models/BalanceMovement');
const wallet = require('./wallet');
const { noticeStatus } = require('./orderNotices');
const { notifyAllAdmins } = require('../utils/notifications');
const { LOCAL_STATUS } = require('./providers/core/states');

const KIND = Object.freeze({
  cancel:  { status: LOCAL_STATUS.CANCELLED, movement: 'refund_cancel' },  // commande annulée par un admin
  dispute: { status: LOCAL_STATUS.REFUNDED,  movement: 'refund_dispute' }, // litige sur une commande terminée
  failed:  { status: LOCAL_STATUS.REFUNDED,  movement: 'refund_failed' },  // refusée ou jamais placée chez le fournisseur
});

// Une commande dans l'un de ces statuts a déjà été remboursée (anciennes commandes comprises).
const REFUNDED_STATUSES = Object.freeze([LOCAL_STATUS.CANCELLED, LOCAL_STATUS.REFUNDED]);
const isRefunded = (order) => REFUNDED_STATUSES.includes(order.status);

const refundAmountOf = (order) => wallet.roundMoney(order.amount || (order.serviceDetails && order.serviceDetails.price) || 0);

const refused = (code, error) => ({ claimed: false, refunded: false, alreadyRefunded: false, code, error });

/**
 * @param {string} orderId
 * @param {Object} input
 * @param {'cancel'|'dispute'|'failed'} input.kind
 * @param {string[]} input.from statuts depuis lesquels ce remboursement est permis
 * @param {Object} [input.filter] garde supplémentaire (ex. état du moteur), vérifiée dans la même écriture
 * @param {Object} [input.set] champs à écrire avec le changement de statut
 * @param {string} [input.reason] motif interne (jamais montré au client)
 * @param {*} [input.adminId]
 * @returns {Promise<{claimed:boolean, refunded:boolean, alreadyRefunded:boolean, amount?:number, balance?:number, order?:Object, code?:string, error?:string}>}
 *   claimed : c'est cet appel qui a fermé la commande.
 */
async function refundOrder(orderId, { kind, from, filter = {}, set = {}, reason = '', adminId = null }) {
  const rule = KIND[kind];
  if (!rule) throw new Error(`Remboursement inconnu : ${kind}`);

  const order = await Order.findById(orderId).select('status amount serviceDetails userId').lean();
  if (!order) return refused('NOT_FOUND', 'Commande introuvable');
  if (isRefunded(order)) return { claimed: false, refunded: false, alreadyRefunded: true, order };
  if (!from.includes(order.status)) return refused('INVALID_STATE', `Remboursement impossible : la commande est « ${order.status} ».`);

  const amount = refundAmountOf(order);
  // Remboursée par l'ancien code (journal sans clé) puis rouverte à la main : on ne verse pas une seconde fois.
  const paidBefore = Boolean(await BalanceMovement.exists({ orderId: order._id, type: /^refund_/ }));
  if (!(await User.exists({ _id: order.userId }))) return refused('CLIENT_NOT_FOUND', 'Client introuvable');

  const claimed = await Order.findOneAndUpdate(
    { _id: order._id, status: order.status, ...filter },
    {
      $set: {
        ...set,
        status: rule.status,
        refundKind: kind,
        refundPending: !paidBefore && amount > 0,
        refundedAt: new Date(),
        refundReason: String(reason || '').slice(0, 500),
        ...(adminId ? { refundedBy: adminId } : {}),
      },
    },
    { returnDocument: 'after' },
  ).lean();

  if (!claimed) {
    const now = await Order.findById(orderId).select('status').lean();
    if (now && isRefunded(now)) return { claimed: false, refunded: false, alreadyRefunded: true, order: now };
    return refused('CONFLICT', 'La commande a changé entre-temps. Actualisez puis réessayez.');
  }
  if (!claimed.refundPending) return { claimed: true, refunded: false, alreadyRefunded: paidBefore, amount, order: claimed };

  let balance = null;
  try {
    balance = await payRefund(claimed);
  } catch (err) {
    console.error(`[REFUND] Versement différé (commande ${orderId}) :`, err.message);
  }
  return { claimed: true, refunded: true, alreadyRefunded: false, amount, balance, order: claimed };
}

/** Verse un remboursement décidé (refundPending), puis prévient le client. Rejouable sans risque. */
async function payRefund(order) {
  const rule = KIND[order.refundKind] || KIND.failed;
  const amount = refundAmountOf(order);
  const { balance, applied } = await wallet.move({
    key: `refund:${order._id}`,
    userId: order.userId,
    amount,
    type: rule.movement,
    orderId: order._id,
    adminId: order.refundedBy || null,
    note: order.refundReason,
  });
  await Order.updateOne({ _id: order._id }, { $set: { refundPending: false } });
  if (applied) await noticeStatus(order, { refundedAmount: amount });
  return balance;
}

/** Termine les remboursements décidés dont le versement a été interrompu. */
async function resumeRefunds({ olderThanMs = 2 * 60_000, limit = 100 } = {}) {
  const orders = await Order.find({ refundPending: true, refundedAt: { $lt: new Date(Date.now() - olderThanMs) } }).limit(limit).lean();
  let done = 0;
  for (const order of orders) {
    try {
      await payRefund(order);
      done++;
    } catch (err) {
      console.error(`[REFUND] Commande ${order._id} toujours à rembourser :`, err.message);
      if (err.code === wallet.WALLET_ERROR.USER_NOT_FOUND) {
        await Order.updateOne({ _id: order._id }, { $set: { refundPending: false } });
        await notifyAllAdmins({ title: 'Remboursement impossible', message: `Commande ${order._id} : le compte du client n'existe plus.`, type: 'error' });
      }
    }
  }
  return done;
}

module.exports = { refundOrder, resumeRefunds, isRefunded, refundAmountOf, REFUNDED_STATUSES };
