'use strict';
// Met une commande en file (queued) de façon atomique.

const Order = require('../../models/Order');
const ProviderEvent = require('../../models/ProviderEvent');
const { ENGINE_STATE, LOCAL_ACTIVE_STATUSES } = require('../providers/core/states');
const { EngineError, ENGINE_ERROR_CODE } = require('./errors');

/** Champs qui confient une commande au moteur : posés dès la création, ou après coup par enqueueOrder. */
const engineStart = ({ providerId, providerServiceCode }) => ({
  providerId,
  providerProductId: String(providerServiceCode),
  providerState: ENGINE_STATE.QUEUED,
  providerAttempt: 1,
  providerNextActionAt: new Date(),
  providerReferenceId: null,
  providerOrderUuid: null,
});

const recordEnqueued = ({ orderId, providerId, providerServiceCode }) => ProviderEvent.create({
  providerId,
  orderId,
  type: 'enqueued',
  outcome: ENGINE_STATE.QUEUED,
  stateBefore: null,
  stateAfter: ENGINE_STATE.QUEUED,
  message: `Commande mise en file pour ${providerServiceCode}`,
}).catch(() => {});

async function enqueueOrder(orderId, { providerId, providerServiceCode }) {
  if (!orderId) throw new EngineError(ENGINE_ERROR_CODE.INVALID_INPUT, 'orderId requis');
  if (!providerId) throw new EngineError(ENGINE_ERROR_CODE.INVALID_INPUT, 'providerId requis');
  if (!providerServiceCode) throw new EngineError(ENGINE_ERROR_CODE.INVALID_INPUT, 'providerServiceCode requis');

  const order = await Order.findById(orderId).select('providerState status userId serviceDetails').lean();
  if (!order) throw new EngineError(ENGINE_ERROR_CODE.NOT_FOUND, `Commande introuvable : ${orderId}`);

  if (order.providerState !== null && order.providerState !== undefined) {
    return { queued: false, reason: `Déjà dans le moteur (état : ${order.providerState})` };
  }
  if (!LOCAL_ACTIVE_STATUSES.includes(order.status)) {
    return { queued: false, reason: `Statut local non actif : ${order.status}` };
  }

  const updated = await Order.findOneAndUpdate(
    { _id: orderId, providerState: null, status: { $in: LOCAL_ACTIVE_STATUSES } },
    { $set: engineStart({ providerId, providerServiceCode }) },
    { returnDocument: 'before' },
  );

  if (!updated) return { queued: false, reason: 'Transition atomique échouée (état concurrent)' };

  await recordEnqueued({ orderId, providerId, providerServiceCode });
  return { queued: true };
}

module.exports = { enqueueOrder, engineStart, recordEnqueued };
