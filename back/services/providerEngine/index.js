'use strict';
// API publique du moteur fournisseur.
//
// Les routes, contrôleurs et la création de commande n'utilisent QUE ces fonctions.
// Le moteur orchestre les adaptateurs (services/providers) et garantit les effets d'argent
// « une seule fois » : un placement payant n'est jamais renvoyé s'il a pu être reçu, une livraison
// et un remboursement ne se produisent qu'une fois, un callback n'est jamais une preuve.
//
// Implémentation répartie dans les modules voisins (chargement paresseux pour faciliter les tests) :
//   dispatcher.js  enqueueOrder
//   worker.js      startProviderWorker, stopProviderWorker, runWorkerTick
//   settlement.js  transitions atomiques (livraison, rejet, remboursement unique)
//   discovery.js   discoverProvider
//   catalog.js     syncCatalog
//   feedback.js    handleFeedback
//   admin.js       checkOrderNow, reconcileUnknownOrder, resolveOrderManually, requeueOrder,
//                  refundOrderOnce, getOrderTimeline

/**
 * Confie une commande au moteur. Aucune requête n'est envoyée ici : la commande passe à l'état
 * 'queued' (transition atomique depuis providerState null) et le worker la placera.
 * @param {string} orderId
 * @param {{providerId:string, providerServiceCode:string}} link association service ↔ fournisseur
 * @returns {Promise<{queued:boolean, reason?:string}>}
 */
function enqueueOrder(orderId, link) {
  return require('./dispatcher').enqueueOrder(orderId, link);
}

/**
 * Démarre le worker (idempotent). Boucle séquentielle à base de setTimeout : un cycle ne
 * commence jamais avant la fin du précédent.
 * @param {{intervalMs?:number}} [options]
 */
function startProviderWorker(options) {
  return require('./worker').startProviderWorker(options);
}

/** @returns {Promise<void>} */
function stopProviderWorker() {
  return require('./worker').stopProviderWorker();
}

/**
 * Exécute un cycle complet : verrous expirés → placements dus → suivis dus → réconciliations.
 * @param {{now?:Date}} [options]
 * @returns {Promise<{recovered:number, placed:number, polled:number, reconciled:number}>}
 */
function runWorkerTick(options) {
  return require('./worker').runWorkerTick(options);
}

/**
 * Test en lecture seule (GET /account…) : solde, devise, capacités. Met à jour provider.capabilities
 * et provider.health. Ne place JAMAIS de commande.
 * @param {string} providerId
 * @returns {Promise<{ok:boolean, balance:(number|null), currency:(string|null), capabilities:Object, warnings:string[], error?:Object}>}
 */
function discoverProvider(providerId) {
  return require('./discovery').discoverProvider(providerId);
}

/**
 * Synchronise le catalogue (lecture seule) sans jamais supprimer de produit ni toucher aux
 * décisions commerciales locales.
 * @param {string} providerId
 * @returns {Promise<{total:number, added:number, updated:number, removed:number, unchanged:number, available:number, unavailable:number}>}
 */
function syncCatalog(providerId, options) {
  return require('./catalog').syncCatalog(providerId, options);
}

/**
 * Callback d'un fournisseur (route publique). Ne règle jamais une commande : enregistre l'événement
 * (idempotent) et avance la prochaine lecture authentifiée du statut.
 * @param {string} slug
 * @param {{body:Object, headers:Object, ip?:string}} request
 * @returns {Promise<{httpStatus:number, accepted:boolean}>}
 */
function handleFeedback(slug, request) {
  return require('./feedback').handleFeedback(slug, request);
}

/**
 * Lecture authentifiée immédiate du statut d'une commande, puis règlement si terminal.
 * @param {string} orderId
 * @returns {Promise<{engineState:string, providerStatus:(string|null), changed:boolean}>}
 */
function checkOrderNow(orderId) {
  return require('./admin').checkOrderNow(orderId);
}

/**
 * Réconciliation d'une commande à l'issue inconnue : recherche par référence si le fournisseur le
 * permet. Ne rachète jamais.
 * @param {string} orderId
 * @returns {Promise<{resolved:boolean, engineState:string, message:string}>}
 */
function reconcileUnknownOrder(orderId) {
  return require('./admin').reconcileUnknownOrder(orderId);
}

/**
 * Décision admin sur une commande inconnue ou bloquée (auditée).
 * decision : 'attach_uuid' (identifiant retrouvé chez le fournisseur → suivi),
 *            'confirm_not_placed' (preuve que le fournisseur ne l'a pas reçue → not_placed),
 *            'take_over' (l'admin traite la commande à la main → manual).
 * @param {string} orderId
 * @param {{decision:string, providerOrderUuid?:string, note:string, adminId:string}} input
 * @returns {Promise<{engineState:string}>}
 */
function resolveOrderManually(orderId, input) {
  return require('./admin').resolveOrderManually(orderId, input);
}

/**
 * Remet en file une commande dont on SAIT qu'elle n'a pas été placée (retry_wait ou not_placed
 * non remboursée). Depuis not_placed : nouvelle tentative avec une nouvelle référence (A{n+1}).
 * Refusé pour unknown, submitted, processing, unavailable et tout état terminal réglé.
 * @param {string} orderId
 * @param {{adminId:string, note?:string}} input
 * @returns {Promise<{engineState:string}>}
 */
function requeueOrder(orderId, input) {
  return require('./admin').requeueOrder(orderId, input);
}

/**
 * Remboursement unique (transaction MongoDB : statut + crédit ensemble). Autorisé seulement pour
 * les états rejected, not_placed ou manual. Idempotent : un second appel ne crédite rien.
 * @param {string} orderId
 * @param {{reason:string, adminId?:string}} input
 * @returns {Promise<{refunded:boolean, alreadyRefunded:boolean}>}
 */
function refundOrderOnce(orderId, input) {
  return require('./admin').refundOrderOnce(orderId, input);
}

/**
 * Chronologie d'une commande fournisseur (événements masqués), du plus ancien au plus récent.
 * @param {string} orderId
 * @returns {Promise<Object[]>}
 */
function getOrderTimeline(orderId) {
  return require('./admin').getOrderTimeline(orderId);
}

module.exports = {
  enqueueOrder,
  startProviderWorker,
  stopProviderWorker,
  runWorkerTick,
  discoverProvider,
  syncCatalog,
  handleFeedback,
  checkOrderNow,
  reconcileUnknownOrder,
  resolveOrderManually,
  requeueOrder,
  refundOrderOnce,
  getOrderTimeline,
};
