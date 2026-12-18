'use strict';
// Corrige les commandes bloquées en workflow "callback" sans URL de callback
// Remet providerWorkflow → "polling" et providerNextActionAt → now pour qu'elles soient reprises
require('dotenv').config();
const mongoose = require('mongoose');
const { confirmedUri } = require('./guard');

async function main() {
  await mongoose.connect(confirmedUri());
  console.log('✅ MongoDB connecté\n');

  const db = mongoose.connection.db;

  const stuck = await db.collection('orders').find({
    providerWorkflow: 'callback',
    providerState: { $in: ['submitted', 'processing'] },
  }).toArray();

  console.log(`Commandes bloquées trouvées : ${stuck.length}`);
  for (const o of stuck) {
    console.log(`  ${o._id} — state: ${o.providerState} — uuid: ${o.providerOrderUuid}`);
  }

  if (stuck.length === 0) {
    console.log('Rien à corriger.');
    await mongoose.disconnect();
    return;
  }

  const ids = stuck.map(o => o._id);
  const result = await db.collection('orders').updateMany(
    { _id: { $in: ids } },
    {
      $set: {
        providerWorkflow: 'polling',
        providerNextActionAt: new Date(),
      },
    }
  );

  console.log(`\n✅ ${result.modifiedCount} commande(s) mise(s) à jour → polling (reprise immédiate)`);

  await mongoose.disconnect();
  console.log('✅ Fin.');
}

main().catch(err => { console.error(err); process.exit(1); });
