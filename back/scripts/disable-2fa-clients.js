#!/usr/bin/env node
// back/scripts/disable-2fa-clients.js
// Usage : node scripts/disable-2fa-clients.js --confirmer
// Lance depuis le dossier back/ (le .env doit s'y trouver)
//
// Ce script désactive le 2FA (TOTP) pour tous les clients qui l'ont activé.
// Les admins ne sont pas touchés.
// La section 2FA reste disponible dans le profil pour une réactivation manuelle.

'use strict';

require('dotenv').config();
const mongoose = require('mongoose');
const { confirmedUri } = require('./guard');

const MONGO_URI = process.env.MONGO_URI || process.env.MONGODB_URI;
if (!MONGO_URI) {
  console.error('❌  MONGO_URI introuvable dans .env');
  process.exit(1);
}

async function run() {
  await mongoose.connect(confirmedUri());
  console.log('✅  Connecté à MongoDB\n');

  // Compter avant
  const totalBefore = await mongoose.connection.db
    .collection('users')
    .countDocuments({ twoFactorEnabled: true });

  console.log(`📊  Utilisateurs avec 2FA actif : ${totalBefore}`);

  if (totalBefore === 0) {
    console.log('ℹ️   Aucun utilisateur à modifier. Fin.');
    await mongoose.disconnect();
    return;
  }

  // Aperçu
  const preview = await mongoose.connection.db
    .collection('users')
    .find({ twoFactorEnabled: true }, { projection: { email: 1, role: 1, name: 1 } })
    .toArray();

  console.log('\nUtilisateurs concernés :');
  preview.forEach(u => console.log(`  • [${u.role}] ${u.name} <${u.email}>`));

  // Désactiver uniquement les clients (ne pas toucher les admins)
  const result = await mongoose.connection.db
    .collection('users')
    .updateMany(
      { twoFactorEnabled: true, role: { $ne: 'admin' } },
      { $set: { twoFactorEnabled: false }, $unset: { twoFactorSecret: '' } }
    );

  const skipped = preview.filter(u => u.role === 'admin').length;

  console.log(`\n✅  2FA désactivé pour ${result.modifiedCount} client(s).`);
  if (skipped > 0) {
    console.log(`⚠️   ${skipped} admin(s) non modifié(s) (intentionnel).`);
  }
  console.log('\nLes utilisateurs peuvent réactiver le 2FA depuis leur profil à tout moment.');

  await mongoose.disconnect();
  console.log('\nDéconnecté. Script terminé.');
}

run().catch(err => {
  console.error('❌  Erreur :', err.message);
  mongoose.disconnect();
  process.exit(1);
});
