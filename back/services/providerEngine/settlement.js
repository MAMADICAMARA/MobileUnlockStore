'use strict';
// Transitions atomiques « une seule fois » : livraison, rejet, remboursement.
// Sans replica set MongoDB les opérations utilisent findOneAndUpdate avec garde atomique
// au lieu de sessions/transactions. Le remboursement est en deux étapes : marquer d'abord
// (garde idempotente), puis créditer — si le serveur tombe entre les deux, l'audit peut
// détecter le cas (statut Remboursé sans crédit versé) et le corriger manuellement.

const mongoose = require('mongoose');
const Order = require('../../models/Order');
const User = require('../../models/User');
const ProviderEvent = require('../../models/ProviderEvent');
const { notifyUser, notifyAllAdmins } = require('../notify');
const { sendOrderStatus } = require('../../utils/sendEmail');
const { ENGINE_STATE, LOCAL_STATUS, TERMINAL_ENGINE_STATES, localStatusForEngineState } = require('../providers/core/states');
const { redact } = require('../providers/core/redact');

const POLLABLE_FOR_DELIVERY = [ENGINE_STATE.SUBMITTED, ENGINE_STATE.PROCESSING, ENGINE_STATE.UNAVAILABLE, ENGINE_STATE.UNKNOWN];
const REFUNDABLE_STATES = [ENGINE_STATE.REJECTED, ENGINE_STATE.NOT_PLACED, ENGINE_STATE.MANUAL];

async function deliverOrder(orderId, { status, replay, amount, currency, providerOrderUuid, raw }) {
  const targetEngineState = status; // 'success' ou 'rejected'
  const targetLocalStatus = localStatusForEngineState(targetEngineState);

  const updated = await Order.findOneAndUpdate(
    {
      _id: orderId,
      providerState: { $in: POLLABLE_FOR_DELIVERY },
      status: { $nin: [LOCAL_STATUS.DONE, LOCAL_STATUS.CANCELLED, LOCAL_STATUS.REFUNDED, LOCAL_STATUS.REJECTED] },
    },
    {
      $set: {
        providerState: targetEngineState,
        status: targetLocalStatus || undefined,
        ...(replay ? { providerReplay: replay } : {}),
        ...(amount != null ? { providerAmount: amount } : {}),
        ...(currency ? { providerCurrency: currency } : {}),
        ...(providerOrderUuid ? { providerOrderUuid } : {}),
        providerTerminalAt: new Date(),
        ...(targetEngineState === ENGINE_STATE.SUCCESS ? { completedAt: new Date() } : {}),
      },
    },
    { new: true },
  );

  if (!updated) {
    const existing = await Order.findById(orderId).select('providerState').lean();
    const alreadyTerminal = existing && TERMINAL_ENGINE_STATES.includes(existing.providerState);
    return { delivered: false, alreadyDelivered: alreadyTerminal };
  }

  await ProviderEvent.create({
    providerId: updated.providerId,
    orderId,
    type: targetEngineState === ENGINE_STATE.SUCCESS ? 'delivery' : 'rejection',
    outcome: targetEngineState,
    stateBefore: null,
    stateAfter: targetEngineState,
    message: targetEngineState === ENGINE_STATE.SUCCESS ? `Livraison : ${(replay || '').slice(0, 200)}` : `Rejeté : ${(replay || '').slice(0, 200)}`,
    details: raw ? redact(raw) : null,
    dedupeKey: `delivery-${orderId}`,
  }).catch(() => {});

  const serviceName = (updated.serviceDetails && updated.serviceDetails.name) || 'Service';
  if (targetEngineState === ENGINE_STATE.SUCCESS) {
    const replaySnippet = replay ? ` — Résultat : ${String(replay).slice(0, 300)}` : '';
    notifyUser({ userId: updated.userId, title: '✅ Commande traitée', message: `Votre commande "${serviceName}" est terminée${replaySnippet}.`, type: 'success' }).catch(() => {});
    User.findById(updated.userId).select('email name language').lean()
      .then(u => { if (u) sendOrderStatus(u, serviceName, 'Terminé', { replay }).catch(() => {}); }).catch(() => {});
  } else {
    notifyUser({ userId: updated.userId, title: '❌ Commande rejetée', message: `Votre commande "${serviceName}" a été rejetée par le fournisseur. Contactez le support si nécessaire.`, type: 'error' }).catch(() => {});
    User.findById(updated.userId).select('email name language').lean()
      .then(u => { if (u) sendOrderStatus(u, serviceName, 'Rejeté').catch(() => {}); }).catch(() => {});
  }

  return { delivered: true, alreadyDelivered: false };
}

