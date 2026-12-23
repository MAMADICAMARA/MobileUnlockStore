'use strict';
// Boucle de travail séquentielle : un cycle complet avant le prochain setTimeout.
// Chaque cycle : verrous expirés → commandes à placer → commandes à suivre → issues inconnues.
//
// Règles tenues ici :
//  - seules les commandes encore « En cours » sont touchées : annulée ou finie à la main, elle ne part plus ;
//  - la plus anciennement due passe d'abord, et un fournisseur muet ne bloque pas les autres ;
//  - la référence est écrite dans la même opération que le verrou, AVANT l'envoi ;
//  - toute écriture vérifie que la commande n'a pas bougé entre-temps ; un incident = une alerte.

const Order = require('../../models/Order');
const Provider = require('../../models/Provider');
const ProviderCatalogItem = require('../../models/ProviderCatalogItem');
const { buildReference } = require('../providers/core/reference');
const { buildProviderFields, normalizeFieldDef } = require('../providers/core/fields');
const { placementDecision, PLACEMENT_DECISION, ERROR_KIND } = require('../providers/core/errors');
const { ENGINE_STATE, PLACEABLE_STATES, POLLABLE_STATES, RECONCILABLE_STATES, LOCAL_ACTIVE_STATUSES } = require('../providers/core/states');
const { openSecrets } = require('../../utils/orderSecrets');
const { notifyAllAdmins } = require('../../utils/notifications');
const { serviceNameOf } = require('../orderNotices');
const { markNotPlaced, transitionEngineState, recordEvent } = require('./settlement');
const { HOLD, holdFor, pauseProvider, remindWaiting, coolDown } = require('./health');
const { TRACKED_FIELDS, short, contextOf, openAdapter, findAtProvider, applyStatus, markUnavailable, readFailed } = require('./tracking');
const { alertOnce, day } = require('./alerts');
const { httpsCallbackBase } = require('./callbackUrl');
const { recordActualCost } = require('../finance/actualCost');

const MINUTE = 60_000;
const DEFAULT_INTERVAL_MS = 10_000;
const LOCK_MARGIN_MS = MINUTE;
const FIRST_READ_MS = MINUTE;
const UNEXPECTED_DELAY_MS = 5 * MINUTE;
const RETRY_DELAYS_S = [60, 300, 900];
const RECONCILE_DELAYS_MS = [2 * MINUTE, 10 * MINUTE, 30 * MINUTE, 60 * MINUTE, 360 * MINUTE];

const PLACED_FIELDS = `${TRACKED_FIELDS} userId serviceId catalogItemId userSubmittedData quantity providerProductId providerAttempt providerPlacementErrors`;

/** Renvoyé par une étape quand le fournisseur ne répond pas : ses autres commandes attendent le cycle suivant. */
const SILENT = Symbol('silent');

let workerTimer = null;
let workerRunning = false;

