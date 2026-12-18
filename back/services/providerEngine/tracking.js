'use strict';
// Suivi d'une commande déjà envoyée : lire son statut chez le fournisseur, puis l'appliquer.
// Le worker et les actions de l'admin passent par ici : une seule façon de lire et d'appliquer.

const Order = require('../../models/Order');
const Provider = require('../../models/Provider');
const { adapterFor } = require('../providers');
const { EngineError, ENGINE_ERROR_CODE } = require('./errors');
const { readDecision, READ_ACTION } = require('../providers/core/errors');
const { ENGINE_STATE, PROVIDER_STATUS, engineStateForProviderStatus, isProviderStatusTerminal } = require('../providers/core/states');
const { SENT_STATES, deliverOrder, recordEvent } = require('./settlement');
const { pauseProvider } = require('./health');
const { alertOnce, day } = require('./alerts');

const MINUTE = 60_000;
const POLL_STEP_MS = 2 * MINUTE;
const DEFAULT_INTERVAL_MIN = 15;
const PAUSED_POLL_MS = 15 * MINUTE;
const SILENCE_ALERT_AFTER = 20; // lectures sans réponse d'affilée (environ 4 heures)

const TRACKED_FIELDS = '_id status providerId providerState providerStatus providerOrderUuid providerReferenceId providerWorkflow providerPollCount providerUnavailableCount serviceDetails.name';

const short = (orderId) => String(orderId).slice(-6).toUpperCase();

/** @throws {ProviderError} clé illisible, adresse invalide */
function contextOf(provider) {
  const adapter = adapterFor(provider);
  return { provider, adapter, ctx: adapter.createContext(provider) };
}

/** @throws {EngineError|ProviderError} */
async function openAdapter(providerId) {
  const provider = await Provider.findById(providerId).lean();
  if (!provider) throw new EngineError(ENGINE_ERROR_CODE.NOT_FOUND, 'Fournisseur introuvable');
  return contextOf(provider);
}

/** Retrouve la commande chez le fournisseur : par son numéro de suivi, sinon par notre référence. */
async function findAtProvider(order, { adapter, ctx }) {
  let failure = null;
  if (order.providerOrderUuid) {
    try {
      const found = await adapter.getOrderStatus(ctx, { providerOrderUuid: order.providerOrderUuid, referenceId: order.providerReferenceId });
      if (found && found.found) return found;
    } catch (err) { failure = err; }
  }
  if (order.providerReferenceId && adapter.lookupByReference) {
    const found = (await adapter.lookupByReference(ctx, [order.providerReferenceId])).get(order.providerReferenceId);
    if (found && found.found) return found;
  }
  if (failure) throw failure;
  return null;
}

/** Prochaine lecture : de plus en plus espacée, jusqu'à l'« Intervalle de vérification » réglé par l'admin. */
function nextPoll(order, { now, supplier, minimumMs = 0 }) {
  const tracking = (supplier && supplier.provider.trackingConfig) || {};
  const interval = Math.max(1, tracking.pollingIntervalMinutes || DEFAULT_INTERVAL_MIN) * MINUTE;
  const step = Math.min(POLL_STEP_MS * ((order.providerPollCount || 0) + 1), interval);
  return new Date(now.getTime() + Math.max(step, minimumMs));
}

const stillTracked = (order) => ({ _id: order._id, providerState: { $in: SENT_STATES } });

/**
 * Applique un statut lu chez le fournisseur.
 * @param {Object} order champs TRACKED_FIELDS
 * @param {Object} result StatusResult (services/providers/contracts.js)
 * @param {{supplier:Object, now?:Date, source?:string}} context
 * @returns {Promise<{changed:boolean}>}
 */
