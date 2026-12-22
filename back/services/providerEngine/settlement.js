'use strict';
// Règlement d'une commande confiée au moteur : livrée, refusée, jamais placée ou remboursée.
// Chaque transition est une seule écriture gardée (état du moteur + statut de la commande) : deux
// résultats simultanés, ou un résultat qui arrive après une décision de l'admin, n'ont qu'un effet.

const Order = require('../../models/Order');
const Provider = require('../../models/Provider');
const ProviderEvent = require('../../models/ProviderEvent');
const { notifyAllAdmins } = require('../../utils/notifications');
const { refundOrder, isRefunded } = require('../refunds');
const { noticeStatus, serviceNameOf, formatFG } = require('../orderNotices');
const { createLicenseForOrder } = require('../licenses');
const {
  ENGINE_STATE, LOCAL_STATUS, LOCAL_ACTIVE_STATUSES, TERMINAL_ENGINE_STATES, PLACEABLE_STATES, POLLABLE_STATES, localStatusForEngineState,
} = require('../providers/core/states');
const { redact } = require('../providers/core/redact');
const { recordActualCost } = require('../finance/actualCost');

const SENT_STATES = [...POLLABLE_STATES, ENGINE_STATE.UNKNOWN];
const UNSENT_STATES = [...PLACEABLE_STATES, ENGINE_STATE.PLACING];
const REFUNDABLE_STATES = [ENGINE_STATE.REJECTED, ENGINE_STATE.NOT_PLACED, ENGINE_STATE.MANUAL];

const recordEvent = (event) => ProviderEvent.create(event).catch((err) => {
  if (err.code !== 11000) console.error('[ENGINE] Événement non enregistré :', err.message);
});

const ended = (engineState, extra = {}) => ({
  ...extra, providerState: engineState, providerTerminalAt: new Date(), providerLockedUntil: null, providerNextActionAt: null,
});

/**
 * Résultat final lu chez le fournisseur : livraison (success) ou refus (rejected).
 * @returns {Promise<{delivered:boolean, alreadyDelivered:boolean}>}
 */
async function deliverOrder(orderId, { status, replay, amount, currency, providerOrderUuid, raw }) {
  const success = status === ENGINE_STATE.SUCCESS;
  const result = {
    ...(replay ? { providerReplay: replay } : {}),
    ...(amount != null ? { providerAmount: amount } : {}),
    ...(currency ? { providerCurrency: currency } : {}),
    ...(providerOrderUuid ? { providerOrderUuid } : {}),
  };

  const order = success
    ? await complete(orderId, result)
    : await abandon(orderId, { engineState: ENGINE_STATE.REJECTED, from: SENT_STATES, set: result, reason: replay ? `Refus du fournisseur : ${replay}` : 'Commande refusée par le fournisseur' });

  if (!order) {
    const existing = await Order.findById(orderId).select('providerState').lean();
    return { delivered: false, alreadyDelivered: Boolean(existing && TERMINAL_ENGINE_STATES.includes(existing.providerState)) };
  }

  await recordEvent({
    providerId: order.providerId,
    orderId,
    type: success ? 'delivery' : 'rejection',
    outcome: status,
    stateAfter: status,
    message: `${success ? 'Livraison' : 'Rejeté'} : ${(replay || '').slice(0, 200)}`,
    details: raw ? redact(raw) : null,
    dedupeKey: `delivery-${orderId}`,
  });
  if (amount != null) await recordActualCost(orderId); // montant final du fournisseur
  return { delivered: true, alreadyDelivered: false };
}

async function complete(orderId, result) {
  const order = await Order.findOneAndUpdate(
    { _id: orderId, providerState: { $in: SENT_STATES }, status: { $in: LOCAL_ACTIVE_STATUSES } },
    { $set: ended(ENGINE_STATE.SUCCESS, { ...result, status: LOCAL_STATUS.DONE, completedAt: new Date() }) },
    { returnDocument: 'after' },
  ).lean();
  if (!order) {
    await stopEngine(orderId, { engineState: ENGINE_STATE.SUCCESS, from: SENT_STATES, set: result });
    return null;
  }
  await createLicenseForOrder(order);
  await noticeStatus(order);
  return order;
}

/**
 * Commande qui n'aboutira pas : remboursée d'office quand le fournisseur est réglé ainsi (« Rembourser
 * automatiquement si échec définitif », coché par défaut), sinon laissée à l'admin, qui est prévenu.
 * @returns {Promise<Object|null>} commande fermée par cet appel, ou null
 */
