'use strict';
// Réception des callbacks fournisseurs (route publique).
// Un callback n'est JAMAIS une preuve : il avance seulement la prochaine lecture authentifiée.
// Exception : verified === true ET orderStatus non disponible → le statut peut être appliqué.

const Provider = require('../../models/Provider');
const Order = require('../../models/Order');
const ProviderEvent = require('../../models/ProviderEvent');
const { adapterFor } = require('../providers');
const { isProviderError } = require('../providers/core/errors');
const { PROVIDER_STATUS, ENGINE_STATE, engineStateForProviderStatus } = require('../providers/core/states');
const { deliverOrder } = require('./settlement');
const crypto = require('crypto');

async function handleFeedback(slug, { body, headers, rawBody, ip }) {
  const provider = await Provider.findOne({ slug, isActive: true }).lean();
  if (!provider) return { httpStatus: 404, accepted: false };

  const adapter = adapterFor(provider);
  if (!adapter.parseFeedback) return { httpStatus: 200, accepted: false };

  let claim;
  try {
    claim = adapter.parseFeedback({ provider }, { body, headers, rawBody });
  } catch (err) {
    if (isProviderError(err) && err.kind === 'auth') return { httpStatus: 401, accepted: false };
    return { httpStatus: 400, accepted: false };
  }

  if (!claim || (!claim.providerOrderUuid && !claim.referenceId)) return { httpStatus: 200, accepted: false };

  // Trouver la commande
  const filter = {};
  if (claim.providerOrderUuid) filter.providerOrderUuid = claim.providerOrderUuid;
  else if (claim.referenceId) filter.providerReferenceId = claim.referenceId;

  const order = await Order.findOne({ ...filter, providerId: provider._id }).select('_id providerState providerId providerOrderUuid').lean();
  if (!order) return { httpStatus: 200, accepted: false };

  const orderId = String(order._id);
  const dedupeKey = `feedback-${orderId}-${claim.claimedStatus || 'unknown'}-${crypto.createHash('sha256').update(JSON.stringify(claim)).digest('hex').slice(0, 12)}`;

  const existing = await ProviderEvent.findOne({ providerId: provider._id, dedupeKey }).lean();
  if (existing) return { httpStatus: 200, accepted: true }; // idempotent

  await ProviderEvent.create({
    providerId: provider._id,
    orderId,
    type: 'feedback',
    outcome: claim.claimedStatus || 'unknown',
    providerStatus: claim.claimedStatus,
    message: `Callback : statut annoncé ${claim.claimedStatus}`,
    dedupeKey,
    details: { ip, claimedStatus: claim.claimedStatus, verified: claim.verified, referenceId: claim.referenceId },
  }).catch(() => {});

  const caps = provider.capabilities && provider.capabilities.orderStatus;
  const canApplyDirectly = claim.verified && caps && !caps.available;

  if (canApplyDirectly && claim.claimedStatus && [PROVIDER_STATUS.SUCCESS, PROVIDER_STATUS.REJECTED].includes(claim.claimedStatus)) {
    const engineState = engineStateForProviderStatus(claim.claimedStatus);
    await deliverOrder(orderId, { status: engineState, replay: claim.replayText, raw: null });
  } else {
    // Avancer la prochaine action au plus tôt (le worker pollea dès que possible)
    await Order.findOneAndUpdate(
      { _id: order._id, providerState: { $in: [ENGINE_STATE.SUBMITTED, ENGINE_STATE.PROCESSING, ENGINE_STATE.UNAVAILABLE] } },
      { $set: { providerNextActionAt: new Date() } },
    );
  }

  return { httpStatus: 200, accepted: true };
}

module.exports = { handleFeedback };
