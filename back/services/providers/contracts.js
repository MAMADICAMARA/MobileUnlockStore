'use strict';
// Contrat commun des adaptateurs fournisseur (SOLUTIONS_ADAPTATION_DEUX_APIS §3).
//
// Le moteur (services/providerEngine) ne connaît QUE cette interface. Il ignore tout du XML
// UnlockRapide, des tableaux Dhru, de order_uuid, des statuts numériques ou des en-têtes.
//
// Un adaptateur est un objet (module) exposant :
//
//   meta : {
//     integrationType: string,          // 'dhru_fusion_pro', 'unlockrapide_pro', 'generic_rest', …
//     label: string,                    // nom lisible
//     defaultBaseUrl: string|null,      // URL préremplie (ex. UnlockRapide API Pro)
//     authStyle: 'bearer'|'api_key'|'basic'|'username_key',
//   }
//
//   createContext(provider, deps) → AdapterContext
//       Prépare le client HTTP (core/http.createHttpClient) avec le jeton déchiffré.
//       deps : { decrypt, logRequest, axiosInstance } — injectables pour les tests.
//
//   limits(ctx) → { status:BucketLimit, placement:BucketLimit, account:BucketLimit, catalog:BucketLimit }
//
//   capabilitiesOf(ctx) → Capabilities effectives (cache provider.capabilities, valeurs par défaut sinon)
//
//   async getAccount(ctx) → AccountInfo                       [lecture seule]
//   async getCatalog(ctx) → CatalogItem[]                     [lecture seule]
//   async placeOrder(ctx, PlacementRequest) → PlacementResult [PAYANT — appelé une seule fois par le moteur]
//   async getOrderStatus(ctx, OrderRef) → StatusResult        [lecture seule]
//   async getOrderStatuses(ctx, OrderRef[]) → Map<string, StatusResult>   [lecture seule, facultatif : bulk]
//   async lookupByReference(ctx, string[]) → Map<string, StatusResult>    [lecture seule, facultatif]
//   parseFeedback(ctx, {body, headers}) → FeedbackClaim       [facultatif ; jamais une preuve]
//
// En cas d'échec, une méthode LÈVE une ProviderError (core/errors.js) correctement classée.
// placeOrder ne doit JAMAIS relancer elle-même une requête.

/**
 * @typedef {Object} AdapterContext
 * @property {Object} provider document Provider (lecture seule pour l'adaptateur)
 * @property {{request:Function, baseUrl:string}} http client créé par core/http.createHttpClient
 * @property {Object} [extra] données propres à l'adaptateur
 */

/**
 * @typedef {Object} Capabilities
 * @property {Object} orderStatus
 * @property {boolean} orderStatus.available    suivi par polling autorisé (Dhru : capabilities.order_status)
 * @property {number|null} orderStatus.version
 * @property {string|null} orderStatus.path
 * @property {string[]} orderStatus.lookups     ex. ['order_uuid'] ou ['order_uuid','reference_id']
 * @property {boolean} orderStatus.bulk         POST /order_query disponible
 * @property {number} orderStatus.maxItems      ex. 1000
 * @property {number} orderStatus.maxBodyBytes  ex. 262144
 * @property {number} orderStatus.maxResponseBytes ex. 8388608
 * @property {string} orderStatus.unavailableState ex. 'unavailable'
 * @property {Object} feedback
 * @property {boolean} feedback.callback        callback HTTPS possible
 * @property {boolean} feedback.polling         polling possible
 */

/**
 * @typedef {Object} AccountInfo
 * @property {number|null} balance
 * @property {string|null} currency
 * @property {Capabilities} capabilities
 * @property {string[]} warnings  remarques lisibles (ex. « capability order_status absente »)
 * @property {Object} raw         réponse masquée (core/redact)
 */

/**
 * @typedef {Object} CatalogItem
 * @property {string} externalId          identifiant numérique / SERVICEID
 * @property {string|null} externalUuid   product_uuid (Dhru)
 * @property {string} name
 * @property {string|null} category
 * @property {string|null} groupName
 * @property {string|null} serviceType    IMEI / SERVER / REMOTE… si connu
 * @property {number|null} price          coût fournisseur unitaire
 * @property {string|null} currency
 * @property {boolean} available
 * @property {{enabled:boolean, min:(number|null), max:(number|null)}} quantity
 * @property {import('./core/fields').FieldDef[]} fields
 * @property {string|null} deliveryTime
 * @property {string|null} info
 * @property {Object} raw                 enregistrement brut (sert à l'empreinte de schéma)
 */

