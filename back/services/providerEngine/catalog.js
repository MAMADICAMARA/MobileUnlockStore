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

async function syncCatalog(providerId) {
  const provider = await Provider.findById(providerId).lean();
  if (!provider) throw new EngineError(ENGINE_ERROR_CODE.NOT_FOUND, `Fournisseur introuvable : ${providerId}`);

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
      bulkOps.push({
        updateOne: {
          filter: { _id: existing._id },
          update: {
            $set: {
              name: item.name, category: item.category, groupName: item.groupName, serviceType: item.serviceType,
              price: item.price, currency: item.currency, available: item.available, quantity: item.quantity,
              fields: item.fields, deliveryTime: item.deliveryTime, info: item.info, rawHash: hash,
              externalUuid: item.externalUuid || existing.externalUuid,
              previous: { rawHash: existing.rawHash, updatedAt: existing.updatedAt },
              removedAt: null,
            },
          },
        },
      });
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

  await Provider.findByIdAndUpdate(providerId, { $set: { 'catalogSync.lastSyncAt': new Date(), 'catalogSync.totalItems': stats.total, 'catalogSync.lastError': null } });

  return stats;
}

module.exports = { syncCatalog };
