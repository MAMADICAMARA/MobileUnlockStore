'use strict';
/**
 * Migration one-shot : normalise les statuts 'en cours' (minuscule, legacy)
 * vers 'En cours' (casse canonique du modèle Order).
 *
 * Exécution :
 *   cd back && node scripts/migrate_order_status_case.js --confirmer
 *
 * Idempotent — peut être relancé sans risque.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const { confirmedUri } = require('./guard');

async function main() {
  await mongoose.connect(confirmedUri());
  console.log('✅ Connecté à MongoDB');

  const result = await mongoose.connection.db
    .collection('orders')
    .updateMany({ status: 'en cours' }, { $set: { status: 'En cours' } });

  console.log(`✅ ${result.modifiedCount} commande(s) migrée(s) : 'en cours' → 'En cours'`);
  await mongoose.disconnect();
}

main().catch(err => { console.error('❌', err.message); process.exit(1); });
