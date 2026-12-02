'use strict';
/**
 * Migration one-shot : normalise les statuts 'en cours' (minuscule, legacy)
 * vers 'En cours' (casse canonique du modèle Order).
 *
 * Exécution :
 *   cd back && node scripts/migrate_order_status_case.js
 *
 * Idempotent — peut être relancé sans risque.
 */
require('dotenv').config();
const mongoose = require('mongoose');

async function main() {
  await mongoose.connect(process.env.MONGO_URI || process.env.DATABASE_URL);
  console.log('✅ Connecté à MongoDB');

  const result = await mongoose.connection.db
    .collection('orders')
    .updateMany({ status: 'en cours' }, { $set: { status: 'En cours' } });

  console.log(`✅ ${result.modifiedCount} commande(s) migrée(s) : 'en cours' → 'En cours'`);
  await mongoose.disconnect();
}

main().catch(err => { console.error('❌', err.message); process.exit(1); });
