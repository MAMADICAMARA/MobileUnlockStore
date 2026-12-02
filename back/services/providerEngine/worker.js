'use strict';
// Boucle de travail séquentielle : un cycle complet avant le prochain setTimeout.
// Chaque tick : (1) récupère les verrous expirés, (2) place les commandes dues,
// (3) sonde les commandes suivies, (4) réconcilie les commandes inconnues.

const Order = require('../../models/Order');
const Provider = require('../../models/Provider');
const ProviderEvent = require('../../models/ProviderEvent');
const { adapterFor } = require('../providers');
const { buildReference } = require('../providers/core/reference');
const { buildProviderFields, normalizeFieldDef } = require('../providers/core/fields');
const { placementDecision, readDecision, ProviderError, ERROR_KIND } = require('../providers/core/errors');
const { ENGINE_STATE, PROVIDER_STATUS, PLACEABLE_STATES, POLLABLE_STATES, RECONCILABLE_STATES, engineStateForProviderStatus, localStatusForEngineState, LOCAL_STATUS } = require('../providers/core/states');
const { redact } = require('../providers/core/redact');
const { notifyAllAdmins } = require('../notify');
const { deliverOrder, markNotPlaced, transitionEngineState } = require('./settlement');

const LOCK_DURATION_MS = 90_000;
const DEFAULT_INTERVAL_MS = 10_000;
const RETRY_DELAY_MS = 15 * 60 * 1000;
const POLL_INITIAL_MS = 60_000;
const POLL_STEP_MS = 120_000;
const POLL_MAX_MS = 30 * 60 * 1000;
const UNAVAILABLE_BACKOFF_MS = 10 * 60 * 1000;
const MAX_PLACEMENT_ERRORS = 3;
const RECONCILE_DELAY_MS = 30 * 60 * 1000;

let workerTimer = null;
let workerRunning = false;

function startProviderWorker({ intervalMs = DEFAULT_INTERVAL_MS } = {}) {
  if (workerTimer) return;
  console.log(`✅ Moteur fournisseur démarré (tick: ${intervalMs}ms)`);
  const tick = async () => {
    try { await runWorkerTick(); } catch (e) { console.error('[worker] erreur cycle:', e.message); }
    if (workerRunning) workerTimer = setTimeout(tick, intervalMs);
  };
  workerRunning = true;
  workerTimer = setTimeout(tick, 0);
}

async function stopProviderWorker() {
  workerRunning = false;
  if (workerTimer) { clearTimeout(workerTimer); workerTimer = null; }
}

async function runWorkerTick({ now = new Date() } = {}) {
  const recovered = await recoverExpiredLocks(now);
  const placed = await processPlaceable(now);
  const polled = await processPollable(now);
  const reconciled = await processReconcilable(now);
  return { recovered, placed, polled, reconciled };
}

async function recoverExpiredLocks(now) {
  const result = await Order.updateMany(
    { providerState: ENGINE_STATE.PLACING, providerLockedUntil: { $lt: now } },
    { $set: { providerState: ENGINE_STATE.UNKNOWN, providerLockedUntil: null, providerLastError: 'Verrou de placement expiré (crash probable)' } },
  );
  const count = result.modifiedCount || 0;
  if (count > 0) {
    notifyAllAdmins({ title: 'Verrous expirés', message: `${count} commande(s) passée(s) à l'état inconnu après expiration du verrou de placement.`, type: 'warning' }).catch(() => {});
  }
  return count;
}

async function processPlaceable(now) {
  const orders = await Order.find({
    providerState: { $in: PLACEABLE_STATES },
    $or: [{ providerNextActionAt: null }, { providerNextActionAt: { $lte: now } }],
  }).select('_id providerId providerProductId providerAttempt providerWorkflow userId serviceDetails').limit(20).lean();

  let placed = 0;
  for (const order of orders) {
    try { await placeOne(order, now); placed++; } catch (e) { console.error(`[worker] placeOne ${order._id}:`, e.message); }
  }
  return placed;
}

