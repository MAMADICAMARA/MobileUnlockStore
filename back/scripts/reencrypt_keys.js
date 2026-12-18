// back/scripts/reencrypt_keys.js
// F06 fix : re-chiffre toutes les clés API stockées en DB avec la nouvelle ENCRYPTION_KEY.
// Usage :
//   OLD_KEY=<ancienne_cle_32_chars> NEW_KEY=<nouvelle_cle_32_chars> node back/scripts/reencrypt_keys.js --confirmer
//
// Prérequis : MONGODB_URI dans .env (ou passé en env var).
// La nouvelle clé DOIT être mise à jour dans .env AVANT de redémarrer le serveur.
'use strict';
require('dotenv').config();
const mongoose = require('mongoose');
const { confirmedUri } = require('./guard');
const crypto   = require('crypto');

const OLD_KEY = process.env.OLD_KEY;
const NEW_KEY = process.env.NEW_KEY;

if (!OLD_KEY || OLD_KEY.length !== 32) {
  console.error('❌  OLD_KEY manquant ou != 32 caractères.');
  process.exit(1);
}
if (!NEW_KEY || NEW_KEY.length !== 32) {
  console.error('❌  NEW_KEY manquant ou != 32 caractères.');
  process.exit(1);
}
if (OLD_KEY === NEW_KEY) {
  console.error('❌  OLD_KEY et NEW_KEY sont identiques — rien à faire.');
  process.exit(1);
}

const decryptWith = (ciphertext, key) => {
  const [ivHex, encHex] = String(ciphertext).split(':');
  const iv  = Buffer.from(ivHex, 'hex');
  const enc = Buffer.from(encHex, 'hex');
  const dec = crypto.createDecipheriv('aes-256-cbc', Buffer.from(key), iv);
  return Buffer.concat([dec.update(enc), dec.final()]).toString('utf8');
};

const encryptWith = (plaintext, key) => {
  const iv     = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-cbc', Buffer.from(key), iv);
  const enc    = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  return iv.toString('hex') + ':' + enc.toString('hex');
};

const reencrypt = (value) => {
  if (!value || !String(value).includes(':')) return value; // pas chiffré
  const plain = decryptWith(value, OLD_KEY);
  return encryptWith(plain, NEW_KEY);
};

async function main() {
  await mongoose.connect(confirmedUri());
  console.log('✅  Connecté à MongoDB');

  // ── PaymentProvider.apiKeys ─────────────────────────────────────────────────
  const PaymentProvider = require('../models/PaymentProvider');
  const providers = await PaymentProvider.find({});
  let ppCount = 0;
  for (const p of providers) {
    let changed = false;
    const fields = ['key1', 'key2', 'key3', 'key4', 'webhookSecret'];
    for (const f of fields) {
      if (p.apiKeys?.[f]) {
        try {
          p.apiKeys[f] = reencrypt(p.apiKeys[f]);
          changed = true;
        } catch (e) {
          console.warn(`⚠️  PaymentProvider ${p._id} apiKeys.${f} : impossible de déchiffrer — ignoré (${e.message})`);
        }
      }
    }
    if (changed) {
      p.markModified('apiKeys');
      await p.save();
      ppCount++;
      console.log(`  → PaymentProvider re-chiffré : ${p.name || p._id}`);
    }
  }

  // ── Provider.apiConfig.apiKey ───────────────────────────────────────────────
  const Provider = require('../models/Provider');
  const fournisseurs = await Provider.find({});
  let pCount = 0;
  for (const p of fournisseurs) {
    if (p.apiConfig?.apiKey) {
      try {
        p.apiConfig.apiKey = reencrypt(p.apiConfig.apiKey);
        p.markModified('apiConfig');
        await p.save();
        pCount++;
        console.log(`  → Provider re-chiffré : ${p.name || p._id}`);
      } catch (e) {
        console.warn(`⚠️  Provider ${p._id} apiConfig.apiKey : impossible de déchiffrer — ignoré (${e.message})`);
      }
    }
  }

  console.log(`\n✅  Terminé — ${ppCount} PaymentProvider(s) + ${pCount} Provider(s) re-chiffrés.`);
  console.log('   Mettez à jour ENCRYPTION_KEY dans .env puis redémarrez le serveur.');
  await mongoose.disconnect();
}

main().catch(e => { console.error('Erreur fatale :', e); process.exit(1); });
