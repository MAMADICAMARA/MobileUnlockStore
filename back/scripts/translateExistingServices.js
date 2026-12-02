/**
 * Script de migration : traduit en anglais tous les services
 * qui n'ont pas encore de translations.en.name.
 *
 * Usage :
 *   node back/scripts/translateExistingServices.js
 *
 * Prérequis : DEEPL_API_KEY renseigné dans back/.env
 */
require('dotenv').config();
const mongoose = require('mongoose');
const Service  = require('../models/Service');
const { translateServiceFields } = require('../utils/translateService');
// Note: utilise DeepLClient (deepl-node v2)

const MONGO_URI = process.env.MONGO_URI || process.env.MONGODB_URI;

(async () => {
  if (!process.env.DEEPL_API_KEY) {
    console.error('❌  DEEPL_API_KEY manquant dans .env');
    process.exit(1);
  }

  await mongoose.connect(MONGO_URI);
  console.log('✅  MongoDB connecté');

  const services = await Service.find({
    $or: [
      { 'translations.en.name': { $exists: false } },
      { 'translations.en.name': '' },
    ],
  });

  console.log(`📋  ${services.length} service(s) à traduire…`);

  let ok = 0, fail = 0;
  for (const service of services) {
    const result = await translateServiceFields(service.name, service.description);
    if (result.translations) {
      service.translations = result.translations;
      await service.save();
      console.log(`  ✓ ${service.name} → "${result.translations.en.name}"`);
      ok++;
    } else {
      console.warn(`  ✗ Échec pour : ${service.name}`);
      fail++;
    }
  }

  console.log(`\nTerminé : ${ok} traduits, ${fail} échecs.`);
  await mongoose.disconnect();
  process.exit(0);
})();
