'use strict';
// Synchronisation du catalogue fournisseur (lecture seule).
// Jamais de suppression : les produits disparus sont marqués « retirés » (removedAt).

const Provider = require('../../models/Provider');
const ProviderCatalogItem = require('../../models/ProviderCatalogItem');
const ProviderEvent = require('../../models/ProviderEvent');
const { adapterFor } = require('../providers');
const { EngineError, ENGINE_ERROR_CODE } = require('./errors');
const crypto = require('crypto');
const { translateCatalogFields } = require('../../utils/translateService');
const { planReprice, isWorthLogging, changeOf, recordChanges, financialContext, MAX_WRITE_ATTEMPTS } = require('../finance/repricing');
const { requireSettings } = require('../finance/settings');
const { notifyAllAdmins } = require('../../utils/notifications');
const { unchangedSince } = require('../../utils/cas');

// T-1 fix : traduit les champs d'un item et les persiste — fire-and-forget (ne bloque pas la sync).
async function translateAndSave(itemId, name, info) {
  const result = await translateCatalogFields(name, info);
  if (result.translations) {
    await ProviderCatalogItem.findByIdAndUpdate(itemId, { $set: { translations: result.translations } });
  }
}

function schemaHash(raw) {
  return crypto.createHash('sha256').update(JSON.stringify(raw)).digest('hex');
}

/** Champs écrits pour un produit modifié chez le fournisseur, avec son nouveau prix de vente (plan). */
function changedFields(item, existing, hash, plan) {
  return {
    name: item.name, category: item.category, groupName: item.groupName, serviceType: item.serviceType,
    price: item.price, currency: item.currency, available: item.available, quantity: item.quantity,
    fields: item.fields, deliveryTime: item.deliveryTime, info: item.info, rawHash: hash,
    externalUuid: item.externalUuid || existing.externalUuid,
    previous: { rawHash: existing.rawHash, updatedAt: existing.updatedAt },
    removedAt: null,
    ...(plan.set || {}),
  };
}

/**
 * Produit modifié en même temps que la synchronisation (admin, recalcul) : relu avec l'état financier en
 * vigueur, recalculé et réécrit sous condition. Conflit permanent : retiré de la vente, jamais vendu sur un
 * coût fournisseur non enregistré.
 * @returns {Promise<{doc:Object, plan:Object, item:Object}|{blocked:Object}|null>}
 */
async function resyncConflict(id, { item, hash }, fallbackCurrency) {
  for (let attempt = 1; attempt <= MAX_WRITE_ATTEMPTS; attempt += 1) {
    const fresh = await ProviderCatalogItem.findById(id).lean();
    if (!fresh) return null;
    const { rates, settings } = await financialContext();
    const plan = planReprice(fresh, { rates, settings, origin: 'sync', price: item.price, currency: item.currency, fallbackCurrency });
    const written = await ProviderCatalogItem.updateOne(unchangedSince(fresh), { $set: changedFields(item, fresh, hash, plan) });
    if (written.matchedCount) return { doc: fresh, plan, item };
  }
  const last = await ProviderCatalogItem.findOneAndUpdate({ _id: id }, { $set: { isPublished: false, publishedAt: null } }).lean();
  return last ? { blocked: last } : null;
}

/**
 * @param {string} providerId
 * @param {{confirmMassChange?:boolean}} [options] confirmMassChange : l'admin a vérifié un changement massif de prix
 * @returns {Promise<Object>} statistiques ; { aborted: true, … } si le coupe-circuit global a tout arrêté
 */
