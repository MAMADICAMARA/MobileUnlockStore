// Actions proposées sur une commande fournisseur : uniquement celles que le moteur accepte
// (back/services/providerEngine/admin.js et settlement.js, comparés par tests/regression/regles.test.js).
import { statusOf } from './orderStatus';

const OPEN = ['En cours'];
const REFUNDED = ['Annulé', 'Remboursé'];

export const providerActions = (order) => {
  const state = order?.providerState;
  const status = statusOf(order);
  const open = OPEN.includes(status);
  const settled = REFUNDED.includes(status) || status === 'Terminé' || Boolean(order?.refundPending);
  return {
    check:     open && ['unknown', 'submitted', 'processing', 'unavailable'].includes(state),
    reconcile: open && state === 'unknown',
    resolve:   open && ['unknown', 'manual', 'unavailable'].includes(state),
    retry:     !settled && (['retry_wait', 'not_placed'].includes(state) || (state === 'manual' && !order.providerReferenceId)),
    refund:    !settled && ['rejected', 'not_placed', 'manual'].includes(state),
  };
};
