/**
 * fix_unavailable_items.js
 * Remet available:true sur tous les produits actifs (removedAt null) d'un fournisseur.
 * Usage : PROVIDER_ID=xxx node fix_unavailable_items.js
 */
require('./back/node_modules/dotenv').config({ path: './back/.env' });
const mongoose = require('./back/node_modules/mongoose');

const PROVIDER_ID = process.env.PROVIDER_ID;
if (!PROVIDER_ID) { console.error('Définissez PROVIDER_ID=xxx'); process.exit(1); }

async function main() {
  await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI);
  const ProviderCatalogItem = require('./back/models/ProviderCatalogItem');

  // Diagnostic
  const total      = await ProviderCatalogItem.countDocuments({ providerId: PROVIDER_ID });
  const retired    = await ProviderCatalogItem.countDocuments({ providerId: PROVIDER_ID, removedAt: { $ne: null } });
  const unavail    = await ProviderCatalogItem.countDocuments({ providerId: PROVIDER_ID, available: false, removedAt: null });
  const active     = await ProviderCatalogItem.countDocuments({ providerId: PROVIDER_ID, available: true, removedAt: null });
  console.log(`Total en base : ${total}`);
  console.log(`  — actifs (available:true, removedAt:null)  : ${active}`);
  console.log(`  — retirés (removedAt != null)              : ${retired}`);
  console.log(`  — unavail (available:false, removedAt:null): ${unavail}`);

  if (retired > 0) {
    console.log(`\nCorrection : réactivation des ${retired} produit(s) retirés…`);
    const r1 = await ProviderCatalogItem.updateMany(
      { providerId: PROVIDER_ID, removedAt: { $ne: null } },
      { $set: { removedAt: null, available: true } }
    );
    console.log(`  Modifiés : ${r1.modifiedCount ?? r1.nModified ?? 0}`);
  }
  if (unavail > 0) {
    console.log(`\nCorrection : remise en available des ${unavail} produit(s)…`);
    const r2 = await ProviderCatalogItem.updateMany(
      { providerId: PROVIDER_ID, available: false, removedAt: null },
      { $set: { available: true } }
    );
    console.log(`  Modifiés : ${r2.modifiedCount ?? r2.nModified ?? 0}`);
  }

  const after = await ProviderCatalogItem.countDocuments({ providerId: PROVIDER_ID, available: true, removedAt: null });
  console.log(`\nAprès correction : ${after} produit(s) disponibles`);

  await mongoose.disconnect();
}

main().catch(err => { console.error(err); process.exit(1); });
