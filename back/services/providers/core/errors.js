'use strict';
// Taxonomie des erreurs fournisseur et tables de décision.
//
// L'idée centrale : distinguer une requête qui n'a CERTAINEMENT PAS été reçue (renvoi sûr)
// d'une requête qui a PEUT-ÊTRE été reçue (renvoi interdit : la commande a pu être payée).
// Toute la protection contre les doubles achats repose sur cette distinction.

const ERROR_KIND = Object.freeze({
  UNSENT: 'unsent',                       // la requête n'a pas pu partir (DNS, connexion refusée, budget local) → renvoi sûr
  AMBIGUOUS: 'ambiguous',                 // la requête a pu être reçue (timeout, coupure, 5xx) → issue inconnue
  AUTH: 'auth',                           // 401 / 402 / 403 : jeton invalide, expiré, IP non autorisée
  INSUFFICIENT_FUNDS: 'insufficient_funds', // refus explicite : solde fournisseur insuffisant
  PRODUCT_UNAVAILABLE: 'product_unavailable', // refus explicite : produit/service indisponible chez le fournisseur
  RATE_LIMITED: 'rate_limited',           // 429 (ou budget local épuisé) : retryAfterMs
  UNAVAILABLE: 'unavailable',             // 503 : service temporairement indisponible
  TOO_LARGE: 'too_large',                 // 413 : requête ou réponse trop volumineuse
  INVALID_REQUEST: 'invalid_request',     // 400 / 404 / 422… : requête refusée telle quelle
  PROVIDER_REJECTED: 'provider_rejected', // réponse structurée d'erreur (ex. JSON status=error, ERROR[0].MESSAGE)
  BAD_RESPONSE: 'bad_response',           // réponse illisible ou inattendue (HTML, JSON incomplet, identifiant absent)
  CONFIG: 'config',                       // configuration locale invalide ; aucune requête envoyée
  VALIDATION: 'validation',               // données de commande invalides localement ; aucune requête envoyée
});

class ProviderError extends Error {
  /**
   * @param {string} kind valeur de ERROR_KIND
   * @param {string} message message lisible (jamais de secret, jamais de donnée client complète)
   * @param {{httpStatus?:number, retryAfterMs?:number, providerCode?:(string|number), providerMessage?:string, details?:Object}} [info]
   */
  constructor(kind, message, info = {}) {
    super(message);
    this.name = 'ProviderError';
    this.kind = kind;
    this.httpStatus = info.httpStatus ?? null;
    this.retryAfterMs = info.retryAfterMs ?? null;
    this.providerCode = info.providerCode ?? null;
    this.providerMessage = info.providerMessage ?? null;
    this.details = info.details ?? null;
  }

  toJSON() {
    return {
      kind: this.kind,
      message: this.message,
      httpStatus: this.httpStatus,
      retryAfterMs: this.retryAfterMs,
      providerCode: this.providerCode,
      providerMessage: this.providerMessage,
    };
  }
}

function isProviderError(err) {
  return err instanceof ProviderError;
}

// ─── Décision après un ÉCHEC DE PLACEMENT (commande payante) ─────────────────
const PLACEMENT_DECISION = Object.freeze({
  RETRY: 'retry',           // jamais partie (ou refus temporaire explicite) : renvoi plus tard, même référence
  REQUEUE: 'requeue',       // problème de compte (auth, solde) : remise en file sans compter d'essai, fournisseur en pause
  UNKNOWN: 'unknown',       // a pu être reçue : état inconnu, réconciliation, JAMAIS de renvoi automatique
  NOT_PLACED: 'not_placed', // refus explicite définitif ou données invalides : certainement pas placée
  MANUAL: 'manual',         // configuration locale invalide : reprise manuelle par un admin
});

/**
 * Que faire d'une commande dont le placement a échoué ?
 * Toute erreur non classée est traitée comme AMBIGUË (prudence : on ne rachète jamais à l'aveugle).
 * @param {unknown} err
 * @returns {{decision:string, delayMs?:number, pauseProvider?:boolean, pauseReason?:string}}
 */
