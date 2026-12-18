'use strict';
// back/scripts/setup_unlockrapide.js
// Configure le fournisseur UnlockRapide en base de données.
//
// UTILISATION (PowerShell) :
//   $env:UNLOCKRAPIDE_TOKEN = "ton-token-bearer-ici"
//   node scripts/setup_unlockrapide.js --confirmer
//   Remove-Item Env:\UNLOCKRAPIDE_TOKEN
//
// Le token n'est jamais écrit dans un fichier — il part directement en mémoire,
// est chiffré avec ENCRYPTION_KEY, puis stocké en base. La DB ne voit jamais
// le token en clair.
//
// Pour trouver ton token : connecte-toi sur unlockrapide.com → espace revendeur
// → API / Paramètres API → Bearer Token (ou API Key).
//
// Ce script est IDEMPOTENT : si un fournisseur avec le slug "unlockrapide-pro"
// existe déjà, il met à jour la configuration au lieu d'en créer un doublon.

require('dotenv').config();
const mongoose = require('mongoose');
const { confirmedUri } = require('./guard');
const { encrypt } = require('../utils/encryption');
const Provider  = require('../models/Provider');

const TOKEN = process.env.UNLOCKRAPIDE_TOKEN;

// ── Validation du token ────────────────────────────────────────────────────
if (!TOKEN || TOKEN.trim().length < 10) {
  console.error('\n❌  Token manquant ou trop court.');
  console.error('   Lance d\'abord : $env:UNLOCKRAPIDE_TOKEN = "ton-token-ici"\n');
  process.exit(1);
}

async function main() {
  await mongoose.connect(confirmedUri());
  console.log('✅  Connecté à MongoDB');

  // ── Chiffrement du token ───────────────────────────────────────────────────
  // encrypt() utilise AES-256-CBC avec ENCRYPTION_KEY (maintenant 3c3662b...)
  // Le token en clair disparaît dès que cette variable est écrasée.
  const encryptedToken = encrypt(TOKEN.trim());
  console.log('🔐  Token chiffré (AES-256-CBC)');

  // ── Document Provider ──────────────────────────────────────────────────────
  const config = {
    name:            'UnlockRapide Pro',
    slug:            'unlockrapide-pro',
    description:     'Fournisseur UnlockRapide — API Reseller Pro (Dhru Fusion Pro)',
    isActive:        true,

    // Type d'intégration : dit au moteur d'utiliser l'adaptateur unlockrapidePro.js
    integrationType: 'unlockrapide_pro',

    // L'automatisation est DÉSACTIVÉE par défaut — tu l'actives manuellement
    // dans l'interface admin APRÈS avoir vérifié que tout fonctionne.
    // C'est la sécurité principale : aucune commande réelle ne part tant que
    // automationEnabled est false, même si un service lui est associé.
    automationEnabled: false,

    apiConfig: {
      baseUrl:            'https://unlockrapide.com/api/reseller/v1',
      authType:           'bearer',
      apiKey:             encryptedToken,  // jamais en clair après ce point
      requestFormat:      'json',
      httpMethod:         'POST',
      environment:        'production',
      // orderEndpoint non requis pour unlockrapide_pro (l'adaptateur connaît ses chemins)
      orderEndpoint:      '',
      statusEndpoint:     '',
      readTimeoutMs:      30000,
      placementTimeoutMs: 45000,
      // 'array' = format documenté Dhru Fusion Pro : [{ IMEI, reference_id, Quantity }]
      dhruFieldsShape:    'array',
    },

    trackingConfig: {
      // 'polling' : le moteur interroge l'API toutes les N secondes pour savoir si c'est fait.
      // Passe en 'webhook' si UnlockRapide supporte les callbacks HTTP (voir leur doc).
      mode:                      'polling',
      webhookSecret:             '',
      initialPollSeconds:        30,   // premier check 30s après l'envoi
      pollSeconds:               60,   // ensuite toutes les 60s
      maxPollSeconds:            900,  // ralentit jusqu'à max 15 min entre checks
      unavailableBackoffSeconds: 300,  // si le service est indisponible, attendre 5 min
    },

    retryConfig: {
      maxRetries:          3,
      retryDelays:         [60, 300, 900],  // 1 min, 5 min, 15 min
      autoRefundOnFailure: true,            // rembourse le client si toutes les tentatives échouent
    },
  };

  // ── Upsert — création ou mise à jour ──────────────────────────────────────
  const existing = await Provider.findOne({ slug: 'unlockrapide-pro' });

  if (existing) {
    // Mise à jour : on remplace la config mais on garde l'_id et les stats
    await Provider.updateOne({ slug: 'unlockrapide-pro' }, { $set: config });
    console.log('♻️   Fournisseur "UnlockRapide Pro" mis à jour (existait déjà)');
  } else {
    await Provider.create(config);
    console.log('✅  Fournisseur "UnlockRapide Pro" créé');
  }

  // ── Prochaine étape ────────────────────────────────────────────────────────
  console.log('\n📋  Prochaines étapes :');
  console.log('  1. Lance : node scripts/check_provider_connection.js --confirmer');
  console.log('     → Vérifie que le token fonctionne (getAccount sans commande réelle)');
  console.log('  2. Si OK, synchronise le catalogue : via l\'interface admin');
  console.log('     Fournisseurs → UnlockRapide Pro → Synchroniser le catalogue');
  console.log('  3. Associe un service à un produit du catalogue');
  console.log('  4. Active l\'automatisation dans l\'interface admin');
  console.log('     (bouton "Activer l\'automatisation" sur la fiche fournisseur)\n');

  await mongoose.disconnect();
  console.log('🔌  Déconnecté de MongoDB');
}

main().catch(err => {
  console.error('❌  Erreur :', err.message);
  process.exit(1);
});
