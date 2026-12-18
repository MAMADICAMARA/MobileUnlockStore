'use strict';
// Test de connexion en lecture seule : GET /account, mise à jour des capacités et de la santé.
// Un test réussi lève la pause du fournisseur et fait repartir les commandes retenues (health.js).

const Provider = require('../../models/Provider');
const { adapterFor } = require('../providers');
const { EngineError, ENGINE_ERROR_CODE } = require('./errors');
const { isProviderError } = require('../providers/core/errors');
const { recordEvent } = require('./settlement');
const { releaseHeldOrders } = require('./health');

const STATUS_OF_ERROR = Object.freeze({ auth: 'auth_failed', config: 'auth_failed', insufficient_funds: 'insufficient_funds' });

async function discoverProvider(providerId) {
  const provider = await Provider.findById(providerId);
  if (!provider) throw new EngineError(ENGINE_ERROR_CODE.NOT_FOUND, 'Fournisseur introuvable');

  let account;
  try {
    const adapter = adapterFor(provider);
    account = await adapter.getAccount(adapter.createContext(provider));
  } catch (err) {
    return connectionFailed(provider, err);
  }

  const now = new Date();
  await Provider.updateOne({ _id: provider._id }, {
    $set: {
      capabilities: {
        ...account.capabilities,
        discoveredAt: now,
        baseUrl: (provider.apiConfig && provider.apiConfig.baseUrl) || null,
        balance: account.balance,
        currency: account.currency,
        warnings: account.warnings || [],
      },
      health: { status: 'ok', lastCheckAt: now, lastSuccessAt: now, lastError: null, consecutiveAuthFailures: 0, pausedUntil: null, pauseReason: null },
    },
  });
  const released = await releaseHeldOrders(provider._id);
  await recordEvent({
    providerId: provider._id, type: 'discovery', outcome: 'ok',
    message: `Solde : ${account.balance ?? 'inconnu'} ${account.currency || ''}${released ? ` — ${released} commande(s) en attente relancée(s)` : ''}`,
    details: { capabilities: account.capabilities, warnings: account.warnings },
  });
  return { ok: true, balance: account.balance, currency: account.currency, capabilities: account.capabilities, warnings: account.warnings, released };
}

async function connectionFailed(provider, err) {
  const kind = isProviderError(err) ? err.kind : 'unknown';
  const status = STATUS_OF_ERROR[kind] || 'degraded';
  // Une panne passagère ne lève pas une pause décidée pour une autre raison.
  const paused = ['auth_failed', 'insufficient_funds'].includes(provider.health && provider.health.status);
  await Provider.updateOne({ _id: provider._id }, {
    $set: { 'health.lastCheckAt': new Date(), 'health.lastError': err.message, ...(status === 'degraded' && paused ? {} : { 'health.status': status }) },
    ...(status === 'auth_failed' ? { $inc: { 'health.consecutiveAuthFailures': 1 } } : {}),
  });
  await recordEvent({ providerId: provider._id, type: 'discovery', outcome: 'error', message: err.message });
  return { ok: false, error: { kind, message: err.message } };
}

module.exports = { discoverProvider };
