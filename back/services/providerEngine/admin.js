'use strict';
// Décisions d'un admin sur une commande fournisseur. Chacune est une seule écriture gardée par l'état
// et le statut attendus : une commande annulée, remboursée ou terminée ne repart jamais d'ici.

const Order = require('../../models/Order');
const ProviderEvent = require('../../models/ProviderEvent');
const { ENGINE_STATE, TERMINAL_ENGINE_STATES, LOCAL_STATUS, LOCAL_ACTIVE_STATUSES } = require('../providers/core/states');
const { EngineError, ENGINE_ERROR_CODE } = require('./errors');
const { isRefunded } = require('../refunds');
const { SENT_STATES, refundOrderOnce: settleRefund, transitionEngineState } = require('./settlement');
const { TRACKED_FIELDS, openAdapter, findAtProvider, applyStatus } = require('./tracking');

const MIN_NOTE_LENGTH = 5;
const RESOLVABLE_STATES = [ENGINE_STATE.UNKNOWN, ENGINE_STATE.MANUAL, ENGINE_STATE.UNAVAILABLE];

const invalidInput = (message) => new EngineError(ENGINE_ERROR_CODE.INVALID_INPUT, message);
const invalidState = (message) => new EngineError(ENGINE_ERROR_CODE.INVALID_STATE, message);

async function readOrder(orderId, fields = TRACKED_FIELDS) {
  const order = await Order.findById(orderId).select(fields).lean();
  if (!order) throw new EngineError(ENGINE_ERROR_CODE.NOT_FOUND, 'Commande introuvable');
  return order;
}

function assertOpen(order) {
  if (!LOCAL_ACTIVE_STATUSES.includes(order.status)) {
    throw invalidState(`Action impossible : la commande est « ${order.status} ». Seule une commande « En cours » peut être reprise.`);
  }
}

/** Lit maintenant la commande chez le fournisseur et applique ce qu'il répond. */
async function readNow(order, source) {
  const supplier = await openAdapter(order.providerId);
  const result = await findAtProvider(order, supplier);
  const { changed } = result ? await applyStatus(order, result, { supplier, source }) : { changed: false };
  const { providerState } = await readOrder(order._id, 'providerState');
  return { result, changed, engineState: providerState };
}

async function checkOrderNow(orderId) {
  const order = await readOrder(orderId);
  if (TERMINAL_ENGINE_STATES.includes(order.providerState)) return { engineState: order.providerState, providerStatus: null, changed: false };
  if (!SENT_STATES.includes(order.providerState)) throw invalidState('Cette commande n\'a pas encore été envoyée au fournisseur.');
  assertOpen(order);
  const { result, changed, engineState } = await readNow(order, 'status');
  return { engineState, providerStatus: result ? result.status : null, changed };
}

async function reconcileUnknownOrder(orderId) {
  const order = await readOrder(orderId);
  if (order.providerState !== ENGINE_STATE.UNKNOWN) throw invalidState(`Recherche inutile : l'état de la commande est déjà connu (${order.providerState}).`);
  assertOpen(order);
  const { result, engineState } = await readNow(order, 'reconciliation');
  return result
    ? { resolved: true, engineState, message: `Commande retrouvée chez le fournisseur : ${result.rawStatus}` }
    : { resolved: false, engineState, message: 'Commande non trouvée chez le fournisseur' };
}

/**
 * Ce que l'admin a constaté chez le fournisseur. Le client n'en voit rien : la commande reste « En cours »
 * jusqu'à ce qu'elle soit terminée, renvoyée ou remboursée.
 */
async function resolveOrderManually(orderId, { decision, providerOrderUuid, note, adminId }) {
  if (!note || note.trim().length < MIN_NOTE_LENGTH) throw invalidInput(`Une note justificative est requise (${MIN_NOTE_LENGTH} caractères au moins).`);
  if (!adminId) throw invalidInput('adminId requis');

  const order = await readOrder(orderId);
  assertOpen(order);
  if (!RESOLVABLE_STATES.includes(order.providerState)) {
    throw invalidState(order.providerState === ENGINE_STATE.PLACING
      ? 'Cette commande est en cours d\'envoi au fournisseur. Réessayez dans quelques minutes.'
      : `Résolution manuelle impossible dans l'état « ${order.providerState} ».`);
  }

  const target = await targetOf(decision, order, providerOrderUuid);
  const { transitioned, order: updated } = await transitionEngineState(orderId, {
    from: order.providerState,
    to: target.state,
    filter: { status: order.status },
    extraSet: { providerLockedUntil: null, ...target.set },
    eventType: 'admin',
    eventMessage: `${decision} : ${note.trim()}`,
    actorId: adminId,
  });
  if (!transitioned) throw invalidState('La commande a changé entre-temps. Actualisez puis réessayez.');
  return { engineState: updated.providerState };
}

