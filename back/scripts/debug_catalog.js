'use strict';
// back/scripts/debug_catalog.js — compte les items du catalogue par état.
// Usage : node scripts/debug_catalog.js

require('dotenv').config();
const mongoose = require('mongoose');
const ProviderCatalogItem = require('../models/ProviderCatalogItem');
const Provider = require('../models/Provider');

async function main() {
  await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI);

  const providers = await Provider.find({}, 'name slug').lean();
  console.log('\n=== FOURNISSEURS ===');
  for (const p of providers) {
    console.log(`  [${p._id}]  ${p.name}  (${p.slug})`);
  }

  console.log('\n=== CATALOGUE PAR FOURNISSEUR ===');
  for (const p of providers) {
    const pid = p._id;
    const total      = await ProviderCatalogItem.countDocuments({ providerId: pid });
    const active     = await ProviderCatalogItem.countDocuments({ providerId: pid, removedAt: null });
    const retired    = await ProviderCatalogItem.countDocuments({ providerId: pid, removedAt: { $ne: null } });
    const available  = await ProviderCatalogItem.countDocuments({ providerId: pid, removedAt: null, available: true });
    const unavail    = await ProviderCatalogItem.countDocuments({ providerId: pid, removedAt: null, available: false });
    console.log(`\n  ${p.name} (${p.slug})`);
    console.log(`    total en DB   : ${total}`);
    console.log(`    actifs        : ${active}  (removedAt: null)`);
    console.log(`      disponibles : ${available}`);
    console.log(`      indisponibles: ${unavail}`);
    console.log(`    retirés       : ${retired}`);

    if (p.slug === 'unlockrapide-pro') {
      const actSamples = await ProviderCatalogItem.find({ providerId: pid, removedAt: null }, 'externalId').limit(5).lean();
      const retSamples = await ProviderCatalogItem.find({ providerId: pid, removedAt: { $ne: null } }, 'externalId').limit(5).lean();
      console.log(`    ex. actifs    : ${actSamples.map(i => i.externalId).join(', ')}`);
      console.log(`    ex. retirés   : ${retSamples.map(i => i.externalId).join(', ')}`);

      // Test : est-ce qu'un findByIdAndUpdate fonctionne sur un item retiré ?
      const retiredItem = await ProviderCatalogItem.findOne({ providerId: pid, removedAt: { $ne: null } }).lean();
      if (retiredItem) {
        await ProviderCatalogItem.findByIdAndUpdate(retiredItem._id, { $set: { removedAt: null } });
        const after = await ProviderCatalogItem.findById(retiredItem._id, 'removedAt').lean();
        console.log(`\n    TEST update removedAt → null sur [${retiredItem._id}]`);
        console.log(`    avant : ${retiredItem.removedAt}`);
        console.log(`    après : ${after.removedAt}  ← null = succès, date = bug`);
        // Revert
        await ProviderCatalogItem.findByIdAndUpdate(retiredItem._id, { $set: { removedAt: retiredItem.removedAt, available: false } });
        console.log(`    (reverted)`);
      }
    }
  }

  await mongoose.disconnect();
}

main().catch(err => { console.error(err); process.exit(1); });
