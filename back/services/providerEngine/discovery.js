'use strict';
// Test de connexion en lecture seule : GET /account, mise à jour des capacités et de la santé.

const Provider = require('../../models/Provider');
const ProviderEvent = require('../../models/ProviderEvent');
const { adapterFor } = require('../providers');
const { EngineError, ENGINE_ERROR_CODE } = require('./errors');
const { isProviderError } = require('../providers/core/errors');

async function discoverProvider(providerId) {
  const provider = await Provider.findById(providerId);
  if (!provider) throw new EngineError(ENGINE_ERROR_CODE.NOT_FOUND, `Fournisseur introuvable : ${providerId}`);

  const adapter = adapterFor(provider);
  let ctx;
  try { ctx = adapter.createContext(provider); } catch (err) {
    await _updateHealth(provider, { status: 'auth_failed', error: err.message });
    return { ok: false, error: { kind: 'config', message: err.message } };
  }

  let accountInfo;
  try {
    accountInfo = await adapter.getAccount(ctx);
  } catch (err) {
    const kind = isProviderError(err) ? err.kind : 'unknown';
    const healthStatus = kind === 'auth' ? 'auth_failed' : kind === 'insufficient_funds' ? 'insufficient_funds' : 'degraded';
    await _updateHealth(provider, { status: healthStatus, error: err.message });
    await ProviderEvent.create({ providerId, type: 'discovery', outcome: 'error', message: err.message }).catch(() => {});
    return { ok: false, error: { kind, message: err.message } };
  }

  // Mettre à jour les capacités et la santé
  const now = new Date();
  provider.capabilities = {
    ...accountInfo.capabilities,
    discoveredAt: now,
    baseUrl: (provider.apiConfig && provider.apiConfig.baseUrl) || null,
    balance: accountInfo.balance,
    currency: accountInfo.currency,
    warnings: accountInfo.warnings || [],
  };
  provider.health = {
    status: 'ok',
    lastCheckAt: now,
    lastSuccessAt: now,
    lastError: null,
    consecutiveAuthFailures: 0,
    pausedUntil: null,
    pauseReason: null,
  };
  await provider.save();

  await ProviderEvent.create({ providerId, type: 'discovery', outcome: 'ok', message: `Solde: ${accountInfo.balance} ${accountInfo.currency || ''}`, details: { capabilities: accountInfo.capabilities, warnings: accountInfo.warnings } }).catch(() => {});

  return { ok: true, balance: accountInfo.balance, currency: accountInfo.currency, capabilities: accountInfo.capabilities, warnings: accountInfo.warnings };
}

async function _updateHealth(provider, { status, error }) {
  const now = new Date();
  const authFails = status === 'auth_failed' ? ((provider.health && provider.health.consecutiveAuthFailures) || 0) + 1 : 0;
  provider.health = {
    status,
    lastCheckAt: now,
    lastSuccessAt: provider.health && provider.health.lastSuccessAt || null,
    lastError: error,
    consecutiveAuthFailures: authFails,
    pausedUntil: provider.health && provider.health.pausedUntil || null,
    pauseReason: provider.health && provider.health.pauseReason || null,
  };
  await provider.save().catch(() => {});
}

module.exports = { discoverProvider };
