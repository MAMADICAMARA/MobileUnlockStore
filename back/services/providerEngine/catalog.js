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

  for (const item of items) {
    if (!item.externalId) { skippedCount++; continue; }
    seenExternalIds.add(item.externalId);
    if (item.available) stats.available++; else stats.unavailable++;

    const hash = schemaHash(item.raw || item);
    const existing = await ProviderCatalogItem.findOne({ providerId, externalId: item.externalId }).lean();

    if (!existing) {
      const created = await ProviderCatalogItem.create({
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
        schemaHash: hash,
        removedAt: null,
      });
      // T-1 fix : traduire en arrière-plan (ne bloque pas la sync, silencieux en cas d'échec)
      translateAndSave(created._id, item.name, item.info).catch(err =>
        console.warn(`[CATALOG] Traduction ignorée (${item.externalId}): ${err.message}`)
      );
      stats.added++;
    } else if (existing.rawHash !== hash) {
      await ProviderCatalogItem.findByIdAndUpdate(existing._id, {
        $set: {
          name: item.name, category: item.category, groupName: item.groupName, serviceType: item.serviceType,
          price: item.price, currency: item.currency, available: item.available, quantity: item.quantity,
          fields: item.fields, deliveryTime: item.deliveryTime, info: item.info, rawHash: hash,
          externalUuid: item.externalUuid || existing.externalUuid,
          previous: { rawHash: existing.rawHash, updatedAt: existing.updatedAt },
          removedAt: null,
        },
      });
      // T-1 fix : re-traduire si name ou info ont changé
      if (item.name !== existing.name || item.info !== existing.info) {
        translateAndSave(existing._id, item.name, item.info).catch(err =>
          console.warn(`[CATALOG] Traduction ignorée (${item.externalId}): ${err.message}`)
        );
      }
      stats.updated++;
    } else {
      // Hash identique : resynchroniser removedAt et available depuis l'API même si les données n'ont pas changé
      if (existing.removedAt || existing.available !== item.available) {
        await ProviderCatalogItem.findByIdAndUpdate(existing._id, {
          $set: { removedAt: null, available: item.available },
        });
      }
      stats.unchanged++;
    }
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
