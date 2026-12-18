// Décision d'un admin sur une commande : mêmes questions et mêmes règles sur toutes les pages.
// Le serveur reste seul juge (back/services/orderStatus.js) ; ce fichier évite de proposer ce qu'il refuserait.
import { statusOf } from './orderStatus';

// Copie de TRANSITIONS côté serveur, comparée par tests/regression/regles.test.js.
export const NEXT_STATUSES = {
  'En cours':  ['Terminé', 'Annulé', 'Échoué', 'Rejeté'],
  'Échoué':    ['En cours', 'Annulé'],
  'Rejeté':    ['En cours', 'Annulé'],
  'Terminé':   [],
  'Annulé':    [],
  'Remboursé': [],
};

export const nextStatuses = (order) => NEXT_STATUSES[statusOf(order)] || [];

export const amountOf = (order) => order?.amount ?? order?.serviceDetails?.price ?? 0;

/**
 * Pose les questions nécessaires puis envoie la décision.
 * @param {(extra: {confirm?: true}) => Promise} send
 * @returns la réponse du serveur, ou null si l'admin renonce
 */
export async function decideOrder(order, status, send) {
  if (status === 'Annulé') {
    const amount = new Intl.NumberFormat('fr-FR').format(amountOf(order));
    if (!window.confirm(`Annuler cette commande ?\nLe client sera remboursé de ${amount} FG. Cette décision est définitive.`)) return null;
  }
  if (status === 'Terminé' && !window.confirm('Marquer cette commande comme terminée ?\nLe client est prévenu et ce statut ne pourra plus être changé, sauf remboursement de litige.')) return null;
  try {
    return await send({});
  } catch (err) {
    if (err.code !== 'CONFIRM_SENT_TO_PROVIDER') throw err;
    return window.confirm(`${err.message}\n\nContinuer quand même ?`) ? send({ confirm: true }) : null;
  }
}

/** Phrase à afficher après une décision acceptée. */
export const decisionMessage = (status, refundedAmount) => (refundedAmount > 0
  ? `Commande « ${status} » : ${new Intl.NumberFormat('fr-FR').format(refundedAmount)} FG rendus au client.`
  : `Commande passée à « ${status} ».`);
