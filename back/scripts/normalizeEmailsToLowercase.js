'use strict';
/**
 * One-shot migration : normalise tous les emails utilisateurs en minuscules.
 * Lance avec : node back/scripts/normalizeEmailsToLowercase.js --confirmer
 * Necessite MONGO_URI dans back/.env
 */

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });

const mongoose = require('mongoose');
const { confirmedUri } = require('./guard');

async function run() {
  if (!process.env.MONGO_URI) {
    console.error('❌  MONGO_URI absent.');
    process.exit(1);
  }

  await mongoose.connect(confirmedUri());
  console.log('✅  MongoDB connecté.');

  const db = mongoose.connection.db;
  const users = db.collection('users');

  // Trouver tous les users dont l'email contient au moins une majuscule
  const toFix = await users.find({
    email: { $regex: '[A-Z]' },
  }).toArray();

  console.log(`📦  ${toFix.length} utilisateur(s) avec email non normalisé.`);

  if (!toFix.length) {
    console.log('✅  Rien à faire.');
    await mongoose.disconnect();
    return;
  }

  let updated = 0;
  let skipped = 0;

  for (const user of toFix) {
    const lower = user.email.toLowerCase();

    // Vérifier qu'il n'existe pas déjà un compte avec l'email en minuscules
    const conflict = await users.findOne({ email: lower, _id: { $ne: user._id } });
    if (conflict) {
      console.warn(`  ⚠️  Conflit ignoré : "${user.email}" → "${lower}" existe déjà (ID: ${conflict._id})`);
      skipped++;
      continue;
    }

    await users.updateOne({ _id: user._id }, { $set: { email: lower } });
    console.log(`  ✓  ${user.email} → ${lower}`);
    updated++;
  }

  console.log(`\n✅  Migration terminée : ${updated} mis à jour, ${skipped} conflits ignorés.`);
  await mongoose.disconnect();
}

run().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
