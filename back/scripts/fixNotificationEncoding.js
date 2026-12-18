// scripts/fixNotificationEncoding.js
// Corrige les notifications déjà stockées en base avec de la corruption UTF-8 (mojibake)
// Usage : node back/scripts/fixNotificationEncoding.js --confirmer
'use strict';

require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const mongoose = require('mongoose');
const { confirmedUri } = require('./guard');
const Notification = require('../models/Notification');

// Table de remplacement : séquence corrompue → caractère correct
const FIXES = [
  ['ðŸ’°', '💰'],  // ðŸ'°  → 💰
  ['â€”',       '—' ],  // â€"   → —
  ['â”€',       '─' ],  // â"€   → ─ (cosmétique dans title)
  ['Ã©',             'é' ],  // Ã©   → é
  ['Ã¨',             'è' ],  // Ã¨   → è
  ['Ã ',             'à' ],  // Ã     → à
  ['Ãª',             'ê' ],  // Ãª   → ê
  ['Ã§',             'ç' ],  // Ã§   → ç
  ['Ã»',             'û' ],  // Ã»   → û
  ['Ã´',             'ô' ],  // Ã´   → ô
  ['Ã®',             'î' ],  // Ã®   → î
  ['Ã¹',             'ù' ],  // Ã¹   → ù
  ['Ã\u0089',             'É' ],  // Ã‰   → É
];

function fixString(str) {
  if (!str) return str;
  let s = str;
  for (const [bad, good] of FIXES) {
    if (s.includes(bad)) s = s.split(bad).join(good);
  }
  return s;
}

async function run() {
  await mongoose.connect(confirmedUri());
  console.log('Connected to MongoDB');

  const notifications = await Notification.find({}).lean();
  let fixed = 0;

  for (const n of notifications) {
    const newTitle   = fixString(n.title);
    const newMessage = fixString(n.message);

    if (newTitle !== n.title || newMessage !== n.message) {
      await Notification.findByIdAndUpdate(n._id, {
        title:   newTitle,
        message: newMessage,
      });
      fixed++;
    }
  }

  console.log(`Done — ${fixed} notification(s) corrigée(s) sur ${notifications.length} au total.`);
  await mongoose.disconnect();
}

run().catch(err => { console.error(err); process.exit(1); });