function startProviderWorker({ intervalMs = DEFAULT_INTERVAL_MS } = {}) {
  if (workerRunning) return;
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

/** @param {{now?:Date}} [options] heure imposée par les tests */
async function runWorkerTick({ now } = {}) {
  const clock = () => now || new Date();
  const recovered = await recoverExpiredLocks(clock());
  const placed = await eachDue({ states: PLACEABLE_STATES, limit: 20, fields: PLACED_FIELDS }, clock, placeOne);
  const polled = await eachDue({ states: POLLABLE_STATES, limit: 30, fields: TRACKED_FIELDS }, clock, pollOne);
  const reconciled = await eachDue({ states: RECONCILABLE_STATES, limit: 10, fields: TRACKED_FIELDS }, clock, reconcileOne);
  return { recovered, placed, polled, reconciled };
}

const dueNow = (states, now) => ({
  providerState: { $in: states },
  status: { $in: LOCAL_ACTIVE_STATUSES },
  $or: [{ providerNextActionAt: null }, { providerNextActionAt: { $lte: now } }],
});

async function eachDue({ states, limit, fields }, clock, work) {
  const orders = await Order.find(dueNow(states, clock())).sort({ providerNextActionAt: 1, createdAt: 1 }).limit(limit).select(fields).lean();
  const silent = new Set();
  let done = 0;
  for (const order of orders) {
    const supplier = String(order.providerId);
    if (silent.has(supplier)) continue;
    try {
      if (await work(order, clock()) === SILENT) silent.add(supplier);
      done++;
    } catch (err) {
      console.error(`[worker] ${work.name} ${order._id}:`, err.message);
      await postpone(order, clock(), UNEXPECTED_DELAY_MS, err.message).catch(() => {});
    }
  }
  return done;
}

const postpone = (order, now, delayMs, reason) => Order.updateOne(
  { _id: order._id, providerState: order.providerState },
  { $set: { providerNextActionAt: new Date(now.getTime() + delayMs), providerLastError: reason } },
);

/** Serveur arrêté pendant un envoi : la commande a pu être reçue. Elle n'est jamais renvoyée, on la recherche. */
async function recoverExpiredLocks(now) {
  const { modifiedCount } = await Order.updateMany(
    { providerState: ENGINE_STATE.PLACING, providerLockedUntil: { $lt: now } },
    { $set: { providerState: ENGINE_STATE.UNKNOWN, providerLockedUntil: null, providerNextActionAt: null, providerPollCount: 0, providerLastError: 'Envoi interrompu avant la réponse du fournisseur' } },
  );
  return modifiedCount || 0;
}

// ─── Placement ───────────────────────────────────────────────────────────────

async function placeOne(order, now) {
  const provider = await Provider.findById(order.providerId).lean();
  const hold = holdFor(provider, now);
  if (hold) return holdOrder(order, hold, now);

  let supplier;
  try {
    supplier = contextOf(provider);
  } catch (err) {
    await pauseProvider(provider._id, 'auth_failed', err.message);
    return postpone(order, now, 5 * MINUTE, err.message);
  }

  const request = await prepare(order, supplier);
  if (request.problem) return cannotSend(order, request);

  const orderId = String(order._id);
  const referenceId = buildReference(orderId, order.providerAttempt || 1);
  const timeoutMs = (provider.apiConfig && provider.apiConfig.placementTimeoutMs) || MINUTE;
  const sending = await Order.findOneAndUpdate(
    { _id: order._id, ...dueNow(PLACEABLE_STATES, now) },
    {
      $set: {
        providerState: ENGINE_STATE.PLACING,
        providerReferenceId: referenceId,
        providerSentAt: new Date(),
        providerLockedUntil: new Date(Date.now() + timeoutMs + LOCK_MARGIN_MS),
      },
    },
    { returnDocument: 'after' },
  ).select(PLACED_FIELDS).lean();
  if (!sending) return undefined; // annulée, ou prise par un autre serveur

  let result;
  try {
    const { cost, ...sent } = request;
    result = await supplier.adapter.placeOrder(supplier.ctx, { orderId, referenceId, ...sent });
  } catch (err) {
    return placementFailed(sending, supplier, request, err, now);
  }
  return placementAccepted(sending, request.workflow, result, now);
}

/**
 * Rien ne peut partir vers ce fournisseur. Sans envoi automatique, une commande nouvelle revient à l'admin
 * (l'activer ensuite ne la fera pas partir : elle a pu être achetée à la main entre-temps). Une commande
 * déjà prise en charge attend, et l'admin est prévenu une fois par jour, pas à chaque cycle.
 */
async function holdOrder(order, hold, now) {
  if (hold.kind === HOLD.OFF && order.providerState === ENGINE_STATE.QUEUED) {
    return handOver(order, { from: ENGINE_STATE.QUEUED, reason: hold.reason, sent: false });
  }
  await Order.updateOne(
    { _id: order._id, providerState: order.providerState },
    { $set: { providerState: ENGINE_STATE.RETRY_WAIT, providerNextActionAt: new Date(now.getTime() + hold.delayMs), providerLastError: hold.reason } },
  );
  if (hold.kind !== HOLD.COOL_DOWN) await remindWaiting(order.providerId, hold, now);
  return undefined;
}

/**
 * Ce qui sera envoyé, décidé avant tout envoi : champs du produit, quantité payée, mode de suivi.
 * @returns {Promise<Object>} requête de l'adaptateur + cost, ou { problem, refund } si l'envoi est impossible
 */
async function prepare(order, { provider, adapter, ctx }) {
  const item = order.catalogItemId
    ? await ProviderCatalogItem.findById(order.catalogItemId).lean()
    : await ProviderCatalogItem.findOne({ providerId: provider._id, $or: [{ externalId: order.providerProductId }, { externalUuid: order.providerProductId }] }).lean();

  const quantity = order.quantity || 1;
  const built = buildProviderFields({
    schema: ((item && item.fields) || []).map(normalizeFieldDef),
    schemaKnown: Boolean(item),
    fieldMapping: provider.fieldMapping,
    userData: openSecrets(order.userSubmittedData),
    quantity,
  });
  const quantityField = built.quantityField || (item && item.quantity && item.quantity.enabled ? 'Quantity' : null);

  // Un produit du catalogue a été commandé avec ses propres champs : s'ils ne conviennent plus, le client est
  // remboursé. Un service relié à la main se corrige dans ses réglages : l'admin reprend la commande.
  const problems = [
    ...built.missing.map((name) => `« ${name} » manquant`),
    ...built.invalid.map(({ name, reason }) => `« ${name} » : ${reason}`),
    ...built.unmapped.map((name) => `« ${name} » n'est relié à aucun champ du fournisseur`),
    ...(quantity > 1 && !quantityField ? [`le fournisseur ne reçoit pas de quantité pour ce produit (${quantity} payés)`] : []),
  ];
  if (problems.length) return { problem: `données à corriger : ${problems.join(', ')}`, refund: Boolean(order.catalogItemId) };

  const caps = adapter.capabilitiesOf(ctx);
  const callbackBase = (process.env.PROVIDER_CALLBACK_BASE_URL || '').replace(/\/+$/, '');
  const feedback = caps.feedback || {};
  // Fournisseur réglé en callback (Dhru sans order_status) : sans adresse HTTPS, rien ne part, jamais de repli en polling.
  if (feedback.callbackRequired && !httpsCallbackBase()) {
    return { problem: `${provider.name} attend une adresse de retour HTTPS (mode callback) : renseignez PROVIDER_CALLBACK_BASE_URL avec l'adresse publique https du serveur`, refund: false };
  }
  const base = feedback.callbackRequired ? httpsCallbackBase() : callbackBase;
  const feedbackUrl = feedback.callback && base ? `${base}/api/provider-feedback/${provider.slug}` : null;
  const workflow = feedbackUrl || feedback.configuredAtSupplier ? 'callback' : 'polling';
  if (workflow === 'polling' && !caps.orderStatus.available) {
    return { problem: `aucun moyen de suivre une commande chez ${provider.name} (ni adresse de statut, ni webhook signé)`, refund: false };
  }

  return {
    productCode: order.providerProductId,
    fields: built.fields,
    quantityField,
    quantity,
    workflow,
    feedbackUrl,
    cost: item && item.price !== null && item.price !== undefined ? item.price * quantity : null,
  };
}

async function cannotSend(order, { problem, refund }) {
  if (refund) return markNotPlaced(String(order._id), { reason: problem });
  return handOver(order, { from: PLACEABLE_STATES, reason: problem, sent: false });
}

/**
 * Le moteur s'arrête et l'admin prend la suite ; pour le client, la commande reste « En cours ».
 * sent : la commande a pu être reçue. Sinon sa référence est effacée, ce qui autorise un renvoi.
 */
async function handOver(order, { from, reason, sent }) {
  const { transitioned } = await transitionEngineState(String(order._id), {
    from,
    to: ENGINE_STATE.MANUAL,
    filter: { status: { $in: LOCAL_ACTIVE_STATUSES } },
    extraSet: { providerLockedUntil: null, providerNextActionAt: null, providerLastError: reason, ...(sent ? {} : { providerReferenceId: null }) },
    eventType: 'placement',
    eventMessage: `Reprise à la main : ${reason}`,
  });
  if (!transitioned) return;
  await notifyAllAdmins({
    title: 'Commande payée à traiter à la main',
    message: `Commande ${short(order._id)} (« ${serviceNameOf(order)} ») : ${reason}. ${sent
      ? 'Elle a été achetée chez le fournisseur : retrouvez-la chez lui avant toute autre action.'
      : 'Elle n\'est pas partie : réalisez-la puis passez-la à « Terminé », ou corrigez le réglage puis cliquez sur « Renvoyer ».'}`,
    type: 'error',
  });
}

const describe = (err) => (err.providerMessage && err.providerMessage !== err.message ? `${err.message} — ${err.providerMessage}` : String(err.message || err));

async function placementFailed(order, { provider, adapter, ctx }, request, err, now) {
  const { decision, delayMs, pauseReason } = placementDecision(err);
  const reason = describe(err);
  const from = ENGINE_STATE.PLACING;

  switch (decision) {
    case PLACEMENT_DECISION.NOT_PLACED:
      await markNotPlaced(String(order._id), { reason });
      return undefined;

    case PLACEMENT_DECISION.MANUAL:
      await handOver(order, { from, reason, sent: false });
      return undefined;

    case PLACEMENT_DECISION.REQUEUE: {
      if (await accountIsFine(err, { adapter, ctx }, request.cost)) {
        await markNotPlaced(String(order._id), { reason });
        return undefined;
      }
      await waitAgain(order, { delayMs: 5 * MINUTE, reason, now });
      await pauseProvider(provider._id, pauseReason === 'insufficient_funds' ? 'insufficient_funds' : 'auth_failed', reason);
      return SILENT;
    }

    case PLACEMENT_DECISION.RETRY: {
      if (err.kind === ERROR_KIND.RATE_LIMITED) { // rien à reprocher à la commande : aucun essai compté
        await waitAgain(order, { delayMs, reason, now });
        return SILENT;
      }
      if (err.kind === ERROR_KIND.UNSENT) await coolDown(provider._id, now);
      const errors = (order.providerPlacementErrors || 0) + 1;
      const { maxRetries = 3, retryDelays } = provider.retryConfig || {};
      if (errors > maxRetries) {
        await markNotPlaced(String(order._id), { reason: `${reason} (${errors} essais)` });
      } else {
        const delays = retryDelays && retryDelays.length ? retryDelays : RETRY_DELAYS_S;
        await waitAgain(order, { delayMs: Math.max(delayMs || 0, delays[Math.min(errors, delays.length) - 1] * 1000), reason, now, errors });
      }
      return err.kind === ERROR_KIND.UNSENT ? SILENT : undefined;
    }

    default: // peut-être reçue, donc peut-être achetée : jamais de renvoi, on la recherche
      await transitionEngineState(String(order._id), {
        from, to: ENGINE_STATE.UNKNOWN,
        extraSet: { providerLockedUntil: null, providerPollCount: 0, providerNextActionAt: new Date(now.getTime() + RECONCILE_DELAYS_MS[0]), providerLastError: reason },
        eventType: 'placement', eventMessage: `Issue inconnue : ${reason}`,
      });
      await coolDown(provider._id, now);
      return SILENT;
  }
}

/** Rien n'a été reçu : la même commande repartira, avec la même référence. */
const waitAgain = (order, { delayMs, reason, now, errors }) => Order.updateOne(
  { _id: order._id, providerState: ENGINE_STATE.PLACING },
  {
    $set: {
      providerState: ENGINE_STATE.RETRY_WAIT, providerLockedUntil: null, providerLastError: reason,
      providerNextActionAt: new Date(now.getTime() + delayMs),
      ...(errors === undefined ? {} : { providerPlacementErrors: errors }),
    },
  },
);

/** Un refus peut ressembler à un problème de compte sans en être un (« minimum credit »…) : le compte tranche. */
async function accountIsFine(err, { adapter, ctx }, cost) {
  try {
    const account = await adapter.getAccount(ctx);
    if (account.checked === false) return false;
    if (err.kind !== ERROR_KIND.INSUFFICIENT_FUNDS) return true;
    return cost !== null && account.balance !== null && account.balance >= cost;
  } catch {
    return false;
  }
}

async function placementAccepted(order, workflow, result, now) {
  if (!result.providerOrderUuid && workflow !== 'callback') {
    await handOver(order, { from: ENGINE_STATE.PLACING, reason: 'acceptée par le fournisseur, mais sa réponse ne contient aucun numéro de suivi', sent: true });
    return;
  }
  const trace = `commande ${order._id}, référence ${order.providerReferenceId}, suivi ${result.providerOrderUuid}`;
  let saved;
  try {
    ({ modifiedCount: saved } = await Order.updateOne(
      { _id: order._id, providerReferenceId: order.providerReferenceId, providerState: { $in: [ENGINE_STATE.PLACING, ENGINE_STATE.UNKNOWN] } },
      {
        $set: {
          providerState: ENGINE_STATE.SUBMITTED,
          providerOrderUuid: result.providerOrderUuid,
          providerAmount: result.amount,
          providerCurrency: result.currency,
          providerWorkflow: workflow,
          providerLockedUntil: null,
          providerLastError: null,
          providerPollCount: 0,
          providerUnavailableCount: 0,
          providerNextActionAt: new Date(now.getTime() + FIRST_READ_MS),
        },
      },
    ));
  } catch (err) {
    console.error(`[worker] ⚠️ Acceptée par le fournisseur mais non enregistrée (${trace}) :`, err.message);
    return; // le verrou expirera, puis la commande sera recherchée par sa référence
  }

  await recordEvent({
    providerId: order.providerId, orderId: order._id, type: 'placement', outcome: ENGINE_STATE.SUBMITTED,
    stateBefore: ENGINE_STATE.PLACING, stateAfter: ENGINE_STATE.SUBMITTED, message: `Placé : uuid=${result.providerOrderUuid}`, details: result.raw,
  });
  if (saved && result.amount != null) await recordActualCost(order._id); // coût réel connu dès l'acceptation
  if (!saved) {
    await alertOnce({
      providerId: order.providerId, orderId: order._id, key: `late-${order.providerReferenceId}`,
      title: 'Commande acceptée trop tard',
      message: `Le fournisseur a accepté la ${trace}, alors qu'elle était déjà fermée sur le site. Demandez-lui de l'annuler.`,
      type: 'error',
    });
  }
}

// ─── Suivi ───────────────────────────────────────────────────────────────────

async function pollOne(order, now) {
  let supplier = null;
  let result;
  try {
    supplier = await openAdapter(order.providerId);
    result = await findAtProvider(order, supplier);
  } catch (err) {
    await readFailed(order, err, { now, supplier });
    return SILENT;
  }
  if (result) await applyStatus(order, result, { now, supplier });
  else await markUnavailable(order, { now, supplier });
  return undefined;
}

async function reconcileOne(order, now) {
  let reason = 'introuvable chez le fournisseur';
  try {
    const supplier = await openAdapter(order.providerId);
    const result = await findAtProvider(order, supplier);
    if (result) {
      await applyStatus(order, result, { now, supplier, source: 'reconciliation' });
      return;
    }
  } catch (err) {
    reason = err.message;
  }

  const tries = order.providerPollCount || 0;
  await Order.updateOne(
    { _id: order._id, providerState: ENGINE_STATE.UNKNOWN },
    {
      $set: { providerNextActionAt: new Date(now.getTime() + RECONCILE_DELAYS_MS[Math.min(tries, RECONCILE_DELAYS_MS.length - 1)]), providerLastPolledAt: now },
      $inc: { providerPollCount: 1 },
    },
  );
  await alertOnce({
    providerId: order.providerId, orderId: order._id, key: `unknown-${order._id}-${day(now)}`,
    title: 'Commande à vérifier chez le fournisseur',
    message: `L'envoi de la commande ${short(order._id)} (« ${serviceNameOf(order)} ») n'a pas été confirmé (${reason}). Elle a pu être achetée : cherchez la référence ${order.providerReferenceId || 'de la commande'} chez le fournisseur, puis indiquez ce que vous avez trouvé avec « Résoudre manuellement » (tableau de bord fournisseurs).`,
    type: 'error',
  });
}

module.exports = { startProviderWorker, stopProviderWorker, runWorkerTick };
