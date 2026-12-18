'use strict';
// back/scripts/setup_gsmpayme.js
// Crée (ou met à jour) le provider GsmPayme en base de données.
//
// UTILISATION (PowerShell) :
//   $env:GSMPAYME_API_KEY      = "1f9a4c7e2b8d..."   # 48 hex chars — onglet Developer/API
//   $env:GSMPAYME_CB_SECRET    = "votre-callback-secret"  # Callback Secret du dashboard
//   node scripts/setup_gsmpayme.js --confirmer
//   Remove-Item Env:\GSMPAYME_API_KEY, Env:\GSMPAYME_CB_SECRET
//
// Les clés ne sont JAMAIS écrites dans un fichier — elles partent directement
// en mémoire, sont chiffrées (ENCRYPTION_KEY), puis stockées en base.
//
// IDEMPOTENT : si un PaymentProvider avec slug "gsmpayme" existe déjà,
// le script met à jour les clés sans créer de doublon.
//
// Après exécution, activez le provider depuis l'interface admin :
//   PATCH /api/payments/providers/:id/toggle  { isActive: true }

require('dotenv').config();
const mongoose = require('mongoose');
const { confirmedUri } = require('./guard');
const { encrypt }        = require('../utils/encryption');
const PaymentProvider    = require('../models/PaymentProvider');

const API_KEY   = process.env.GSMPAYME_API_KEY;
const CB_SECRET = process.env.GSMPAYME_CB_SECRET;

// ── Validation ────────────────────────────────────────────────────────────────
if (!API_KEY || API_KEY.trim().length < 20) {
  console.error('\n❌  GSMPAYME_API_KEY manquante ou trop courte.');
  console.error('   $env:GSMPAYME_API_KEY = "votre-api-key"\n');
  process.exit(1);
}
if (!CB_SECRET || CB_SECRET.trim().length < 8) {
  console.error('\n❌  GSMPAYME_CB_SECRET manquant ou trop court.');
  console.error('   $env:GSMPAYME_CB_SECRET = "votre-callback-secret"\n');
  process.exit(1);
}

// ── Main ──────────────────────────────────────────────────────────────────────
(async () => {
  await mongoose.connect(confirmedUri());
  console.log('✅ MongoDB connecté');

  const encryptedApiKey  = encrypt(API_KEY.trim());
  const encryptedSecret  = encrypt(CB_SECRET.trim());

  const patch = {
    name:        'GsmPayme',
    slug:        'gsmpayme',
    type:        'crypto',          // USDT, Binance Pay, mobile money
    isActive:    false,             // activer depuis l'admin après vérification
    environment: 'production',      // GsmPayme n'a pas de sandbox
    apiKeys: {
      key1:          encryptedApiKey,   // API Key
      key2:          '',
      key3:          '',
      key4:          '',
      webhookSecret: encryptedSecret,   // Callback Secret (HMAC-SHA256)
    },
    limits: {
      minAmount:                     1,       // en USD (devise GsmPayme)
      maxAmount:                     10000,
      currency:                      'USD',
      exchangeRateToProviderCurrency: 1,      // ajuster si solde en GNF
    },
    config: {
      returnUrl:   process.env.SITE_BASE_URL ? `${process.env.SITE_BASE_URL}/client/payment-return` : '',
      cancelUrl:   '',
      extraParams: {
        // amounts : laisser vide — l'admin peut ajouter via PUT /providers/:id
        // gateway : laisser vide → le client voit tous les modes actifs
        timeout: 30,
      },
    },
    supportedMethods: ['usdtdirect', 'binance', 'gateiou', 'waafipay', 'edahab'],
    quickAmounts:     [5, 10, 20, 50, 100],  // en USD
  };

  const existing = await PaymentProvider.findOne({ slug: 'gsmpayme' });

  if (existing) {
    await PaymentProvider.updateOne({ slug: 'gsmpayme' }, { $set: patch });
    console.log(`✅ Provider GsmPayme mis à jour (id: ${existing._id})`);
  } else {
    const created = await PaymentProvider.create(patch);
    console.log(`✅ Provider GsmPayme créé (id: ${created._id})`);
  }

  console.log('\n📌 Prochaine étape : activez le provider depuis l\'interface admin.');
  console.log('   PUT /api/payments/providers/:id  ou PATCH /api/payments/providers/:id/toggle\n');

  await mongoose.disconnect();
})();