/**
 * @typedef {Object} PlacementRequest
 * @property {string} orderId
 * @property {string} referenceId          déjà enregistrée sur la commande AVANT l'appel
 * @property {string} productCode          ProviderService.providerServiceCode (id numérique ou uuid)
 * @property {Object} fields               valeurs construites par core/fields.buildProviderFields
 * @property {string|null} quantityField   nom du champ quantité du schéma (null si absent)
 * @property {number} quantity             quantité imposée par le serveur
 * @property {'polling'|'callback'} workflow
 * @property {string|null} feedbackUrl     URL HTTPS de callback si workflow === 'callback'
 */

/**
 * @typedef {Object} PlacementResult
 * @property {string|null} providerOrderUuid  identifiant de suivi (Dhru order_uuid ; Classic REFERENCEID)
 * @property {string|null} providerOrderId    autre identifiant éventuel (Classic ORDERID)
 * @property {number|null} amount             montant facturé par le fournisseur
 * @property {string|null} currency
 * @property {string|null} echoedReference    reference_id renvoyée par le fournisseur
 * @property {Object} raw                     réponse masquée
 */

/**
 * @typedef {Object} OrderRef
 * @property {string|null} providerOrderUuid
 * @property {string|null} providerOrderId
 * @property {string|null} referenceId
 */

/**
 * @typedef {Object} StatusResult
 * @property {boolean} found                 false = projection indisponible (jamais terminal)
 * @property {string} status                 valeur de PROVIDER_STATUS (core/states.js)
 * @property {string|null} rawStatus         statut brut du fournisseur
 * @property {string|null} replay            résultat en clair (code, message) — seulement significatif si success
 * @property {string|null} providerOrderUuid utile pour lookupByReference
 * @property {number|null} quantity
 * @property {string|null} completedAt
 * @property {Object} raw                    élément masqué
 */

/**
 * @typedef {Object} FeedbackClaim
 * Ce qu'un callback PRÉTEND. Par défaut, le moteur ne s'en sert que pour accélérer une lecture
 * authentifiée du statut (GET /order…) : un callback n'est jamais une preuve.
 * Exception : verified === true (authenticité prouvée cryptographiquement, ex. HMAC du REST générique)
 * ET aucune lecture authentifiée possible (capabilities.orderStatus.available === false) — alors
 * seulement le moteur peut appliquer le statut annoncé.
 * @property {string|null} referenceId
 * @property {string|null} providerOrderUuid
 * @property {string|null} claimedStatus    valeur de PROVIDER_STATUS
 * @property {string|null} replayText       décodé (Base64 chez Dhru), donnée NON FIABLE sauf verified
 * @property {boolean} verified             true seulement si la signature a été vérifiée (Dhru : toujours false)
 */

/**
 * parseFeedback(ctx, { body, headers, rawBody }) → FeedbackClaim
 *   rawBody : corps brut (Buffer|string) quand disponible — nécessaire pour vérifier une signature.
 *   Lève ProviderError(AUTH) si une signature est exigée mais absente/invalide ou si aucun secret
 *   n'est configuré (fail-closed), ProviderError(VALIDATION) si le contenu est inexploitable.
 */

const REQUIRED_METHODS = Object.freeze([
  'createContext',
  'limits',
  'capabilitiesOf',
  'getAccount',
  'placeOrder',
  'getOrderStatus',
]);

const OPTIONAL_METHODS = Object.freeze([
  'getCatalog',
  'getOrderStatuses',
  'lookupByReference',
  'parseFeedback',
]);

/**
 * Vérifie qu'un module respecte le contrat (au chargement, pour échouer tôt).
 * @param {Object} adapter
 * @param {string} [name]
 * @returns {Object} l'adaptateur
 */
function assertAdapter(adapter, name = 'adaptateur') {
  if (!adapter || typeof adapter !== 'object') throw new Error(`${name} : module invalide`);
  if (!adapter.meta || typeof adapter.meta.integrationType !== 'string') {
    throw new Error(`${name} : meta.integrationType manquant`);
  }
  for (const method of REQUIRED_METHODS) {
    if (typeof adapter[method] !== 'function') throw new Error(`${name} : méthode ${method} manquante`);
  }
  for (const method of OPTIONAL_METHODS) {
    if (adapter[method] !== undefined && typeof adapter[method] !== 'function') {
      throw new Error(`${name} : ${method} doit être une fonction`);
    }
  }
  return adapter;
}

module.exports = { REQUIRED_METHODS, OPTIONAL_METHODS, assertAdapter };
