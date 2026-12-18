'use strict';
// Secours : réactive un compte admin bloqué et coupe le mode maintenance.
// Agit sur la base désignée par back/.env (la base en ligne si c'est elle qui y est inscrite).
//
// Usage, depuis le dossier back : node EMERGENCY_unblock.js adresse@exemple.com

require('dotenv').config();
const mongoose = require('mongoose');
const User = require('./models/User');
const SystemSettings = require('./models/SystemSettings');

async function main() {
  const email = (process.argv[2] || '').trim().toLowerCase();
  if (!email) throw new Error('Indiquez l\'adresse du compte admin : node EMERGENCY_unblock.js adresse@exemple.com');
  await mongoose.connect(process.env.MONGO_URI);

  // Seulement un compte déjà admin : ce script ne peut pas servir à en créer un.
  const { matchedCount } = await User.updateOne({ email, role: 'admin' }, { $set: { isActive: true, failedLoginAttempts: 0, lockUntil: null } });
  if (!matchedCount) throw new Error('Aucun compte admin avec cette adresse.');
  await SystemSettings.updateOne({ key: 'global' }, { $set: { maintenanceMode: false, maintenanceActivatedAt: null, maintenanceActivatedBy: null } });
  console.log(`✅ Compte réactivé et maintenance coupée (base « ${mongoose.connection.name} »).`);
}

main()
  .catch((err) => { console.error(`❌ ${err.message}`); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
