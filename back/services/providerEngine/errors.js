'use strict';
// Erreurs métier du moteur, levées par les fonctions d'administration (admin.js…) et traduites
// en réponses HTTP par les contrôleurs (err.httpStatus, err.code, err.message en français).

const ENGINE_ERROR_CODE = Object.freeze({
  NOT_FOUND: 'NOT_FOUND',         // commande ou fournisseur introuvable → 404
  INVALID_STATE: 'INVALID_STATE', // action interdite dans l'état actuel (ex. renvoyer une commande « unknown ») → 409
  INVALID_INPUT: 'INVALID_INPUT', // paramètre manquant ou invalide (ex. note de justification absente) → 400
  PRECONDITION: 'PRECONDITION',   // prérequis non rempli (ex. test de connexion jamais réussi) → 412
});

const HTTP_STATUS_BY_CODE = Object.freeze({
  NOT_FOUND: 404,
  INVALID_STATE: 409,
  INVALID_INPUT: 400,
  PRECONDITION: 412,
});

class EngineError extends Error {
  /**
   * @param {string} code valeur de ENGINE_ERROR_CODE
   * @param {string} message message lisible pour l'admin, sans secret
   * @param {Object} [details]
   */
  constructor(code, message, details = null) {
    super(message);
    this.name = 'EngineError';
    this.code = code;
    this.httpStatus = HTTP_STATUS_BY_CODE[code] || 500;
    this.details = details;
  }
}

function isEngineError(err) {
  return err instanceof EngineError;
}

module.exports = { ENGINE_ERROR_CODE, EngineError, isEngineError };
