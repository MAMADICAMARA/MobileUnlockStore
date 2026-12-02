/**
 * diag_dhru_catalog.js — diagnostic structure API Dhru GSM Genesis
 * Usage : $env:PROVIDER_ID="xxx"; node diag_dhru_catalog.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const Provider = require('./models/Provider');
const { adapterFor } = require('./services/providers');

const PROVIDER_ID = process.env.PROVIDER_ID;
if (!PROVIDER_ID) { console.error('Définissez PROVIDER_ID=xxx'); process.exit(1); }

async function main() {
  await mongoose.connect(process.env.MONGO_URI || process.env.MONGODB_URI);

  const provider = await Provider.findById(PROVIDER_ID).lean();
  if (!provider) { console.error('Fournisseur introuvable'); process.exit(1); }
  console.log(`Fournisseur : ${provider.name} (${provider.integrationType})`);

  const adapter = adapterFor(provider);
  const ctx = adapter.createContext(provider);

  // Appel brut à l'API
  const resp = await ctx.http.request({ method: 'GET', path: '/products', purpose: 'read', bucket: 'catalog' });
  const raw = resp.data;

  console.log('\n=== Structure brute de data.products ===');
  const products = raw.data && raw.data.products;
  console.log('Type de data.products:', Array.isArray(products) ? 'Array' : typeof products);
  if (products) {
    if (Array.isArray(products)) {
      console.log(`Longueur : ${products.length}`);
      console.log('Premier item (array) :', JSON.stringify(products[0], null, 2).slice(0, 600));
    } else if (typeof products === 'object') {
      const keys = Object.keys(products);
      console.log(`Clés (${keys.length} total) :`, keys.slice(0, 5), '...');
      const firstKey = keys[0];
      console.log(`\nPremière clé : "${firstKey}"`);
      console.log('Valeur :', JSON.stringify(products[firstKey], null, 2).slice(0, 600));
    }
  }

  // Résultat après getCatalog
  const items = await adapter.getCatalog(ctx);
  console.log(`\n=== Résultat getCatalog ===`);
  console.log(`Items retournés : ${items.length}`);
  const withId = items.filter(i => i.externalId);
  const unique = new Set(items.map(i => i.externalId));
  console.log(`Avec externalId : ${withId.length}`);
  console.log(`ExternalIds uniques : ${unique.size}`);
  console.log(`\nExemples (5 premiers) :`);
  items.slice(0, 5).forEach(i => console.log(`  externalId: ${i.externalId}  name: ${i.name?.slice(0, 60)}`));

  await mongoose.disconnect();
}

main().catch(err => { console.error(err.message); process.exit(1); });
