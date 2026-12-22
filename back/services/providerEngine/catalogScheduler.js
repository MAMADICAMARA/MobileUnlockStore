'use strict';
// Synchronisation automatique des catalogues fournisseur (cahier des charges : prix des services publiés
// tenus à jour automatiquement, règle stricte). Intervalle, verrou, nouvel essai, péremption et fréquence
// de vérification : paramètres financiers en base, relus à chaque passage (ADR-002). Sans paramètres,
// aucune synchronisation : le planificateur attend qu'un admin les saisisse.
//
// - Un verrou en base (catalogSync.lockedUntil) : une seule synchronisation par fournisseur à la fois, même
//   avec plusieurs instances du serveur ; il expire seul si le serveur s'arrête au milieu. Chaque
//   synchronisation ne libère que SON verrou (échéance posée par elle) : jamais celui d'une autre, prise
//   après l'expiration du sien.
// - Le même verrou protège la synchronisation lancée à la main par un admin.
// - Un échec est retenté après le délai paramétré. Sans synchronisation réussie dans le délai de
//   péremption, les ventes du fournisseur s'arrêtent (services/orders.js) : jamais de vente sur des prix périmés.

const Provider = require('../../models/Provider');
const { adapterFor } = require('../providers');
const catalog = require('./catalog');
const { requireSettings, currentSettings, durations } = require('../finance/settings');

class SyncBusy extends Error {
  constructor() {
    super('Une synchronisation de ce catalogue est déjà en cours. Réessayez dans quelques minutes.');
    this.name = 'SyncBusy';
    this.code = 'SYNC_RUNNING';
    this.httpStatus = 409;
  }
}

const later = (now, ms) => new Date(now.getTime() + ms);

/** Prend le verrou du fournisseur. @returns {Promise<Date|null>} échéance posée (jeton du verrou), null s'il est tenu */
async function acquire(providerId, now, timing) {
  const until = later(now, timing.lockMs);
  const taken = await Provider.findOneAndUpdate(
    { _id: providerId, $or: [{ 'catalogSync.lockedUntil': null }, { 'catalogSync.lockedUntil': { $lte: now } }] },
    { $set: { 'catalogSync.lockedUntil': until, 'catalogSync.lastAttemptAt': now } },
    { returnDocument: 'after', projection: { _id: 1 } },
  ).lean();
  return taken ? until : null;
}

/** Libère le verrou s'il est toujours le nôtre. */
const release = (providerId, until) => Provider.updateOne(
  { _id: providerId, 'catalogSync.lockedUntil': until },
  { $set: { 'catalogSync.lockedUntil': null } },
).catch(() => {});

/**
 * Synchronise un catalogue sous verrou et programme la prochaine synchronisation automatique.
 * @param {string} providerId
 * @param {{confirmMassChange?:boolean, now?:Date}} [options]
 * @throws {SyncBusy} si une autre synchronisation tient le verrou
 * @throws {SettingsRefused} si les paramètres financiers ne sont pas configurés (rien n'est tenté)
 */
async function runLockedSync(providerId, { confirmMassChange = false, now = new Date() } = {}) {
  const timing = durations((await requireSettings()).values);
  const until = await acquire(providerId, now, timing);
  if (!until) throw new SyncBusy();
  try {
    const stats = await catalog.syncCatalog(providerId, { confirmMassChange });
    await Provider.updateOne({ _id: providerId }, { $set: { 'catalogSync.nextAutoSyncAt': later(new Date(), timing.autoSyncIntervalMs) } });
    return stats;
  } catch (err) {
    await Provider.updateOne({ _id: providerId }, { $set: {
      'catalogSync.lastError': String(err && err.message ? err.message : err).slice(0, 500),
      'catalogSync.nextAutoSyncAt': later(new Date(), timing.retryMs),
    } }).catch(() => {});
    throw err;
  } finally {
    await release(providerId, until);
  }
}

