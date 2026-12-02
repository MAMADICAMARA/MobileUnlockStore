/**
 * fix_unavailable_items.js — à lancer depuis le dossier back/
 * Usage : $env:PROVIDER_ID="xxx"; node fix_unavailable_items.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const ProviderCatalogItem = require('./models/ProviderCatalogItem');

const PROVIDER_ID = process.env.PROVIDER_ID;
if (!PROVIDER_ID) { console.error('Définissez PROVIDER_ID=xxx'); process.exit(1); }

async function main() {
  await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI);

  // Afficher les 5 premiers items pour comprendre la structure
  const samples = await ProviderCatalogItem.find({ providerId: PROVIDER_ID }).limit(5).lean();
  console.log('\n=== Exemples de produits stockés ===');
  for (const s of samples) {
    console.log(`  externalId: ${s.externalId}  name: ${s.name}  category: ${s.category}  serviceType: ${s.serviceType}`);
  }
  console.log('====================================\n');

  const total   = await ProviderCatalogItem.countDocuments({ providerId: PROVIDER_ID });
  console.log(`Total en base pour ce fournisseur : ${total}`);

  await mongoose.disconnect();
}

main().catch(err => { console.error(err); process.exit(1); });