async function markNotPlaced(orderId, { reason }) {
  const updated = await Order.findOneAndUpdate(
    { _id: orderId, providerState: { $in: [ENGINE_STATE.QUEUED, ENGINE_STATE.RETRY_WAIT, ENGINE_STATE.PLACING] } },
    { $set: { providerState: ENGINE_STATE.NOT_PLACED, status: LOCAL_STATUS.FAILED, providerTerminalAt: new Date(), providerLastError: reason } },
    { new: true },
  );
  if (!updated) return { marked: false };
  await ProviderEvent.create({ providerId: updated.providerId, orderId, type: 'delivery', outcome: ENGINE_STATE.NOT_PLACED, stateAfter: ENGINE_STATE.NOT_PLACED, message: reason, dedupeKey: `not-placed-${orderId}` }).catch(() => {});
  const serviceName = (updated.serviceDetails && updated.serviceDetails.name) || 'Service';
  User.findById(updated.userId).select('email name language').lean()
    .then(u => { if (u) sendOrderStatus(u, serviceName, 'Échoué').catch(() => {}); }).catch(() => {});
  return { marked: true };
}

async function refundOrderOnce(orderId, { reason, adminId } = {}) {
  const order = await Order.findById(orderId).select('providerState status userId serviceDetails providerId amount').lean();
  if (!order) return { refunded: false, alreadyRefunded: false, error: 'Commande introuvable' };

  if (order.status === LOCAL_STATUS.REFUNDED) return { refunded: false, alreadyRefunded: true };
  if (!REFUNDABLE_STATES.includes(order.providerState)) {
    return { refunded: false, alreadyRefunded: false, error: `État non remboursable : ${order.providerState}` };
  }

  const claimed = await Order.findOneAndUpdate(
    { _id: orderId, status: { $ne: LOCAL_STATUS.REFUNDED }, providerState: { $in: REFUNDABLE_STATES } },
    { $set: { status: LOCAL_STATUS.REFUNDED, refundedAt: new Date() } },
    { new: true },
  );

  if (!claimed) {
    const existing = await Order.findById(orderId).select('status').lean();
    if (existing && existing.status === LOCAL_STATUS.REFUNDED) return { refunded: false, alreadyRefunded: true };
    return { refunded: false, alreadyRefunded: false, error: 'Transition de remboursement échouée (état concurrent)' };
  }

  const amount = order.amount || (order.serviceDetails && order.serviceDetails.price) || 0;
  if (amount > 0) {
    await User.findByIdAndUpdate(order.userId, { $inc: { balance: amount } }).catch((err) => {
      notifyAllAdmins({ title: 'Alerte remboursement', message: `Commande ${orderId} marquée remboursée mais le crédit n'a pas pu être versé : ${err.message}. À corriger manuellement.`, type: 'error' }).catch(() => {});
    });
  }

  await ProviderEvent.create({
    providerId: order.providerId,
    orderId,
    type: 'refund',
    outcome: 'refunded',
    stateAfter: ENGINE_STATE.REJECTED,
    message: reason || 'Remboursement admin',
    actorId: adminId || null,
    dedupeKey: `refund-${orderId}`,
  }).catch(() => {});

  notifyUser({ userId: order.userId, title: 'Remboursement', message: `Votre solde a été crédité de ${amount} pour la commande #${orderId}.`, type: 'info' }).catch(() => {});
  const refundServiceName = (order.serviceDetails && order.serviceDetails.name) || 'Service';
  User.findById(order.userId).select('email name language').lean()
    .then(u => { if (u) sendOrderStatus(u, refundServiceName, 'Remboursé').catch(() => {}); }).catch(() => {});

  return { refunded: true, alreadyRefunded: false };
}

async function transitionEngineState(orderId, { from, to, extraSet, dedupeKey, eventType, eventMessage, actorId }) {
  const filter = { _id: orderId };
  if (Array.isArray(from)) filter.providerState = { $in: from };
  else if (from !== undefined) filter.providerState = from;

  const updated = await Order.findOneAndUpdate(filter, { $set: { providerState: to, ...extraSet } }, { new: true });
  if (!updated) return { transitioned: false };

  if (eventType) {
    await ProviderEvent.create({
      providerId: updated.providerId,
      orderId,
      type: eventType,
      outcome: to,
      stateAfter: to,
      message: eventMessage || null,
      actorId: actorId || null,
      ...(dedupeKey ? { dedupeKey } : {}),
    }).catch(() => {});
  }

  return { transitioned: true, order: updated };
}

module.exports = { deliverOrder, markNotPlaced, refundOrderOnce, transitionEngineState };