/** Fournisseur à synchroniser maintenant : échéance passée, ou jamais programmé et dernière sync trop ancienne. */
function isDue(provider, now, timing) {
  const sync = provider.catalogSync || {};
  if (sync.nextAutoSyncAt) return new Date(sync.nextAutoSyncAt) <= now;
  return !sync.lastSyncAt || now.getTime() - new Date(sync.lastSyncAt).getTime() >= timing.autoSyncIntervalMs;
}

function supportsCatalog(provider) {
  try {
    return typeof adapterFor(provider).getCatalog === 'function';
  } catch {
    return false;
  }
}

/**
 * Un passage du planificateur : synchronise, l'un après l'autre, les fournisseurs actifs arrivés à échéance.
 * Sans paramètres financiers : aucun fournisseur n'est synchronisé ; le rapport l'indique.
 * @returns {Promise<Array<{providerId:string, outcome:string, detail?:string}>>}
 */
async function runCatalogSchedulerTick({ now = new Date() } = {}) {
  const settings = await currentSettings();
  if (!settings) return [{ providerId: null, outcome: 'not_configured' }];
  const timing = durations(settings.values);
  const providers = await Provider.find({ isActive: true }).lean();
  const report = [];
  for (const provider of providers.filter((p) => isDue(p, now, timing))) {
    const providerId = String(provider._id);
    if (!supportsCatalog(provider)) {
      await Provider.updateOne({ _id: provider._id }, { $set: { 'catalogSync.nextAutoSyncAt': later(now, timing.autoSyncIntervalMs) } });
      report.push({ providerId, outcome: 'unsupported' });
      continue;
    }
    try {
      const stats = await runLockedSync(provider._id); // verrou à l'heure réelle : les synchronisations précédentes ont pris du temps
      report.push({ providerId, outcome: stats.aborted ? 'aborted' : 'synced', detail: stats.reason });
    } catch (err) {
      report.push({ providerId, outcome: err.name === 'SyncBusy' ? 'busy' : 'failed', detail: err.message });
      if (err.name !== 'SyncBusy') console.error(`[CATALOG] Synchronisation automatique échouée (${provider.name}) :`, err.message);
    }
  }
  return report;
}

let timer = null;
let stopped = true;
let warnedNotConfigured = false;

// Délai d'attente du planificateur tant qu'aucun paramètre n'est saisi : délai technique de relecture de
// la base (pas un choix métier) ; dès que les paramètres existent, leur fréquence s'applique.
const WAIT_FOR_SETTINGS_MS = 60_000;

/**
 * Démarre le planificateur. Chaque passage relit les paramètres et programme le suivant selon
 * schedulerTickMinutes (une modification s'applique sans redémarrage).
 * @param {{firstDelayMs?:number}} [options] délai avant le premier passage (laisse le serveur démarrer)
 */
function startCatalogScheduler({ firstDelayMs = 60_000 } = {}) {
  if (!stopped) return;
  stopped = false;
  const schedule = (ms) => {
    if (stopped) return;
    timer = setTimeout(tick, ms);
    if (timer.unref) timer.unref();
  };
  async function tick() {
    let next = WAIT_FOR_SETTINGS_MS;
    try {
      const report = await runCatalogSchedulerTick();
      if (report.length === 1 && report[0].outcome === 'not_configured') {
        if (!warnedNotConfigured) console.warn('[CATALOG] Paramètres financiers non configurés : synchronisation automatique en attente.');
        warnedNotConfigured = true;
      } else {
        warnedNotConfigured = false;
        const done = report.filter((r) => r.outcome !== 'unsupported');
        if (done.length) console.log('[CATALOG] Synchronisation automatique :', done.map((r) => `${r.providerId}=${r.outcome}`).join(', '));
      }
      const settings = await currentSettings();
      if (settings) next = durations(settings.values).tickMs;
    } catch (err) {
      console.error('[CATALOG] Planificateur :', err.message);
    }
    schedule(next);
  }
  schedule(firstDelayMs);
}

function stopCatalogScheduler() {
  stopped = true;
  clearTimeout(timer);
  timer = null;
}

module.exports = { runLockedSync, runCatalogSchedulerTick, startCatalogScheduler, stopCatalogScheduler, isDue, SyncBusy };
