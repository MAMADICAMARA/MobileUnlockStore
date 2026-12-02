'use strict';
// UnlockRapide API Pro est un workspace Dhru Fusion Pro avec un baseUrl fixe.
// Ce module est une fine couche de personnalisation au-dessus de dhruFusionPro.

const dhru = require('./dhruFusionPro');

const meta = Object.freeze({
  integrationType: 'unlockrapide_pro',
  label: 'UnlockRapide API Pro',
  defaultBaseUrl: 'https://unlockrapide.com/api/reseller/v1',
  authStyle: 'bearer',
});

module.exports = {
  meta,
  createContext: dhru.createContext,
  limits: dhru.limits,
  capabilitiesOf: dhru.capabilitiesOf,
  getAccount: dhru.getAccount,
  getCatalog: dhru.getCatalog,
  placeOrder: dhru.placeOrder,
  getOrderStatus: dhru.getOrderStatus,
  getOrderStatuses: dhru.getOrderStatuses,
  lookupByReference: dhru.lookupByReference,
  parseFeedback: dhru.parseFeedback,
};
