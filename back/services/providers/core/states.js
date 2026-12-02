'use strict';
// Vocabulaire commun du moteur fournisseur.
//
// Deux niveaux distincts, à ne jamais confondre :
//  - PROVIDER_STATUS : ce que le FOURNISSEUR dit d'une commande, normalisé par l'adaptateur
//    (Dhru : new/accepted/success… ; UnlockRapide Classic : 0/1/3/4 ; REST générique : statusMapping).
//  - ENGINE_STATE    : où en est la commande dans NOTRE cycle de vie (champ Order.providerState).
//
// Règles d'or (rapports Dhru / UnlockRapide, SOLUTIONS_ADAPTATION_DEUX_APIS §9) :
//  - « unavailable » n'est jamais terminal ;
//  - « unknown » n'est jamais rejeté ni remboursé automatiquement, et n'est JAMAIS renvoyé automatiquement ;
//  - seul un « success » confirmé par une lecture authentifiée livre le résultat ;
//  - seul un « rejected » confirmé (ou une commande certainement jamais placée) peut être remboursé, une seule fois.

const PROVIDER_STATUS = Object.freeze({
  PENDING: 'pending',           // reçue, pas encore prise en charge (Dhru new / pre-checking ; Classic 0)
  PROCESSING: 'processing',     // en traitement (Dhru accepted / in-process / pending / verify ; Classic 1)
  SUCCESS: 'success',           // terminal : traitée avec succès, résultat disponible (Dhru success ; Classic 4)
  REJECTED: 'rejected',         // terminal : rejetée par le fournisseur (Dhru rejected ; Classic 3)
  UNAVAILABLE: 'unavailable',   // statut temporairement non consultable — JAMAIS terminal
  UNRECOGNIZED: 'unrecognized', // valeur inconnue de l'adaptateur — jamais terminal, alerte admin
});

const PROVIDER_STATUSES = Object.freeze(Object.values(PROVIDER_STATUS));

const ENGINE_STATE = Object.freeze({
  QUEUED: 'queued',             // à placer ; aucune requête de placement envoyée
  PLACING: 'placing',           // placement en cours (verrou providerLockedUntil)
  RETRY_WAIT: 'retry_wait',     // le placement n'est jamais parti (ou refus temporaire explicite) : renvoi sûr
  UNKNOWN: 'unknown',           // issue inconnue (timeout, coupure, crash pendant l'envoi) : réconciliation
  SUBMITTED: 'submitted',       // acceptée par le fournisseur, identifiant connu, pas encore traitée
  PROCESSING: 'processing',     // en traitement chez le fournisseur
  UNAVAILABLE: 'unavailable',   // statut temporairement non consultable (backoff)
  SUCCESS: 'success',           // terminal : livrée
  REJECTED: 'rejected',         // terminal : rejet confirmé par une lecture authentifiée
  NOT_PLACED: 'not_placed',     // terminal : certainement pas placée (refus explicite, données invalides, envoi impossible)
  MANUAL: 'manual',             // terminal pour le moteur : un admin a repris la commande en main
});

const ENGINE_STATES = Object.freeze(Object.values(ENGINE_STATE));

const TERMINAL_ENGINE_STATES = Object.freeze([
  ENGINE_STATE.SUCCESS,
  ENGINE_STATE.REJECTED,
  ENGINE_STATE.NOT_PLACED,
  ENGINE_STATE.MANUAL,
]);

// États pour lesquels le worker peut tenter un placement (quand providerNextActionAt est échu).
const PLACEABLE_STATES = Object.freeze([ENGINE_STATE.QUEUED, ENGINE_STATE.RETRY_WAIT]);

// États pour lesquels le worker interroge le statut chez le fournisseur.
const POLLABLE_STATES = Object.freeze([
  ENGINE_STATE.SUBMITTED,
  ENGINE_STATE.PROCESSING,
  ENGINE_STATE.UNAVAILABLE,
]);

// États qui demandent une réconciliation (jamais un renvoi).
const RECONCILABLE_STATES = Object.freeze([ENGINE_STATE.UNKNOWN]);

// Statuts locaux (Order.status) — valeurs exactes de l'enum du modèle Order.
const LOCAL_STATUS = Object.freeze({
  IN_PROGRESS: 'En cours',
  DONE: 'Terminé',
  CANCELLED: 'Annulé',
  REFUNDED: 'Remboursé',
  FAILED: 'Échoué',
  REJECTED: 'Rejeté',
});

// Statuts locaux sur lesquels le moteur peut encore agir (commande « vivante »).
const LOCAL_ACTIVE_STATUSES = Object.freeze(['En cours', 'en cours']);

// Statuts locaux qui ne doivent JAMAIS être remboursés automatiquement (déjà réglés ou déjà remboursés).
const LOCAL_NON_REFUNDABLE_STATUSES = Object.freeze([
  LOCAL_STATUS.DONE,
  LOCAL_STATUS.CANCELLED,
  LOCAL_STATUS.REFUNDED,
]);

/**
 * État moteur correspondant à un statut fournisseur normalisé.
 * Retourne null pour UNRECOGNIZED : l'appelant conserve l'état actuel et alerte.
 * @param {string} providerStatus valeur de PROVIDER_STATUS
 * @returns {string|null}
 */
function engineStateForProviderStatus(providerStatus) {
  switch (providerStatus) {
    case PROVIDER_STATUS.PENDING: return ENGINE_STATE.SUBMITTED;
    case PROVIDER_STATUS.PROCESSING: return ENGINE_STATE.PROCESSING;
    case PROVIDER_STATUS.SUCCESS: return ENGINE_STATE.SUCCESS;
    case PROVIDER_STATUS.REJECTED: return ENGINE_STATE.REJECTED;
    case PROVIDER_STATUS.UNAVAILABLE: return ENGINE_STATE.UNAVAILABLE;
    default: return null;
  }
}

/**
 * Statut local (Order.status) à afficher pour un état moteur.
 * Retourne null quand le statut local ne doit pas être modifié (MANUAL).
 * Le passage à « Remboursé » n'est JAMAIS décidé ici : il passe par la transition de remboursement unique.
 * @param {string} engineState
 * @returns {string|null}
 */
function localStatusForEngineState(engineState) {
  switch (engineState) {
    case ENGINE_STATE.SUCCESS: return LOCAL_STATUS.DONE;
    case ENGINE_STATE.REJECTED: return LOCAL_STATUS.REJECTED;
    case ENGINE_STATE.NOT_PLACED: return LOCAL_STATUS.FAILED;
    case ENGINE_STATE.MANUAL: return null;
    default: return LOCAL_STATUS.IN_PROGRESS;
  }
}

function isTerminalEngineState(state) {
  return TERMINAL_ENGINE_STATES.includes(state);
}

function isProviderStatusTerminal(status) {
  return status === PROVIDER_STATUS.SUCCESS || status === PROVIDER_STATUS.REJECTED;
}

module.exports = {
  PROVIDER_STATUS,
  PROVIDER_STATUSES,
  ENGINE_STATE,
  ENGINE_STATES,
  TERMINAL_ENGINE_STATES,
  PLACEABLE_STATES,
  POLLABLE_STATES,
  RECONCILABLE_STATES,
  LOCAL_STATUS,
  LOCAL_ACTIVE_STATUSES,
  LOCAL_NON_REFUNDABLE_STATUSES,
  engineStateForProviderStatus,
  localStatusForEngineState,
  isTerminalEngineState,
  isProviderStatusTerminal,
};
