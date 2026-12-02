'use strict';
// Référence de commande transmise au fournisseur (reference_id Dhru, CLIENT_REFERENCE UnlockRapide Classic).
//
// Format : MUS-{orderId}-A{tentative}, ex. MUS-6745c0ffee1234567890abcd-A1 (31 caractères).
// Contraintes Dhru : 1 à 50 caractères ASCII, lettres, chiffres et tirets uniquement.
//
// La référence est enregistrée sur la commande AVANT l'envoi. Elle reste la même tant que la
// commande n'a jamais été reçue par le fournisseur (renvois sûrs) : la tentative n'augmente
// que lorsqu'un admin décide explicitement de repasser une commande confirmée « non placée ».

const REFERENCE_PATTERN = /^[A-Za-z0-9-]{1,50}$/;
const PREFIX = 'MUS';

/**
 * @param {string|{toString():string}} orderId identifiant Mongo de la commande locale
 * @param {number} [attempt=1] numéro de tentative (entier ≥ 1)
 * @returns {string}
 */
function buildReference(orderId, attempt = 1) {
  const id = String(orderId ?? '').replace(/[^A-Za-z0-9]/g, '');
  if (!id) throw new Error('buildReference : identifiant de commande manquant');
  const n = Number.isInteger(attempt) && attempt > 0 ? attempt : 1;
  const reference = `${PREFIX}-${id}-A${n}`;
  if (!REFERENCE_PATTERN.test(reference)) {
    throw new Error('buildReference : référence hors format (1 à 50 caractères [A-Za-z0-9-])');
  }
  return reference;
}

function isValidReference(reference) {
  return typeof reference === 'string' && REFERENCE_PATTERN.test(reference);
}

/**
 * Extrait l'identifiant de commande et la tentative d'une référence MUS-…-A{n}.
 * @param {string} reference
 * @returns {{orderId:string, attempt:number}|null}
 */
function parseReference(reference) {
  if (!isValidReference(reference)) return null;
  const match = /^MUS-([A-Za-z0-9]+)-A(\d+)$/.exec(reference);
  if (!match) return null;
  return { orderId: match[1], attempt: Number(match[2]) };
}

module.exports = { REFERENCE_PATTERN, buildReference, isValidReference, parseReference };
