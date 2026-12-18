'use strict';
// Décision d'un admin sur une commande : la seule porte, quelle que soit la page utilisée.
//  - annuler rembourse, toujours et une seule fois ;
//  - toute décision arrête le moteur dans la même écriture : la commande ne sera plus achetée ensuite ;
//  - une commande déjà envoyée au fournisseur demande une confirmation, car il peut encore la facturer.

const Order = require('../models/Order');
const { refundOrder } = require('./refunds');
const { noticeStatus, serviceNameOf } = require('./orderNotices');
const { createLicenseForOrder } = require('./licenses');
const { notifyUser } = require('../utils/notifications');
const { ENGINE_STATE, LOCAL_STATUS } = require('./providers/core/states');

const { IN_PROGRESS, DONE, CANCELLED, REFUNDED, FAILED, REJECTED } = LOCAL_STATUS;

// Statuts qu'un admin peut choisir. « Remboursé » passe par le remboursement, jamais par ce menu.
const TRANSITIONS = Object.freeze({
  [IN_PROGRESS]: [DONE, CANCELLED, FAILED, REJECTED],
  [FAILED]:      [IN_PROGRESS, CANCELLED],
  [REJECTED]:    [IN_PROGRESS, CANCELLED],
  [DONE]:        [],
  [CANCELLED]:   [],
  [REFUNDED]:    [],
});

const WAITING = [ENGINE_STATE.QUEUED, ENGINE_STATE.RETRY_WAIT];
const SENT = [ENGINE_STATE.UNKNOWN, ENGINE_STATE.SUBMITTED, ENGINE_STATE.PROCESSING, ENGINE_STATE.UNAVAILABLE];

const MAX_DELIVERY_FIELDS = 30;
const MAX_DELIVERY_LENGTH = 5000;

class StatusRefused extends Error {
  constructor(httpStatus, code, message) {
    super(message);
    this.name = 'StatusRefused';
    this.httpStatus = httpStatus;
    this.code = code;
  }
}

const canonical = (status) => (status === 'en cours' ? IN_PROGRESS : status); // anciennes commandes

/** Ce que la décision impose au moteur : filtre (rien n'a bougé depuis la lecture) et arrêt. */
function engineStop(order, confirm) {
  const state = order.providerState || null;
  if (state === ENGINE_STATE.PLACING) {
    throw new StatusRefused(409, 'ORDER_BEING_SENT', 'Cette commande est en cours d\'envoi au fournisseur. Réessayez dans quelques minutes.');
  }
  if (SENT.includes(state) && confirm !== true) {
    throw new StatusRefused(409, 'CONFIRM_SENT_TO_PROVIDER',
      'Cette commande a déjà été envoyée au fournisseur, qui peut encore la réaliser et la facturer. Si vous continuez, son résultat ne sera plus appliqué automatiquement.');
  }
  const running = WAITING.includes(state) || SENT.includes(state);
  return {
    filter: { providerState: state },
    set: running ? { providerState: ENGINE_STATE.MANUAL, providerNextActionAt: null, providerLockedUntil: null } : {},
  };
}

/** Données livrées au client : des valeurs simples, dans des champs que MongoDB accepte. */
function cleanDelivery(data) {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new StatusRefused(400, 'INVALID_INPUT', 'Données de livraison invalides.');
  const entries = Object.entries(data).filter(([, value]) => value !== undefined && value !== null);
  if (entries.length > MAX_DELIVERY_FIELDS || entries.some(([key, value]) => typeof value === 'object' || key.includes('.') || key.startsWith('$') || String(value).length > MAX_DELIVERY_LENGTH)) {
    throw new StatusRefused(400, 'INVALID_INPUT', 'Données de livraison invalides.');
  }
  return Object.fromEntries(entries);
}

/**
 * @param {string} orderId
 * @param {{status?:string, confirm?:boolean, deliveryData?:Object, adminNotes?:string, adminId:*}} input
 * @returns {Promise<{changed:boolean, refundedAmount:number}>}
 * @throws {StatusRefused}
 */
async function changeOrderStatus(orderId, { status, confirm, deliveryData, adminNotes, adminId }) {
  const order = await Order.findById(orderId).select('status providerState').lean();
  if (!order) throw new StatusRefused(404, 'NOT_FOUND', 'Commande non trouvée');
  if (status !== undefined && !Object.hasOwn(TRANSITIONS, status)) throw new StatusRefused(400, 'INVALID_INPUT', 'Statut inconnu.');

  const set = {
    ...(deliveryData !== undefined ? { deliveryData: cleanDelivery(deliveryData) } : {}),
    ...(adminNotes !== undefined ? { adminNotes: String(adminNotes ?? '').slice(0, 5000) } : {}),
  };
  const current = canonical(order.status);
  if (!status || status === current) return saveDetails(orderId, set);

  const allowed = TRANSITIONS[current] || [];
  if (!allowed.includes(status)) {
    throw new StatusRefused(409, 'INVALID_STATE', `Passage impossible de « ${current} » à « ${status} ». Possible : ${allowed.join(', ') || 'aucun autre statut'}.`);
  }

  const engine = engineStop(order, confirm);
  if (status === CANCELLED) {
    const refund = await refundOrder(orderId, {
      kind: 'cancel', from: [order.status], filter: engine.filter, set: { ...set, ...engine.set },
      reason: adminNotes || 'Annulée par l\'administration', adminId,
    });
    if (refund.code) throw new StatusRefused(409, refund.code, refund.error);
    return { changed: refund.claimed, refundedAmount: refund.refunded ? refund.amount : 0 };
  }

  const updated = await Order.findOneAndUpdate(
    { _id: orderId, status: order.status, ...engine.filter },
    { $set: { ...set, ...engine.set, status, ...(status === DONE ? { completedAt: new Date() } : {}) } },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) throw new StatusRefused(409, 'CONFLICT', 'La commande a changé entre-temps. Actualisez puis réessayez.');

  if (status === DONE) await createLicenseForOrder(updated);
  await noticeStatus(updated);
  return { changed: true, refundedAmount: 0 };
}

/** Livraison ou note ajoutée sans changer le statut. */
async function saveDetails(orderId, set) {
  if (!Object.keys(set).length) return { changed: false, refundedAmount: 0 };
  const updated = await Order.findByIdAndUpdate(orderId, { $set: set }, { returnDocument: 'after' }).lean();
  if (set.deliveryData && Object.values(set.deliveryData).some((value) => String(value).trim() !== '')) {
    await notifyUser({
      userId: updated.userId,
      title: '🔑 Identifiants disponibles',
      message: `Les identifiants de votre commande « ${serviceNameOf(updated)} » sont prêts. Ouvrez votre commande pour les récupérer.`,
      type: 'success',
    });
  }
  return { changed: true, refundedAmount: 0 };
}

module.exports = { changeOrderStatus, StatusRefused, TRANSITIONS };