async function placeOne(order, now) {
  const orderId = String(order._id);
  const lockUntil = new Date(now.getTime() + LOCK_DURATION_MS);

  // Verrou atomique
  const locked = await Order.findOneAndUpdate(
    { _id: order._id, providerState: { $in: PLACEABLE_STATES }, $or: [{ providerNextActionAt: null }, { providerNextActionAt: { $lte: now } }] },
    { $set: { providerState: ENGINE_STATE.PLACING, providerLockedUntil: lockUntil } },
    { new: true },
  );
  if (!locked) return; // pris par un autre worker

  const provider = await Provider.findById(locked.providerId).lean();
  // Vérification sur champs directs (lean = pas de méthodes Mongoose)
  if (!provider || !provider.isActive || !provider.automationEnabled) {
    await Order.findByIdAndUpdate(order._id, { $set: { providerState: ENGINE_STATE.RETRY_WAIT, providerLockedUntil: null, providerNextActionAt: new Date(now.getTime() + RETRY_DELAY_MS), providerLastError: 'Fournisseur non automatisable (isActive ou automationEnabled manquant)' } });
    return;
  }

  const adapter = adapterFor(provider);
  const ctx = adapter.createContext(provider);

  // Construire la référence et les champs
  const attempt = locked.providerAttempt || 1;
  const referenceId = buildReference(orderId, attempt);

  // Persister la référence avant tout envoi
  const claimed = await Order.findOneAndUpdate(
    { _id: order._id, providerState: ENGINE_STATE.PLACING, providerReferenceId: { $in: [null, referenceId] } },
    { $set: { providerReferenceId: referenceId, providerSentAt: new Date() } },
    { new: true },
  );
  if (!claimed) {
    await Order.findByIdAndUpdate(order._id, { $set: { providerState: ENGINE_STATE.UNKNOWN, providerLockedUntil: null } });
    return;
  }

  // Champs utilisateur
  // Pour les commandes catalogue (catalogItemId), les données sont dans userSubmittedData
  // et ont déjà été validées contre item.fields à la création — on les passe directement.
  // Pour les services manuels, on utilise provider.fieldMapping (legacy).
  let fields, missing = [], invalid = [], quantityField = null;
  if (locked.catalogItemId) {
    const rawData = locked.userSubmittedData;
    fields = rawData instanceof Map ? Object.fromEntries(rawData) : (rawData || {});
  } else {
    const userData = (locked.serviceDetails && locked.serviceDetails.inputData) || {};
    const catalogFields = (provider.fieldMapping || []).map(normalizeFieldDef);
    ({ fields, missing, invalid, quantityField } = buildProviderFields({ schema: catalogFields, userData, quantity: (locked.serviceDetails && locked.serviceDetails.quantity) || 1 }));
    if (missing.length > 0 || invalid.length > 0) {
      await markNotPlaced(orderId, { reason: `Champs manquants: ${missing.join(', ')} | invalides: ${invalid.map(i => i.name).join(', ')}` });
      return;
    }
  }

  const caps = adapter.capabilitiesOf(ctx);
  const callbackBaseUrl = process.env.PROVIDER_CALLBACK_BASE_URL || '';
  const feedbackUrl = (caps.feedback && caps.feedback.callback && callbackBaseUrl)
    ? `${callbackBaseUrl}/api/provider-feedback/${provider.slug}`
    : null;
  // N'utiliser callback que si une URL est configurée, sinon polling
  const workflow = feedbackUrl ? 'callback' : 'polling';

  // Les adaptateurs natifs (dhru_fusion_pro, unlockrapide_pro) implémentent toujours getOrderStatus
  const NATIVE_POLLING_TYPES = new Set(['dhru_fusion_pro', 'unlockrapide_pro']);
  if (!caps.orderStatus.available && workflow !== 'callback' && !NATIVE_POLLING_TYPES.has(provider.integrationType)) {
    await markNotPlaced(orderId, { reason: 'order_status non disponible et callback URL non configurée' });
    return;
  }

  let result;
  try {
    result = await adapter.placeOrder(ctx, {
      orderId,
      referenceId,
      productCode: locked.providerProductId,
      fields,
      quantityField,
      quantity: (locked.serviceDetails && locked.serviceDetails.quantity) || 1,
      workflow,
      feedbackUrl,
    });
  } catch (err) {
    const decision = placementDecision(err);
    const errorMsg = err.message || String(err);

    if (decision.decision === 'retry') {
      const errors = (locked.providerPlacementErrors || 0) + 1;
      if (errors >= MAX_PLACEMENT_ERRORS) {
        await markNotPlaced(orderId, { reason: `Trop d'erreurs de placement (${errors}): ${errorMsg}` });
      } else {
        await Order.findByIdAndUpdate(order._id, { $set: { providerState: ENGINE_STATE.RETRY_WAIT, providerLockedUntil: null, providerNextActionAt: new Date(now.getTime() + (decision.retryAfterMs || RETRY_DELAY_MS)), providerPlacementErrors: errors, providerLastError: errorMsg } });
      }
    } else if (decision.decision === 'unknown') {
      await transitionEngineState(orderId, { from: ENGINE_STATE.PLACING, to: ENGINE_STATE.UNKNOWN, extraSet: { providerLockedUntil: null, providerNextActionAt: new Date(now.getTime() + RECONCILE_DELAY_MS), providerLastError: errorMsg }, eventType: 'placement', eventMessage: `Issue inconnue: ${errorMsg}` });
      notifyAllAdmins({ title: 'Commande à issue inconnue', message: `Commande ${orderId} : issue inconnue après placement. Vérification manuelle recommandée.`, type: 'warning' }).catch(() => {});
    } else if (decision.decision === 'not_placed') {
      await markNotPlaced(orderId, { reason: errorMsg });
    } else if (decision.decision === 'manual') {
      await transitionEngineState(orderId, { from: ENGINE_STATE.PLACING, to: ENGINE_STATE.MANUAL, extraSet: { providerLockedUntil: null, providerLastError: errorMsg, status: LOCAL_STATUS.FAILED }, eventType: 'admin', eventMessage: `Passage en manuel: ${errorMsg}` });
      notifyAllAdmins({ title: 'Commande en mode manuel', message: `Commande ${orderId} nécessite une intervention manuelle : ${errorMsg}`, type: 'error' }).catch(() => {});
    } else {
      // requeue / pause
      await transitionEngineState(orderId, { from: ENGINE_STATE.PLACING, to: ENGINE_STATE.RETRY_WAIT, extraSet: { providerLockedUntil: null, providerNextActionAt: new Date(now.getTime() + RETRY_DELAY_MS), providerLastError: errorMsg } });
    }
    return;
  }

  // Succès de placement
  await Order.findByIdAndUpdate(order._id, {
    $set: {
      providerState: ENGINE_STATE.SUBMITTED,
      providerOrderUuid: result.providerOrderUuid,
      providerAmount: result.amount,
      providerCurrency: result.currency,
      providerWorkflow: workflow,
      providerLockedUntil: null,
      providerNextActionAt: new Date(now.getTime() + POLL_INITIAL_MS),
    },
  });

  await ProviderEvent.create({
    providerId: locked.providerId,
    orderId,
    type: 'placement',
    outcome: ENGINE_STATE.SUBMITTED,
    stateBefore: ENGINE_STATE.PLACING,
    stateAfter: ENGINE_STATE.SUBMITTED,
    message: `Placé : uuid=${result.providerOrderUuid}`,
    details: result.raw,
  }).catch(() => {});
}

