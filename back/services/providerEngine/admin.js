'use strict';
// Opérations admin sur les commandes fournisseurs.

const Order = require('../../models/Order');
const ProviderEvent = require('../../models/ProviderEvent');
const { adapterFor } = require('../providers');
const Provider = require('../../models/Provider');
const { ENGINE_STATE, TERMINAL_ENGINE_STATES, PROVIDER_STATUS, engineStateForProviderStatus, RECONCILABLE_STATES } = require('../providers/core/states');
const { EngineError, ENGINE_ERROR_CODE } = require('./errors');
const { deliverOrder, refundOrderOnce: settleRefund, transitionEngineState } = require('./settlement');
const { buildReference } = require('../providers/core/reference');

function requireOrder(order, orderId) {
  if (!order) throw new EngineError(ENGINE_ERROR_CODE.NOT_FOUND, `Commande introuvable : ${orderId}`);
}

async function checkOrderNow(orderId) {
  const order = await Order.findById(orderId).select('providerState providerId providerOrderUuid').lean();
  requireOrder(order, orderId);

  if (TERMINAL_ENGINE_STATES.includes(order.providerState)) {
    return { engineState: order.providerState, providerStatus: null, changed: false };
  }
  if (!order.providerOrderUuid) throw new EngineError(ENGINE_ERROR_CODE.INVALID_STATE, 'Pas d\'identifiant fournisseur pour cette commande');

  const provider = await Provider.findById(order.providerId).lean();
  if (!provider) throw new EngineError(ENGINE_ERROR_CODE.NOT_FOUND, `Fournisseur introuvable : ${order.providerId}`);

  const adapter = adapterFor(provider);
  const ctx = adapter.createContext(provider);
  const sr = await adapter.getOrderStatus(ctx, { providerOrderUuid: order.providerOrderUuid });

  if (sr.found && [PROVIDER_STATUS.SUCCESS, PROVIDER_STATUS.REJECTED].includes(sr.status)) {
    const engineState = engineStateForProviderStatus(sr.status);
    const { delivered } = await deliverOrder(orderId, { status: engineState, replay: sr.replay, providerOrderUuid: sr.providerOrderUuid, raw: sr.raw });
    const fresh = await Order.findById(orderId).select('providerState').lean();
    return { engineState: fresh.providerState, providerStatus: sr.status, changed: delivered };
  }

  const fresh = await Order.findById(orderId).select('providerState').lean();
  return { engineState: fresh.providerState, providerStatus: sr.found ? sr.status : null, changed: false };
}

async function reconcileUnknownOrder(orderId) {
  const order = await Order.findById(orderId).select('providerState providerId providerReferenceId providerOrderUuid').lean();
  requireOrder(order, orderId);
  if (order.providerState !== ENGINE_STATE.UNKNOWN) {
    throw new EngineError(ENGINE_ERROR_CODE.INVALID_STATE, `Réconciliation refusée : état ${order.providerState} (attendu : unknown)`);
  }

  const provider = await Provider.findById(order.providerId).lean();
  if (!provider) throw new EngineError(ENGINE_ERROR_CODE.NOT_FOUND, `Fournisseur introuvable : ${order.providerId}`);

  const adapter = adapterFor(provider);
  const ctx = adapter.createContext(provider);

  if (order.providerOrderUuid) {
    try {
      const sr = await adapter.getOrderStatus(ctx, { providerOrderUuid: order.providerOrderUuid });
      if (sr.found) {
        const engineState = engineStateForProviderStatus(sr.status);
        if ([PROVIDER_STATUS.SUCCESS, PROVIDER_STATUS.REJECTED].includes(sr.status)) {
          await deliverOrder(orderId, { status: engineState, replay: sr.replay, providerOrderUuid: sr.providerOrderUuid, raw: sr.raw });
        } else {
          await transitionEngineState(orderId, { from: ENGINE_STATE.UNKNOWN, to: ENGINE_STATE.SUBMITTED, extraSet: { providerNextActionAt: new Date() }, eventType: 'reconciliation', eventMessage: `Réconcilié par uuid: ${sr.rawStatus}` });
        }
        const fresh = await Order.findById(orderId).select('providerState').lean();
        return { resolved: true, engineState: fresh.providerState, message: `Réconcilié par order_uuid : ${sr.rawStatus}` };
      }
    } catch { /* essayer par référence */ }
  }

  if (order.providerReferenceId && adapter.lookupByReference) {
    try {
      const map = await adapter.lookupByReference(ctx, [order.providerReferenceId]);
      const sr = map.get(order.providerReferenceId);
      if (sr && sr.found) {
        const engineState = engineStateForProviderStatus(sr.status);
        if (sr.providerOrderUuid) await Order.findByIdAndUpdate(orderId, { $set: { providerOrderUuid: sr.providerOrderUuid } });
        if ([PROVIDER_STATUS.SUCCESS, PROVIDER_STATUS.REJECTED].includes(sr.status)) {
          await deliverOrder(orderId, { status: engineState, replay: sr.replay, providerOrderUuid: sr.providerOrderUuid, raw: sr.raw });
        } else {
          await transitionEngineState(orderId, { from: ENGINE_STATE.UNKNOWN, to: ENGINE_STATE.SUBMITTED, extraSet: { providerNextActionAt: new Date() }, eventType: 'reconciliation', eventMessage: `Réconcilié par référence: ${sr.rawStatus}` });
        }
        const fresh = await Order.findById(orderId).select('providerState').lean();
        return { resolved: true, engineState: fresh.providerState, message: `Réconcilié par référence : ${sr.rawStatus}` };
      }
    } catch { /* non résolu */ }
  }

  await ProviderEvent.create({ providerId: order.providerId, orderId, type: 'reconciliation', outcome: 'unresolved', message: 'Réconciliation manuelle impossible' }).catch(() => {});
  return { resolved: false, engineState: ENGINE_STATE.UNKNOWN, message: 'Commande non trouvée chez le fournisseur' };
}

