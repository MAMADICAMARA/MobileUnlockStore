'use strict';
// Masquage des données sensibles avant toute journalisation ou stockage de réponse brute.
// Ne jamais journaliser : jeton Bearer, clé API, identifiants, IMEI complet, champs client complets.

const crypto = require('crypto');

const SECRET_KEY_PATTERN = /^(authorization|proxy-authorization|x-api-key|x-api-username|apiaccesskey|api_key|apikey|api-token|token|access_token|refresh_token|bearer|password|passwd|secret|webhooksecret|webhook_secret|masterkey|private_key|privatekey|hash|signature|key[1-4])$/i;
const IMEI_KEY_PATTERN = /^(imei|imei1|imei2|serial|serialnumber|serial_number|sn|meid|esn|udid|ecid)$/i;
const PERSONAL_KEY_PATTERN = /^(email|mail|phone|telephone|tel|username|user|login|account|password|pass|pin|code)$/i;
const LONG_DIGITS = /^\d{11,20}$/;
const MAX_DEPTH = 6;
const MAX_ARRAY = 50;
const MAX_STRING = 500;

/** Masque une valeur d'identifiant matériel : garde 4 premiers et 4 derniers caractères. */
function maskIdentifier(value) {
  const s = String(value ?? '');
  if (s.length <= 8) return '•'.repeat(Math.max(s.length, 3));
  return `${s.slice(0, 4)}${'•'.repeat(s.length - 8)}${s.slice(-4)}`;
}

/** Masque une donnée personnelle courte (email, identifiant de compte…). */
function maskPersonal(value) {
  const s = String(value ?? '');
  const at = s.indexOf('@');
  if (at > 0) return `${s[0]}•••${s.slice(at)}`;
  if (s.length <= 2) return '••';
  return `${s[0]}•••${s[s.length - 1]}`;
}

/**
 * Copie profonde masquée d'une valeur (réponse fournisseur, payload…), bornée en taille.
 * @param {unknown} value
 * @param {number} [depth]
 * @returns {unknown}
 */
function redact(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (depth > MAX_DEPTH) return '[tronqué]';
  if (typeof value === 'string') {
    if (LONG_DIGITS.test(value)) return maskIdentifier(value);
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…[tronqué]` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Buffer.isBuffer(value)) return `[binaire ${value.length} octets]`;
  if (Array.isArray(value)) {
    const out = value.slice(0, MAX_ARRAY).map((item) => redact(item, depth + 1));
    if (value.length > MAX_ARRAY) out.push(`[${value.length - MAX_ARRAY} éléments tronqués]`);
    return out;
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (SECRET_KEY_PATTERN.test(key)) {
        out[key] = '[masqué]';
      } else if (IMEI_KEY_PATTERN.test(key) && (typeof val === 'string' || typeof val === 'number')) {
        out[key] = maskIdentifier(val);
      } else if (PERSONAL_KEY_PATTERN.test(key) && typeof val === 'string') {
        // Chaînes seulement : un « code » numérique (ex. "code": 200 chez Dhru) reste lisible.
        out[key] = maskPersonal(val);
      } else {
        out[key] = redact(val, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

/** JSON à clés triées : même contenu → même empreinte. */
function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

/** Empreinte SHA-256 d'un payload (permet de comparer sans stocker les données client). */
function hashPayload(payload) {
  if (payload === undefined) return null;
  const text = typeof payload === 'string' ? payload : stableStringify(payload);
  return crypto.createHash('sha256').update(text).digest('hex');
}

module.exports = { redact, hashPayload, stableStringify, maskIdentifier, maskPersonal };