async function processPollable(now) {
  const orders = await Order.find({
    providerState: { $in: POLLABLE_STATES },
    $or: [{ providerNextActionAt: null }, { providerNextActionAt: { $lte: now } }],
    providerWorkflow: 'polling',
  }).select('_id providerId providerOrderUuid providerAttempt providerPollCount providerUnavailableCount trackingConfig').limit(30).lean();

  let polled = 0;
  for (const order of orders) {
    try { await pollOne(order, now); polled++; } catch (e) { console.error(`[worker] pollOne ${order._id}:`, e.message); }
  }
  return polled;
}

async function pollOne(order, now) {
  const orderId = String(order._id);
  const provider = await Provider.findById(order.providerId).lean();
  if (!provider) return;

  const adapter = adapterFor(provider);
  const ctx = adapter.createContext(provider);

  let statusResult;
  try {
    statusResult = await adapter.getOrderStatus(ctx, { providerOrderUuid: order.providerOrderUuid, referenceId: null });
  } catch (err) {
    const decision = readDecision(err);
    const nextActionAt = new Date(now.getTime() + (decision.retryAfterMs || POLL_STEP_MS));
    const unavailCount = (order.providerUnavailableCount || 0) + 1;

    if (decision.action === 'split') {
      // Pas de bulk ici (un seul ordre), on attend
      await Order.findByIdAndUpdate(order._id, { $set: { providerNextActionAt: nextActionAt, providerLastError: err.message } });
    } else if (decision.action === 'pause_provider') {
      notifyAllAdmins({ title: 'Fournisseur en pause', message: `Fournisseur ${provider.name} suspendu : ${err.message}`, type: 'warning' }).catch(() => {});
    } else {
      await Order.findByIdAndUpdate(order._id, {
        $set: {
          providerState: ENGINE_STATE.UNAVAILABLE,
          providerUnavailableCount: unavailCount,
          providerNextActionAt: nextActionAt,
          providerLastError: err.message,
        },
        $inc: { providerPollCount: 1 },
      });
    }
    return;
  }

  const pollCount = (order.providerPollCount || 0) + 1;

  if (!statusResult.found || statusResult.status === PROVIDER_STATUS.UNAVAILABLE) {
    const delay = Math.min(POLL_STEP_MS * pollCount, POLL_MAX_MS);
    await Order.findByIdAndUpdate(order._id, { $set: { providerState: ENGINE_STATE.UNAVAILABLE, providerNextActionAt: new Date(now.getTime() + delay), providerLastPolledAt: now }, $inc: { providerPollCount: 1 } });
    return;
  }

  if (statusResult.status === PROVIDER_STATUS.UNRECOGNIZED) {
    notifyAllAdmins({ title: 'Statut inconnu', message: `Commande ${orderId} : statut fournisseur non reconnu "${statusResult.rawStatus}"`, type: 'warning' }).catch(() => {});
    const delay = Math.min(POLL_STEP_MS * pollCount, POLL_MAX_MS);
    await Order.findByIdAndUpdate(order._id, { $set: { providerNextActionAt: new Date(now.getTime() + delay), providerLastPolledAt: now }, $inc: { providerPollCount: 1 } });
    return;
  }

  const engineState = engineStateForProviderStatus(statusResult.status);

  await ProviderEvent.create({
    providerId: order.providerId,
    orderId,
    type: 'status',
    outcome: engineState,
    providerStatus: statusResult.rawStatus,
    stateAfter: engineState,
    message: `Statut : ${statusResult.rawStatus}`,
    details: statusResult.raw,
  }).catch(() => {});

  if (statusResult.status === PROVIDER_STATUS.SUCCESS || statusResult.status === PROVIDER_STATUS.REJECTED) {
    await deliverOrder(orderId, {
      status: engineState,
      replay: statusResult.replay,
      amount: statusResult.amount,
      currency: statusResult.currency,
      providerOrderUuid: statusResult.providerOrderUuid,
      raw: statusResult.raw,
    });
  } else {
    const delay = Math.min(POLL_STEP_MS * pollCount, POLL_MAX_MS);
    await Order.findByIdAndUpdate(order._id, {
      $set: { providerState: engineState, providerNextActionAt: new Date(now.getTime() + delay), providerLastPolledAt: now },
      $inc: { providerPollCount: 1 },
    });
  }
}

