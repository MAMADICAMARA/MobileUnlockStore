'use strict';
// Usage : node scripts/diagnose_and_fix_provider.js
// Affiche l'état des fournisseurs et commandes queued, active l'automation si nécessaire.

require('dotenv').config();
const mongoose = require('mongoose');
const Provider = require('../models/Provider');
const Order    = require('../models/Order');

async function main() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log('✅ Connecté à MongoDB\n');

  // ─── Fournisseurs ──────────────────────────────────────────────────────────
  const providers = await Provider.find({}).select('name isActive automationEnabled integrationType apiConfig').lean();
  console.log('═══ FOURNISSEURS (' + providers.length + ') ═══');
  for (const p of providers) {
    const url = p.apiConfig?.baseUrl || '(pas de baseUrl)';
    console.log(`  ${p.name}`);
    console.log(`    _id            : ${p._id}`);
    console.log(`    isActive       : ${p.isActive}`);
    console.log(`    automationEnabled : ${p.automationEnabled}`);
    console.log(`    integrationType : ${p.integrationType}`);
    console.log(`    baseUrl        : ${url}`);

    if (!p.automationEnabled) {
      console.log(`    ⚠️  Activation de l'automation...`);
      await Provider.findByIdAndUpdate(p._id, {
        $set: { automationEnabled: true, automationEnabledAt: new Date() },
      });
      console.log(`    ✅ automationEnabled → true`);
    }
  }

  // ─── Commandes en attente moteur ──────────────────────────────────────────
  const orders = await Order.find({
    providerState: { $in: ['queued', 'retry_wait', 'placing', 'submitted', 'processing', 'unknown'] },
  }).select('_id providerState providerLastError providerId providerProductId serviceDetails amount createdAt').lean();

  console.log('\n═══ COMMANDES MOTEUR (' + orders.length + ') ═══');
  for (const o of orders) {
    console.log(`  Commande ${o._id}`);
    console.log(`    service   : ${o.serviceDetails?.name} — ${o.amount} FG`);
    console.log(`    état      : ${o.providerState}`);
    console.log(`    providerId: ${o.providerId}`);
    console.log(`    productId : ${o.providerProductId}`);
    if (o.providerLastError) console.log(`    lastError : ${o.providerLastError}`);
  }

  if (orders.length === 0) {
    console.log('  (aucune commande en cours dans le moteur)');
  }

  await mongoose.disconnect();
  console.log('\n✅ Terminé.');
}

main().catch(err => { console.error(err); process.exit(1); });