async function applyStatus(order, result, { supplier, now = new Date(), source = 'status' }) {
  const rawStatus = result.rawStatus ?? null;
  const engineState = engineStateForProviderStatus(result.status)
    || (order.providerState === ENGINE_STATE.UNKNOWN ? ENGINE_STATE.SUBMITTED : order.providerState);
  const isNews = rawStatus !== (order.providerStatus ?? null) || engineState !== order.providerState;

  if (isNews) {
    await recordEvent({
      providerId: order.providerId, orderId: order._id, type: source, outcome: engineState, providerStatus: rawStatus,
      stateBefore: order.providerState, stateAfter: engineState, message: `Statut : ${rawStatus}`, details: result.raw || null,
    });
  }
  if (result.status === PROVIDER_STATUS.UNRECOGNIZED) {
    await alertOnce({
      providerId: order.providerId, orderId: order._id, key: `status-${order._id}-${String(rawStatus).slice(0, 60)}`,
      title: 'Statut fournisseur inconnu',
      message: `Commande ${short(order._id)} : le fournisseur annonce « ${rawStatus} », que le site ne connaît pas. La commande reste suivie ; vérifiez-la chez le fournisseur.`,
    });
  }

  if (isProviderStatusTerminal(result.status)) {
    const { delivered } = await deliverOrder(order._id, {
      status: engineState, replay: result.replay, amount: result.amount, currency: result.currency,
      providerOrderUuid: result.providerOrderUuid, raw: result.raw,
    });
    return { changed: delivered };
  }
  if (result.status === PROVIDER_STATUS.UNAVAILABLE) {
    await markUnavailable(order, { now, supplier });
    return { changed: isNews };
  }

  await Order.updateOne(stillTracked(order), {
    $set: {
      providerState: engineState,
      providerStatus: rawStatus,
      providerUnavailableCount: 0,
      providerLastError: null,
      providerLastPolledAt: now,
      providerNextActionAt: nextPoll(order, { now, supplier }),
      ...(order.providerWorkflow ? {} : { providerWorkflow: 'polling' }),
      ...(result.providerOrderUuid ? { providerOrderUuid: result.providerOrderUuid } : {}),
    },
    $inc: { providerPollCount: 1 },
  });
  return { changed: isNews };
}

/** Statut illisible pour l'instant : la commande attend. Ce n'est jamais un échec. */
async function markUnavailable(order, { now, supplier = null, message = null, minimumMs = 0 }) {
  const count = (order.providerUnavailableCount || 0) + 1;
  await Order.updateOne(stillTracked(order), {
    $set: {
      providerState: order.providerState === ENGINE_STATE.UNKNOWN ? ENGINE_STATE.UNKNOWN : ENGINE_STATE.UNAVAILABLE,
      providerUnavailableCount: count,
      providerLastPolledAt: now,
      providerNextActionAt: nextPoll(order, { now, supplier, minimumMs }),
      ...(message ? { providerLastError: message } : {}),
    },
    $inc: { providerPollCount: 1 },
  });
  if (count >= SILENCE_ALERT_AFTER) {
    await alertOnce({
      providerId: order.providerId, orderId: order._id, key: `silent-${order._id}-${day(now)}`,
      title: 'Commande sans nouvelles du fournisseur',
      message: `Commande ${short(order._id)} : son statut est illisible depuis ${count} essais${message ? ` (${message})` : ''}. Vérifiez-la chez le fournisseur.`,
    });
  }
}

/** Lecture en échec : on réessaiera ; une connexion refusée met le fournisseur en pause. */
async function readFailed(order, err, { now, supplier = null }) {
  const decision = readDecision(err);
  const refused = decision.action === READ_ACTION.PAUSE_PROVIDER;
  if (refused) await pauseProvider(order.providerId, 'auth_failed', err.message);
  await markUnavailable(order, { now, supplier, message: err.message, minimumMs: refused ? PAUSED_POLL_MS : decision.delayMs });
}

module.exports = { TRACKED_FIELDS, short, contextOf, openAdapter, findAtProvider, applyStatus, markUnavailable, readFailed };