async function resolveOrderManually(orderId, { decision, providerOrderUuid, note, adminId }) {
  if (!note || note.trim().length < 5) throw new EngineError(ENGINE_ERROR_CODE.INVALID_INPUT, 'Une note justificative est requise (min. 5 caractères)');
  if (!adminId) throw new EngineError(ENGINE_ERROR_CODE.INVALID_INPUT, 'adminId requis');

  const order = await Order.findById(orderId).select('providerState').lean();
  requireOrder(order, orderId);

  const allowedStates = [ENGINE_STATE.UNKNOWN, ENGINE_STATE.MANUAL, ENGINE_STATE.PLACING, ENGINE_STATE.UNAVAILABLE];
  if (!allowedStates.includes(order.providerState)) {
    throw new EngineError(ENGINE_ERROR_CODE.INVALID_STATE, `Résolution manuelle refusée : état ${order.providerState}`);
  }

  if (!['attach_uuid', 'confirm_not_placed', 'take_over'].includes(decision)) {
    throw new EngineError(ENGINE_ERROR_CODE.INVALID_INPUT, `Décision invalide : ${decision}`);
  }

  let targetState;
  const extraSet = {};

  if (decision === 'attach_uuid') {
    if (!providerOrderUuid) throw new EngineError(ENGINE_ERROR_CODE.INVALID_INPUT, 'providerOrderUuid requis pour attach_uuid');
    targetState = ENGINE_STATE.SUBMITTED;
    extraSet.providerOrderUuid = providerOrderUuid;
    extraSet.providerNextActionAt = new Date();
  } else if (decision === 'confirm_not_placed') {
    targetState = ENGINE_STATE.NOT_PLACED;
    extraSet.status = 'Échoué';
    extraSet.providerTerminalAt = new Date();
  } else {
    targetState = ENGINE_STATE.MANUAL;
    extraSet.status = 'Échoué';
  }

  await transitionEngineState(orderId, { from: allowedStates, to: targetState, extraSet, eventType: 'admin', eventMessage: `${decision}: ${note}`, actorId: adminId });
  const fresh = await Order.findById(orderId).select('providerState').lean();
  return { engineState: fresh.providerState };
}

async function requeueOrder(orderId, { adminId, note } = {}) {
  const order = await Order.findById(orderId).select('providerState providerAttempt').lean();
  requireOrder(order, orderId);

  const requeueable = [ENGINE_STATE.RETRY_WAIT, ENGINE_STATE.NOT_PLACED];
  if (!requeueable.includes(order.providerState)) {
    throw new EngineError(ENGINE_ERROR_CODE.INVALID_STATE, `Renvoi refusé : état ${order.providerState}. Autorisé : ${requeueable.join(', ')}`);
  }

  const newAttempt = (order.providerAttempt || 1) + (order.providerState === ENGINE_STATE.NOT_PLACED ? 1 : 0);
  const extraSet = { providerNextActionAt: new Date(), providerAttempt: newAttempt, providerPlacementErrors: 0, providerLastError: null };
  if (order.providerState === ENGINE_STATE.NOT_PLACED) {
    extraSet.providerReferenceId = null; // nouvelle référence A{n+1}
    extraSet.status = 'En cours';
    extraSet.providerTerminalAt = null;
  }

  await transitionEngineState(orderId, { from: requeueable, to: ENGINE_STATE.QUEUED, extraSet, eventType: 'admin', eventMessage: note || 'Renvoi admin', actorId: adminId });
  const fresh = await Order.findById(orderId).select('providerState').lean();
  return { engineState: fresh.providerState };
}

async function refundOrderOnce(orderId, { reason, adminId } = {}) {
  if (!reason) throw new EngineError(ENGINE_ERROR_CODE.INVALID_INPUT, 'Une raison est requise pour le remboursement');
  return settleRefund(orderId, { reason, adminId });
}

async function getOrderTimeline(orderId) {
  const events = await ProviderEvent.find({ orderId }).sort({ createdAt: 1 }).lean();
  return events.map((e) => ({
    id: String(e._id),
    type: e.type,
    outcome: e.outcome,
    stateBefore: e.stateBefore,
    stateAfter: e.stateAfter,
    providerStatus: e.providerStatus,
    message: e.message,
    details: e.details,
    actorId: e.actorId,
    createdAt: e.createdAt,
  }));
}

module.exports = { checkOrderNow, reconcileUnknownOrder, resolveOrderManually, requeueOrder, refundOrderOnce, getOrderTimeline };
