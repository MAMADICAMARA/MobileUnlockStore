// back/utils/encryption.js
// AES-256-GCM (authenticated encryption) pour les clés API fournisseurs.
// Rétrocompatible : les valeurs chiffrées en CBC (ancien format) continuent de se déchiffrer.
const crypto = require('crypto');

const IV_LENGTH_GCM = 12; // 96 bits — recommandé pour GCM (NIST SP 800-38D)

const getKey = () => {
  const key = process.env.ENCRYPTION_KEY;
  if (!key || key.length !== 32) {
    throw new Error('ENCRYPTION_KEY doit être définie et faire exactement 32 caractères.');
  }
  return Buffer.from(key, 'utf8');
};

// Chiffre avec AES-256-GCM. Format : "v2:<ivHex>:<authTagHex>:<ciphertextHex>"
const encrypt = (text) => {
  const iv = crypto.randomBytes(IV_LENGTH_GCM);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag(); // 16 octets par défaut (128 bits)
  return 'v2:' + iv.toString('hex') + ':' + tag.toString('hex') + ':' + encrypted.toString('hex');
};

// Déchiffre — détecte automatiquement GCM (v2:) ou CBC (ancien format).
const decrypt = (text) => {
  const str = String(text);

  if (str.startsWith('v2:')) {
    // ── Format GCM ───────────────────────────────────────────────────────────
    const parts = str.split(':');
    if (parts.length !== 4) throw new Error('Format de chiffrement GCM invalide.');
    const [, ivHex, tagHex, encHex] = parts;
    const iv         = Buffer.from(ivHex,  'hex');
    const authTag    = Buffer.from(tagHex,  'hex');
    const ciphertext = Buffer.from(encHex,  'hex');
    const decipher   = crypto.createDecipheriv('aes-256-gcm', getKey(), iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }

  // ── Format CBC (rétrocompatibilité) ──────────────────────────────────────
  const [ivHex, encHex] = str.split(':');
  if (!ivHex || !encHex) throw new Error('Format de chiffrement CBC invalide.');
  const iv         = Buffer.from(ivHex, 'hex');
  const ciphertext = Buffer.from(encHex, 'hex');
  const decipher   = crypto.createDecipheriv('aes-256-cbc', getKey(), iv);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
};

module.exports = { encrypt, decrypt };
