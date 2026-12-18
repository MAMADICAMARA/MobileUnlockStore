'use strict';
/**
 * One-shot migration : traduit les ProviderCatalogItem qui n'ont pas encore de traductions.
 * Lance avec : node back/scripts/translateExistingCatalogItems.js --confirmer
 * Nécessite MONGODB_URI et DEEPL_API_KEY dans .env (ou les variables d'environnement).
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });

const mongoose = require('mongoose');
const { confirmedUri } = require('./guard');
const ProviderCatalogItem = require('../models/ProviderCatalogItem');
const { translateCatalogFields } = require('../utils/translateService');

const BATCH_SIZE   = 5;    // items en parallèle (réduit pour éviter rate-limit)
const DELAY_MS     = 2000; // pause entre chaque batch
const MAX_RETRIES  = 3;
const RETRY_DELAY  = 5000; // délai avant retry

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function translateWithRetry(item) {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const result = await translateCatalogFields(item.name, item.info);
      return result;
    } catch (err) {
      if (attempt < MAX_RETRIES && err.message?.includes('Too many requests')) {
        await sleep(RETRY_DELAY * attempt);
      } else {
        throw err;
      }
    }
  }
}

async function run() {
  if (!process.env.MONGO_URI) {
    console.error('❌  MONGO_URI absent.');
    process.exit(1);
  }
  if (!process.env.DEEPL_API_KEY) {
    console.error('❌  DEEPL_API_KEY absent — traductions impossibles.');
    process.exit(1);
  }

  await mongoose.connect(confirmedUri());
  console.log('✅  MongoDB connecté.');

  // Sélectionne les items sans traduction française (ou avec Map vide)
  const items = await ProviderCatalogItem.find({
    $or: [
      { translations: { $exists: false } },
      { 'translations.fr': { $exists: false } },
    ],
  }).select('_id name info').lean();

  console.log(`📦  ${items.length} item(s) à traduire.`);
  if (!items.length) { await mongoose.disconnect(); return; }

  let done = 0;
  let failed = 0;

  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    const batch = items.slice(i, i + BATCH_SIZE);

    await Promise.all(batch.map(async (item) => {
      try {
        const result = await translateWithRetry(item);
        if (result.translations) {
          await ProviderCatalogItem.findByIdAndUpdate(item._id, {
            $set: { translations: result.translations },
          });
          done++;
        }
      } catch (err) {
        console.warn(`  ⚠️  Échec ${item._id} (${item.name?.slice(0, 40)}): ${err.message}`);
        failed++;
      }
    }));

    console.log(`  → ${Math.min(i + BATCH_SIZE, items.length)} / ${items.length} (ok:${done} fail:${failed})`);
    if (i + BATCH_SIZE < items.length) await sleep(DELAY_MS);
  }

  console.log(`\n✅  Traductions terminées : ${done} réussies, ${failed} échouées.`);
  await mongoose.disconnect();
}

run().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
