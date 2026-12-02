'use strict';
/**
 * One-shot migration : traduit les ProviderCatalogItem qui n'ont pas encore de traductions.
 * Lance avec : node back/scripts/translateExistingCatalogItems.js
 * Nécessite MONGODB_URI et DEEPL_API_KEY dans .env (ou les variables d'environnement).
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });

const mongoose = require('mongoose');
const ProviderCatalogItem = require('../models/ProviderCatalogItem');
const { translateCatalogFields } = require('../utils/translateService');

const BATCH_SIZE   = 20;  // items traités en parallèle
const DELAY_MS     = 500; // pause entre chaque batch (rate-limit DeepL)

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function run() {
  if (!process.env.MONGODB_URI) {
    console.error('❌  MONGODB_URI absent.');
    process.exit(1);
  }
  if (!process.env.DEEPL_API_KEY) {
    console.error('❌  DEEPL_API_KEY absent — traductions impossibles.');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI);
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
        const result = await translateCatalogFields(item.name, item.info);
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

    console.log(`  → ${Math.min(i + BATCH_SIZE, items.length)} / ${items.length}`);
    if (i + BATCH_SIZE < items.length) await sleep(DELAY_MS);
  }

  console.log(`\n✅  Traductions terminées : ${done} réussies, ${failed} échouées.`);
  await mongoose.disconnect();
}

run().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