async function targetOf(decision, order, providerOrderUuid) {
  switch (decision) {
    case 'attach_uuid': {
      if (!providerOrderUuid) throw invalidInput('L\'identifiant de la commande chez le fournisseur est requis.');
      const other = await Order.findOne({ providerId: order.providerId, providerOrderUuid, _id: { $ne: order._id } }).select('_id').lean();
      if (other) throw invalidInput(`Cet identifiant appartient déjà à la commande ${String(other._id).slice(-6).toUpperCase()} : son résultat serait livré à deux clients.`);
      return {
        state: ENGINE_STATE.SUBMITTED,
        set: { providerOrderUuid, providerWorkflow: 'polling', providerPollCount: 0, providerUnavailableCount: 0, providerLastError: null, providerNextActionAt: new Date() },
      };
    }
    case 'confirm_not_placed':
      return { state: ENGINE_STATE.NOT_PLACED, set: { providerTerminalAt: new Date(), providerNextActionAt: null } };
    case 'take_over':
      return { state: ENGINE_STATE.MANUAL, set: { providerNextActionAt: null } };
    default:
      throw invalidInput(`Décision inconnue : ${decision}`);
  }
}

/** Renvoi d'une commande dont on SAIT qu'elle n'a pas été reçue par le fournisseur, et qui n'est pas remboursée. */
async function requeueOrder(orderId, { adminId, note } = {}) {
  const order = await readOrder(orderId, 'status providerState providerAttempt providerReferenceId refundPending');
  if (isRefunded(order) || order.refundPending) throw invalidState('Cette commande a été remboursée : elle ne peut pas être renvoyée. Le client doit en passer une nouvelle.');
  if (order.status === LOCAL_STATUS.DONE) throw invalidState('Cette commande est terminée.');

  const { providerState: state } = order;
  const neverSent = state === ENGINE_STATE.RETRY_WAIT || (state === ENGINE_STATE.MANUAL && !order.providerReferenceId);
  if (!neverSent && state !== ENGINE_STATE.NOT_PLACED) {
    throw invalidState('Renvoi refusé : rien ne prouve que cette commande n\'a pas été reçue par le fournisseur. Elle pourrait être achetée deux fois.');
  }

  const { transitioned, order: updated } = await transitionEngineState(orderId, {
    from: state,
    to: ENGINE_STATE.QUEUED,
    filter: { status: order.status, refundPending: { $ne: true }, providerReferenceId: order.providerReferenceId ?? null },
    extraSet: {
      status: LOCAL_STATUS.IN_PROGRESS,
      // Déjà refusée une fois : nouvelle tentative, donc nouvelle référence chez le fournisseur.
      providerAttempt: (order.providerAttempt || 1) + (state === ENGINE_STATE.NOT_PLACED ? 1 : 0),
      ...(state === ENGINE_STATE.NOT_PLACED ? { providerReferenceId: null, providerTerminalAt: null } : {}),
      providerPlacementErrors: 0,
      providerLastError: null,
      providerNextActionAt: new Date(),
    },
    eventType: 'admin',
    eventMessage: note || 'Renvoi demandé par un admin',
    actorId: adminId,
  });
  if (!transitioned) throw invalidState('La commande a changé entre-temps. Actualisez puis réessayez.');
  return { engineState: updated.providerState };
}

async function refundOrderOnce(orderId, { reason, adminId } = {}) {
  if (!reason) throw invalidInput('Une raison est requise pour le remboursement');
  const result = await settleRefund(orderId, { reason, adminId });
  if (result.error) throw invalidState(result.error);
  return result;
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
