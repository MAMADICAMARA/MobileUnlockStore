'use strict';
// back/scripts/fix_catalog_retired.js
// Réactive tous les items retirés du catalogue UnlockRapide Pro.
// Usage : node scripts/fix_catalog_retired.js --confirmer

require('dotenv').config();
const mongoose = require('mongoose');
const { confirmedUri } = require('./guard');
const ProviderCatalogItem = require('../models/ProviderCatalogItem');
const Provider = require('../models/Provider');

async function main() {
  await mongoose.connect(confirmedUri());

  const provider = await Provider.findOne({ slug: 'unlockrapide-pro' }).lean();
  if (!provider) { console.error('Fournisseur unlockrapide-pro introuvable'); process.exit(1); }

  const before = await ProviderCatalogItem.countDocuments({ providerId: provider._id, removedAt: { $ne: null } });
  console.log(`Avant : ${before} items retirés`);

  const result = await ProviderCatalogItem.updateMany(
    { providerId: provider._id, removedAt: { $ne: null } },
    { $set: { removedAt: null, available: true } },
  );

  const after = await ProviderCatalogItem.countDocuments({ providerId: provider._id, removedAt: null });
  console.log(`Modifiés : ${result.modifiedCount}`);
  console.log(`Après   : ${after} items actifs`);
  console.log('\nFait. Lance une synchronisation depuis le panneau admin pour mettre à jour les données.');

  await mongoose.disconnect();
}

main().catch(err => { console.error(err); process.exit(1); });