async function abandon(orderId, { engineState, from, set = {}, reason }) {
  const current = await Order.findById(orderId).select('providerId').lean();
  if (!current) return null;
  const provider = await Provider.findById(current.providerId).select('name retryConfig.autoRefundOnFailure').lean();
  const autoRefund = !(provider && provider.retryConfig && provider.retryConfig.autoRefundOnFailure === false);
  const engine = ended(engineState, { ...set, providerLastError: reason });
  const guard = { providerState: { $in: from } };
  const supplier = (provider && provider.name) || 'fournisseur supprimé';

  if (autoRefund) {
    const refund = await refundOrder(orderId, { kind: 'failed', from: LOCAL_ACTIVE_STATUSES, filter: guard, set: engine, reason });
    if (refund.claimed) {
      await notifyAllAdmins({
        title: 'Commande non aboutie, client remboursé',
        message: `« ${serviceNameOf(refund.order)} » chez ${supplier} : ${reason}. ${formatFG(refund.amount)} recrédités au client.`,
        type: 'warning',
      });
      return refund.order;
    }
    // Seul un compte client disparu empêche le remboursement : la commande est alors fermée sans lui.
    if (refund.code !== 'CLIENT_NOT_FOUND') {
      await stopEngine(orderId, { engineState, from, set });
      return null;
    }
  }

  const order = await Order.findOneAndUpdate(
    { _id: orderId, ...guard, status: { $in: LOCAL_ACTIVE_STATUSES } },
    { $set: { ...engine, status: localStatusForEngineState(engineState) } },
    { returnDocument: 'after' },
  ).lean();
  if (!order) {
    await stopEngine(orderId, { engineState, from, set });
    return null;
  }
  await noticeStatus(order);
  await notifyAllAdmins({
    title: 'Commande non aboutie à traiter',
    message: `« ${serviceNameOf(order)} » chez ${supplier} : ${reason}. Le client n'est pas remboursé : annulez la commande pour le rembourser, ou reprenez-la.`,
    type: 'error',
  });
  return order;
}

/** Commande déjà réglée à la main (annulée, terminée…) : le moteur s'arrête, sans toucher au statut ni à l'argent. */
function stopEngine(orderId, { engineState, from, set = {} }) {
  return Order.updateOne(
    { _id: orderId, providerState: { $in: from }, status: { $nin: LOCAL_ACTIVE_STATUSES } },
    { $set: ended(engineState, set) },
  );
}

/** Commande certainement jamais passée chez le fournisseur. */
async function markNotPlaced(orderId, { reason }) {
  const order = await abandon(orderId, { engineState: ENGINE_STATE.NOT_PLACED, from: UNSENT_STATES, reason });
  if (!order) return { marked: false };
  await recordEvent({
    providerId: order.providerId, orderId, type: 'rejection', outcome: ENGINE_STATE.NOT_PLACED, stateAfter: ENGINE_STATE.NOT_PLACED,
    message: reason, dedupeKey: `not-placed-${orderId}-${order.providerAttempt || 1}`,
  });
  return { marked: true };
}

/** Remboursement décidé par un admin depuis la page fournisseurs. */
async function refundOrderOnce(orderId, { reason, adminId } = {}) {
  const order = await Order.findById(orderId).select('providerState providerId status').lean();
  if (!order) return { refunded: false, alreadyRefunded: false, error: 'Commande introuvable' };
  if (isRefunded(order)) return { refunded: false, alreadyRefunded: true };
  if (!REFUNDABLE_STATES.includes(order.providerState)) {
    return { refunded: false, alreadyRefunded: false, error: `État non remboursable : ${order.providerState}` };
  }

  const refund = await refundOrder(orderId, {
    kind: 'failed',
    from: [...LOCAL_ACTIVE_STATUSES, LOCAL_STATUS.FAILED, LOCAL_STATUS.REJECTED],
    filter: { providerState: { $in: REFUNDABLE_STATES } },
    reason: reason || 'Remboursement admin',
    adminId,
  });
  if (!refund.claimed) return { refunded: false, alreadyRefunded: refund.alreadyRefunded, ...(refund.error ? { error: refund.error } : {}) };

  await recordEvent({
    providerId: order.providerId, orderId, type: 'refund', outcome: 'refunded', stateAfter: order.providerState,
    message: reason || 'Remboursement admin', actorId: adminId || null, dedupeKey: `refund-${orderId}`,
  });
  return { refunded: true, alreadyRefunded: false };
}

/** Changement d'état du moteur, sans effet si la commande a quitté l'état attendu. */
async function transitionEngineState(orderId, { from, to, filter = {}, extraSet, dedupeKey, eventType, eventMessage, actorId }) {
  const updated = await Order.findOneAndUpdate(
    { _id: orderId, ...filter, ...(from === undefined ? {} : { providerState: Array.isArray(from) ? { $in: from } : from }) },
    { $set: { providerState: to, ...extraSet } },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) return { transitioned: false };

  if (eventType) {
    await recordEvent({
      providerId: updated.providerId, orderId, type: eventType, outcome: to, stateAfter: to,
      message: eventMessage || null, actorId: actorId || null, ...(dedupeKey ? { dedupeKey } : {}),
    });
  }
  return { transitioned: true, order: updated };
}

module.exports = { SENT_STATES, UNSENT_STATES, deliverOrder, markNotPlaced, refundOrderOnce, transitionEngineState, recordEvent };