async function syncCatalog(providerId, { confirmMassChange = false } = {}) {
  const provider = await Provider.findById(providerId).lean();
  if (!provider) throw new EngineError(ENGINE_ERROR_CODE.NOT_FOUND, `Fournisseur introuvable : ${providerId}`);

  // Règle stricte (ADR-002) : sans paramètres financiers, aucune synchronisation (prix incalculables).
  await requireSettings();

  const adapter = adapterFor(provider);
  if (!adapter.getCatalog) return { total: 0, added: 0, updated: 0, removed: 0, unchanged: 0, available: 0, unavailable: 0 };

  const ctx = adapter.createContext(provider);
  const items = await adapter.getCatalog(ctx);

  const stats = { total: items.length, added: 0, updated: 0, removed: 0, unchanged: 0, available: 0, unavailable: 0, skipped: 0 };
  const seenExternalIds = new Set();
  let skippedCount = 0;

  // Perf fix (timeout) : au lieu d'un findOne + create/update PAR article (motif N+1 →
  // ~2×N allers-retours séquentiels vers MongoDB → timeout sur les gros catalogues), on lit tous
  // les articles existants en UNE requête, on calcule les changements en mémoire, puis on écrit en
  // lot (insertMany + bulkWrite). Le comportement observable (stats, traductions, retrait/réactivation)
  // reste identique.
  const existingDocs = await ProviderCatalogItem.find({ providerId }).lean();
  const existingByExternalId = new Map(existingDocs.map((d) => [d.externalId, d]));

  // Dédoublonnage des insertions par externalId (last-wins) : si le flux fournisseur contient deux
  // fois le même externalId, l'index unique { providerId, externalId } ferait échouer insertMany.
  // L'ancien code (create puis findOne) conservait la dernière occurrence : on reproduit ce comportement.
  const toInsertByExternalId = new Map();
  const bulkOps = [];                    // mises à jour → bulkWrite (updateOne)
  const translateUpdates = [];           // { id, externalId, name, info } : articles modifiés dont name/info ont changé
  // Prix de vente recalculé dans la MÊME écriture que le nouveau coût : jamais un coût neuf avec un prix ancien.
  // État financier lu APRÈS les produits : un changement de taux postérieur est vu, ou provoque un conflit.
  const { rates, settings } = await financialContext();
  const fallbackCurrency = (provider.capabilities && provider.capabilities.currency) || null;
  const priceChanges = new Map();        // id → ligne du journal des prix (dernière occurrence)
  const pending = new Map();             // id → { item, hash } : modifications à vérifier après l'écriture
  const touchedPublished = new Set();    // produits publiés dont le coût change ou qui seraient dépubliés

  for (const item of items) {
    if (!item.externalId) { skippedCount++; continue; }
    seenExternalIds.add(item.externalId);
    if (item.available) stats.available++; else stats.unavailable++;

    const hash = schemaHash(item.raw || item);
    const existing = existingByExternalId.get(item.externalId);

    if (!existing) {
      const queued = toInsertByExternalId.get(item.externalId);
      const insertDoc = {
        providerId,
        externalId: item.externalId,
        externalUuid: item.externalUuid,
        name: item.name,
        category: item.category,
        groupName: item.groupName,
        serviceType: item.serviceType,
        price: item.price,
        currency: item.currency,
        available: item.available,
        quantity: item.quantity,
        fields: item.fields,
        deliveryTime: item.deliveryTime,
        info: item.info,
        rawHash: hash,
        // Parité avec l'ancien code : sur un doublon dans le flux, create(occ1) pose schemaHash,
        // puis update(occ2) ne touche PAS schemaHash → il reste figé sur la 1re occurrence.
        schemaHash: queued ? queued.schemaHash : hash,
        removedAt: null,
      };
      toInsertByExternalId.set(item.externalId, insertDoc);
      if (!queued) {
        stats.added++;                   // première occurrence : nouvel article
      } else if (queued.rawHash !== hash) {
        stats.updated++;                 // doublon dans le flux : last-wins (comme l'ancien code)
      } else {
        stats.unchanged++;
      }
    } else if (existing.rawHash !== hash) {
      const plan = planReprice(existing, { rates, settings, origin: 'sync', price: item.price, currency: item.currency, fallbackCurrency });
      if (existing.isPublished && (plan.outcome === 'blocked' || existing.price !== item.price || (existing.currency || null) !== (item.currency || null))) {
        touchedPublished.add(existing.externalId);
      }
      const id = String(existing._id);
      if (isWorthLogging(existing, plan, 'sync')) priceChanges.set(id, changeOf(existing, plan, { origin: 'sync', price: item.price, currency: item.currency }));
      else priceChanges.delete(id);
      pending.set(id, { item, hash });
      // Écriture conditionnelle : un produit modifié depuis sa lecture (admin, recalcul) n'est pas écrasé.
      bulkOps.push({
        updateOne: {
          filter: unchangedSince(existing),
          update: { $set: changedFields(item, existing, hash, plan) },
        },
      });
      Object.assign(existing, { price: item.price, currency: item.currency }, plan.set || {});
      // T-1 fix : re-traduire si name ou info ont changé
      if (item.name !== existing.name || item.info !== existing.info) {
        translateUpdates.push({ id: existing._id, externalId: item.externalId, name: item.name, info: item.info });
      }
      stats.updated++;
      // reflète l'état mis à jour pour une éventuelle occurrence suivante du même externalId
      existing.rawHash = hash; existing.name = item.name; existing.info = item.info;
      existing.available = item.available; existing.removedAt = null;
    } else {
      // Hash identique : resynchroniser removedAt et available depuis l'API même si les données n'ont pas changé
      if (existing.removedAt || existing.available !== item.available) {
        bulkOps.push({
          updateOne: {
            filter: { _id: existing._id },
            update: { $set: { removedAt: null, available: item.available } },
          },
        });
        existing.removedAt = null; existing.available = item.available;
      }
      stats.unchanged++;
    }
  }

  // Coupe-circuit global : trop de produits publiés touchés d'un coup = erreur probable du fournisseur.
  // Rien n'est écrit, les ventes de ce fournisseur sont suspendues, l'admin vérifie puis confirme.
  const publishedCount = existingDocs.filter((d) => d.isPublished).length;
  const changedCount = touchedPublished.size;
  const { massChangeMinProducts, massChangeRatioBps } = settings.values;
  if (!confirmMassChange && changedCount >= massChangeMinProducts && changedCount * 10_000 > publishedCount * massChangeRatioBps) {
    return abortMassChange(provider, { changedCount, publishedCount, stats });
  }

  // Écritures groupées : une insertion en lot + un bulkWrite, au lieu de 2×N allers-retours séquentiels.
  if (toInsertByExternalId.size > 0) {
    const inserted = await ProviderCatalogItem.insertMany([...toInsertByExternalId.values()], { ordered: false });
    // T-1 fix : traduire en arrière-plan (ne bloque pas la sync, silencieux en cas d'échec)
    for (const doc of inserted) {
      translateAndSave(doc._id, doc.name, doc.info).catch(err =>
        console.warn(`[CATALOG] Traduction ignorée (${doc.externalId}): ${err.message}`)
      );
    }
  }
  if (bulkOps.length > 0) {
    // ordered:true → les opérations s'appliquent dans l'ordre du flux (last-wins), comme les
    // await séquentiels de l'ancien code, si jamais un même externalId existant apparaît deux fois.
    await ProviderCatalogItem.bulkWrite(bulkOps, { ordered: true });
  }
  // Modifications non appliquées (produit changé pendant la synchronisation) : reprises une par une sur l'état frais.
  if (pending.size > 0) {
    const written = await ProviderCatalogItem.find({ _id: { $in: [...pending.keys()] } }).select('rawHash').lean();
    const applied = new Set(written.filter((d) => d.rawHash === pending.get(String(d._id)).hash).map((d) => String(d._id)));
    for (const [id, change] of pending) {
      if (applied.has(id)) continue;
      const result = await resyncConflict(id, change, fallbackCurrency);
      if (!result) { priceChanges.delete(id); continue; }
      if (result.blocked) {
        console.error(`[CATALOG] Produit ${id} retiré de la vente : modifié sans cesse pendant la synchronisation.`);
        if (result.blocked.isPublished) {
          priceChanges.set(id, changeOf(result.blocked, { outcome: 'blocked', reason: 'CONCURRENT_UPDATE', set: { isPublished: false, publishedAt: null } }, { origin: 'sync' }));
        } else {
          priceChanges.delete(id);
        }
      } else if (isWorthLogging(result.doc, result.plan, 'sync')) {
        priceChanges.set(id, changeOf(result.doc, result.plan, { origin: 'sync', price: change.item.price, currency: change.item.currency }));
      } else {
        priceChanges.delete(id);
      }
    }
  }
  await recordChanges([...priceChanges.values()], 'sync');
  for (const u of translateUpdates) {
    translateAndSave(u.id, u.name, u.info).catch(err =>
      console.warn(`[CATALOG] Traduction ignorée (${u.externalId}): ${err.message}`)
    );
  }

  // Réactiver explicitement tous les produits encore présents dans le catalogue
  if (seenExternalIds.size > 0) {
    await ProviderCatalogItem.updateMany(
      { providerId, externalId: { $in: [...seenExternalIds] }, removedAt: { $ne: null } },
      { $set: { removedAt: null, available: true } },
    );
  }

  stats.skipped = skippedCount;

  // Marquer les produits disparus — seulement si AUCUN item n'a été sauté (catalogue complet)
  if (skippedCount === 0 && seenExternalIds.size > 0) {
    const removed = await ProviderCatalogItem.updateMany(
      { providerId, externalId: { $nin: [...seenExternalIds] }, removedAt: null },
      { $set: { removedAt: new Date(), available: false } },
    );
    stats.removed = removed.modifiedCount ?? removed.nModified ?? 0;
  } else if (skippedCount > 0) {
    console.warn(`[CATALOG] ${skippedCount} items sans externalId — retraite ignorée pour préserver le catalogue`);
  }

  await ProviderCatalogItem.findOneAndUpdate({ providerId }, {}).catch(() => {}); // touch

  await ProviderEvent.create({
    providerId,
    type: 'catalog',
    outcome: 'synced',
    message: `Sync : ${stats.added} ajoutés, ${stats.updated} màj, ${stats.removed} retirés, ${stats.unchanged} inchangés`,
    details: stats,
  }).catch(() => {});

  const now = new Date();
  await Provider.findByIdAndUpdate(providerId, { $set: {
    'catalogSync.lastSyncAt': now, 'catalogSync.lastSuccessAt': now, 'catalogSync.totalItems': stats.total, 'catalogSync.lastError': null,
    'catalogSync.pricingHold': { active: false, reason: null, since: null, changedCount: 0, publishedCount: 0 },
  } });

  return stats;
}

