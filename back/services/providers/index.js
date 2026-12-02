'use strict';
// Registre des adaptateurs fournisseur : integrationType → module.
// Chargement paresseux : un adaptateur n'est requis qu'à la première utilisation.

const { assertAdapter } = require('./contracts');

const LOADERS = Object.freeze({
  dhru_fusion_pro: () => require('./adapters/dhruFusionPro'),
  unlockrapide_pro: () => require('./adapters/unlockrapidePro'),
  generic_rest: () => require('./adapters/genericRest'),
});

const INTEGRATION_TYPES = Object.freeze(Object.keys(LOADERS));

const cache = new Map();

/**
 * @param {string} integrationType
 * @returns {Object} adaptateur conforme au contrat (contracts.js)
 */
function getAdapter(integrationType) {
  const type = integrationType || 'generic_rest';
  if (cache.has(type)) return cache.get(type);
  const loader = LOADERS[type];
  if (!loader) throw new Error(`Type d'intégration inconnu : ${type}`);
  const adapter = assertAdapter(loader(), type);
  cache.set(type, adapter);
  return adapter;
}

/** Adaptateur d'un document Provider. */
function adapterFor(provider) {
  return getAdapter(provider && provider.integrationType);
}

function isSupportedIntegrationType(type) {
  return Object.prototype.hasOwnProperty.call(LOADERS, type);
}

module.exports = { INTEGRATION_TYPES, getAdapter, adapterFor, isSupportedIntegrationType };