function placementDecision(err) {
  if (!isProviderError(err)) {
    return { decision: PLACEMENT_DECISION.UNKNOWN };
  }
  switch (err.kind) {
    case ERROR_KIND.UNSENT:
      return { decision: PLACEMENT_DECISION.RETRY };
    case ERROR_KIND.RATE_LIMITED:
      return { decision: PLACEMENT_DECISION.RETRY, delayMs: err.retryAfterMs ?? 60_000 };
    case ERROR_KIND.PRODUCT_UNAVAILABLE:
      return { decision: PLACEMENT_DECISION.RETRY, delayMs: 15 * 60_000 };
    case ERROR_KIND.AUTH:
      return { decision: PLACEMENT_DECISION.REQUEUE, pauseProvider: true, pauseReason: 'auth' };
    case ERROR_KIND.INSUFFICIENT_FUNDS:
      return { decision: PLACEMENT_DECISION.REQUEUE, pauseProvider: true, pauseReason: 'insufficient_funds' };
    case ERROR_KIND.INVALID_REQUEST:
      // 404 sur l'URL de placement = configuration (mauvais chemin), pas un refus de la commande.
      if (err.httpStatus === 404 || err.httpStatus === 405) return { decision: PLACEMENT_DECISION.MANUAL };
      return { decision: PLACEMENT_DECISION.NOT_PLACED };
    case ERROR_KIND.PROVIDER_REJECTED:
    case ERROR_KIND.TOO_LARGE:
    case ERROR_KIND.VALIDATION:
      return { decision: PLACEMENT_DECISION.NOT_PLACED };
    case ERROR_KIND.CONFIG:
      return { decision: PLACEMENT_DECISION.MANUAL };
    case ERROR_KIND.AMBIGUOUS:
    case ERROR_KIND.UNAVAILABLE:
    case ERROR_KIND.BAD_RESPONSE:
    default:
      return { decision: PLACEMENT_DECISION.UNKNOWN };
  }
}

// ─── Décision après un ÉCHEC DE LECTURE (statut, compte, catalogue) ──────────
// Une lecture ne coûte rien : on peut toujours la refaire, en respectant les limites.
const READ_ACTION = Object.freeze({
  BACKOFF: 'backoff',                 // réessayer plus tard
  PAUSE_BUCKET: 'pause_bucket',       // 429 : ne plus appeler ce type d'endpoint avant retryAfterMs
  SPLIT: 'split',                     // 413 : réduire la taille du lot
  PAUSE_PROVIDER: 'pause_provider',   // 401/402/403 : arrêter et alerter
  TREAT_UNAVAILABLE: 'treat_unavailable', // la commande n'est pas consultable : état unavailable, jamais terminal
});

/**
 * @param {unknown} err
 * @returns {{action:string, delayMs?:number}}
 */
function readDecision(err) {
  if (!isProviderError(err)) return { action: READ_ACTION.BACKOFF, delayMs: 60_000 };
  switch (err.kind) {
    case ERROR_KIND.RATE_LIMITED:
      return { action: READ_ACTION.PAUSE_BUCKET, delayMs: err.retryAfterMs ?? 60_000 };
    case ERROR_KIND.UNAVAILABLE:
      return { action: READ_ACTION.BACKOFF, delayMs: err.retryAfterMs ?? 60_000 };
    case ERROR_KIND.TOO_LARGE:
      return { action: READ_ACTION.SPLIT };
    case ERROR_KIND.AUTH:
      return { action: READ_ACTION.PAUSE_PROVIDER };
    case ERROR_KIND.INVALID_REQUEST:
    case ERROR_KIND.PROVIDER_REJECTED:
      return { action: READ_ACTION.TREAT_UNAVAILABLE, delayMs: 5 * 60_000 };
    default:
      return { action: READ_ACTION.BACKOFF, delayMs: 60_000 };
  }
}

module.exports = {
  ERROR_KIND,
  ProviderError,
  isProviderError,
  PLACEMENT_DECISION,
  placementDecision,
  READ_ACTION,
  readDecision,
};