async function abortMassChange(provider, { changedCount, publishedCount, stats }) {
  const share = Math.round((changedCount * 100) / publishedCount);
  const reason = `${changedCount} produit(s) publié(s) sur ${publishedCount} (${share} %) changeraient de prix d'un coup.`;
  const alreadyHeld = provider.catalogSync && provider.catalogSync.pricingHold && provider.catalogSync.pricingHold.active;
  await Provider.findByIdAndUpdate(provider._id, { $set: {
    'catalogSync.lastSyncAt': new Date(), 'catalogSync.lastError': `Synchronisation annulée : ${reason}`,
    'catalogSync.pricingHold': { active: true, reason, since: alreadyHeld ? provider.catalogSync.pricingHold.since : new Date(), changedCount, publishedCount },
  } });
  await ProviderEvent.create({
    providerId: provider._id, type: 'catalog', outcome: 'aborted', message: `Sync annulée (coupe-circuit) : ${reason}`, details: { ...stats, changedCount, publishedCount },
  }).catch(() => {});
  if (!alreadyHeld) {
    await notifyAllAdmins({
      title: `⛔ Ventes suspendues : ${provider.name}`,
      message: `Synchronisation annulée par sécurité : ${reason} Vérifiez les prix chez le fournisseur, puis relancez la synchronisation en confirmant le changement.`,
      type: 'error',
    });
  }
  return { ...stats, aborted: true, changedCount, publishedCount, reason };
}

module.exports = { syncCatalog };