async function processReconcilable(now) {
  const orders = await Order.find({
    providerState: { $in: RECONCILABLE_STATES },
    $or: [{ providerNextActionAt: null }, { providerNextActionAt: { $lte: now } }],
  }).select('_id providerId providerReferenceId providerOrderUuid').limit(10).lean();

  let reconciled = 0;
  for (const order of orders) {
    try { await reconcileOne(order, now); reconciled++; } catch (e) { console.error(`[worker] reconcileOne ${order._id}:`, e.message); }
  }
  return reconciled;
}

async function reconcileOne(order, now) {
  const orderId = String(order._id);
  const provider = await Provider.findById(order.providerId).lean();
  if (!provider) return;

  const adapter = adapterFor(provider);
  const ctx = adapter.createContext(provider);

  // Essayer par UUID si connu
  if (order.providerOrderUuid) {
    try {
      const sr = await adapter.getOrderStatus(ctx, { providerOrderUuid: order.providerOrderUuid });
      if (sr.found) {
        const engineState = engineStateForProviderStatus(sr.status);
        await ProviderEvent.create({ providerId: order.providerId, orderId, type: 'reconciliation', outcome: engineState, stateAfter: engineState, message: `Réconcilié par uuid: ${sr.rawStatus}` }).catch(() => {});
        if (sr.status === PROVIDER_STATUS.SUCCESS || sr.status === PROVIDER_STATUS.REJECTED) {
          await deliverOrder(orderId, { status: engineState, replay: sr.replay, providerOrderUuid: sr.providerOrderUuid, raw: sr.raw });
        } else {
          await Order.findByIdAndUpdate(order._id, { $set: { providerState: ENGINE_STATE.SUBMITTED, providerNextActionAt: new Date(now.getTime() + POLL_INITIAL_MS) } });
        }
        return;
      }
    } catch { /* essayer par référence */ }
  }

  // Essayer par référence
  if (order.providerReferenceId && adapter.lookupByReference) {
    try {
      const map = await adapter.lookupByReference(ctx, [order.providerReferenceId]);
      const sr = map.get(order.providerReferenceId);
      if (sr && sr.found) {
        const engineState = engineStateForProviderStatus(sr.status);
        await Order.findByIdAndUpdate(order._id, { $set: { providerOrderUuid: sr.providerOrderUuid } });
        await ProviderEvent.create({ providerId: order.providerId, orderId, type: 'reconciliation', outcome: engineState, stateAfter: engineState, message: `Réconcilié par référence: ${sr.rawStatus}` }).catch(() => {});
        if (sr.status === PROVIDER_STATUS.SUCCESS || sr.status === PROVIDER_STATUS.REJECTED) {
          await deliverOrder(orderId, { status: engineState, replay: sr.replay, providerOrderUuid: sr.providerOrderUuid, raw: sr.raw });
        } else {
          await Order.findByIdAndUpdate(order._id, { $set: { providerState: ENGINE_STATE.SUBMITTED, providerNextActionAt: new Date(now.getTime() + POLL_INITIAL_MS) } });
        }
        return;
      }
    } catch { /* laisser inconnu */ }
  }

  // Pas trouvé → prolonger la fenêtre et alerter l'admin
  await Order.findByIdAndUpdate(order._id, { $set: { providerNextActionAt: new Date(now.getTime() + RECONCILE_DELAY_MS) } });
  notifyAllAdmins({ title: 'Réconciliation impossible', message: `Commande ${orderId} reste à l'état inconnu — intervention manuelle recommandée.`, type: 'error' }).catch(() => {});
}

module.exports = { startProviderWorker, stopProviderWorker, runWorkerTick };
