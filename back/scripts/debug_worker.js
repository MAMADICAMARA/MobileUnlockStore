'use strict';
// node scripts/debug_worker.js
require('dotenv').config();
const mongoose = require('mongoose');

async function main() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log('✅ MongoDB connecté\n');

  // Lire directement la collection sans le modèle pour voir tous les champs bruts
  const db = mongoose.connection.db;

  // Commandes avec providerState non null
  const orders = await db.collection('orders').find({
    providerState: { $ne: null }
  }).sort({ createdAt: -1 }).limit(5).toArray();

  console.log(`═══ COMMANDES MOTEUR (${orders.length}) ═══`);
  for (const o of orders) {
    console.log(`\n  _id              : ${o._id}`);
    console.log(`  service          : ${o.serviceDetails?.name}`);
    console.log(`  providerState    : ${o.providerState}`);
    console.log(`  providerNextActionAt : ${o.providerNextActionAt}`);
    console.log(`  providerProductId: ${o.providerProductId}`);
    console.log(`  providerId       : ${o.providerId}`);
    console.log(`  catalogItemId    : ${o.catalogItemId}`);
    console.log(`  providerLastError: ${o.providerLastError}`);
    console.log(`  createdAt        : ${o.createdAt}`);
  }

  // Test de la requête exacte du worker
  const now = new Date();
  const PLACEABLE_STATES = ['queued', 'retry_wait'];
  const placeable = await db.collection('orders').find({
    providerState: { $in: PLACEABLE_STATES },
    providerNextActionAt: { $lte: now },
  }).toArray();

  console.log(`\n═══ REQUÊTE WORKER (placeable now) : ${placeable.length} résultat(s) ═══`);
  for (const o of placeable) {
    console.log(`  ${o._id} — ${o.providerState} — nextAction: ${o.providerNextActionAt}`);
  }

  // Test sans filtre nextActionAt
  const allQueued = await db.collection('orders').find({
    providerState: { $in: PLACEABLE_STATES },
  }).toArray();
  console.log(`\n═══ SANS FILTRE nextActionAt : ${allQueued.length} résultat(s) ═══`);
  for (const o of allQueued) {
    console.log(`  ${o._id} — state: ${o.providerState} — nextAction: ${JSON.stringify(o.providerNextActionAt)}`);
  }

  await mongoose.disconnect();
  console.log('\n✅ Fin.');
}

main().catch(err => { console.error(err); process.exit(1); });
