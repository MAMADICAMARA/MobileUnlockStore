'use strict';
// Réception des callbacks fournisseurs (route publique).
// Un callback n'est JAMAIS une preuve : il avance seulement la prochaine lecture authentifiée.
// Exception : signature vérifiée ET aucune lecture possible → le statut annoncé peut être appliqué.

const crypto = require('crypto');
const Provider = require('../../models/Provider');
const Order = require('../../models/Order');
const ProviderEvent = require('../../models/ProviderEvent');
const { adapterFor } = require('../providers');
const { isProviderError, ERROR_KIND } = require('../providers/core/errors');
const { PROVIDER_STATUS } = require('../providers/core/states');
const { SENT_STATES } = require('./settlement');
const { TRACKED_FIELDS, applyStatus } = require('./tracking');

const MAX_ID_LENGTH = 200;

/** Identifiant reçu de l'extérieur : un texte court, jamais un objet (qui deviendrait un filtre MongoDB). */
const asId = (value) => (typeof value === 'string' || typeof value === 'number' ? String(value).slice(0, MAX_ID_LENGTH) : null);

async function handleFeedback(slug, { body, headers, rawBody, ip }) {
  const provider = await Provider.findOne({ slug: String(slug), isActive: true }).lean();
  if (!provider) return { httpStatus: 404, accepted: false };

  const adapter = adapterFor(provider);
  if (!adapter.parseFeedback) return { httpStatus: 200, accepted: false };

  let claim;
  try {
    claim = adapter.parseFeedback({ provider }, { body, headers, rawBody });
  } catch (err) {
    if (!isProviderError(err)) throw err;
    return { httpStatus: err.kind === ERROR_KIND.AUTH ? 401 : 400, accepted: false };
  }

  const uuid = asId(claim.providerOrderUuid);
  const reference = asId(claim.referenceId);
  if (!uuid && !reference) return { httpStatus: 200, accepted: false };

  const order = await Order.findOne({
    providerId: provider._id,
    $or: [...(uuid ? [{ providerOrderUuid: uuid }] : []), ...(reference ? [{ providerReferenceId: reference }] : [])],
  }).select(TRACKED_FIELDS).lean();
  if (!order) return { httpStatus: 200, accepted: false };

  const fingerprint = crypto.createHash('sha256').update(JSON.stringify([uuid, reference, claim.claimedStatus, claim.replayText])).digest('hex').slice(0, 24);
  const isNew = await ProviderEvent.create({
    providerId: provider._id,
    orderId: order._id,
    type: 'feedback',
    outcome: claim.claimedStatus || 'unknown',
    providerStatus: claim.claimedStatus,
    message: `Callback : statut annoncé ${claim.claimedStatus}`,
    dedupeKey: `feedback-${order._id}-${fingerprint}`,
    details: { ip, verified: claim.verified, claimedUuid: uuid, claimedReference: reference },
  }).then(() => true, (err) => {
    if (err.code !== 11000) throw err; // non enregistré : le fournisseur doit réessayer
    return false;
  });

  const canRead = adapter.capabilitiesOf({ provider }).orderStatus.available;
  if (claim.verified && !canRead && claim.claimedStatus && claim.claimedStatus !== PROVIDER_STATUS.UNRECOGNIZED) {
    // Appliqué même s'il est répété : un premier essai interrompu doit pouvoir aboutir (livraison idempotente).
    if (SENT_STATES.includes(order.providerState)) {
      await applyStatus(order, { status: claim.claimedStatus, rawStatus: claim.claimedStatus, replay: claim.replayText, providerOrderUuid: order.providerOrderUuid || uuid, raw: null }, { supplier: { provider }, source: 'status' });
    }
  } else if (isNew) {
    await Order.updateOne({ _id: order._id, providerState: { $in: SENT_STATES } }, { $set: { providerNextActionAt: new Date() } });
  }
  return { httpStatus: 200, accepted: true };
}

module.exports = { handleFeedback };
