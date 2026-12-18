'use strict';
// Adaptateur de champs universel (SOLUTIONS_ADAPTATION_DEUX_APIS §8).
//
// Chaque fournisseur décrit ses champs à sa façon (Dhru : fields du produit ; UnlockRapide
// Classic : CUSTOM + Requires.Custom). Les adaptateurs les convertissent en FieldDef, puis
// buildProviderFields() construit les valeurs à envoyer à partir des champs saisis par le client.
//
// Garanties :
//  - la quantité ne vient JAMAIS du client : elle est imposée par le serveur (order.quantity) ;
//  - aucun champ non déclaré par le fournisseur n'est envoyé quand un schéma est connu ;
//  - un champ obligatoire manquant ou invalide bloque l'envoi AVANT toute requête payante.

/**
 * @typedef {Object} FieldDef
 * @property {string} name nom exact attendu par le fournisseur (ex. « IMEI », « Serial Number »)
 * @property {string} label libellé lisible
 * @property {string} type text|textarea|email|number|quantity|dropdown|checkbox|hidden|password|date|imei
 * @property {boolean} required
 * @property {string[]} options choix autorisés (dropdown)
 * @property {string} regex expression de validation fournie par le fournisseur ('' si aucune)
 * @property {number|null} minLength
 * @property {number|null} maxLength
 * @property {number|null} min bornes numériques (quantité)
 * @property {number|null} max
 * @property {boolean} adminOnly champ réservé à l'administration (jamais demandé au client)
 * @property {boolean} isPrimary champ principal (ex. <IMEI> chez UnlockRapide Classic)
 * @property {*} defaultValue
 * @property {string} description
 */

const FIELD_TYPES = Object.freeze([
  'text', 'textarea', 'email', 'number', 'quantity', 'dropdown', 'checkbox', 'hidden', 'password', 'date', 'imei',
]);

const TYPE_ALIASES = Object.freeze({
  textbox: 'text',
  string: 'text',
  input: 'text',
  textarea: 'textarea',
  select: 'dropdown',
  dropdown: 'dropdown',
  list: 'dropdown',
  radio: 'dropdown',
  email: 'email',
  mail: 'email',
  number: 'number',
  numeric: 'number',
  integer: 'number',
  int: 'number',
  qty: 'quantity',
  quantity: 'quantity',
  checkbox: 'checkbox',
  boolean: 'checkbox',
  hidden: 'hidden',
  password: 'password',
  date: 'date',
  imei: 'imei',
});

const QUANTITY_KEYS = new Set(['quantity', 'qty', 'qnt', 'quantite', 'credit', 'credits']);
const MAX_VALUE_LENGTH = 2000;
const MAX_REGEX_LENGTH = 300;
const MAX_REGEX_INPUT = 500; // au-delà, une règle mal écrite pourrait bloquer le serveur (ReDoS)

/** Normalise un nom de champ : casse, accents, espaces et ponctuation ignorés. */
function normalizeKey(value) {
  const text = String(value ?? '');
  const key = text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return key || text.trim().toLowerCase(); // nom sans aucune lettre latine (ex. « 序列号 ») : comparé tel quel
}

function toBool(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const s = String(value ?? '').trim().toLowerCase();
  return ['1', 'true', 'yes', 'on', 'oui', 'required', 'y'].includes(s);
}

function toNumberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toOptions(value) {
  if (Array.isArray(value)) return value.map((v) => (typeof v === 'object' && v !== null ? String(v.value ?? v.label ?? '') : String(v))).filter(Boolean);
  if (typeof value === 'string' && value.trim()) return value.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
}

/**
 * Convertit une description de champ quelconque en FieldDef.
 * Les adaptateurs passent ici leurs propres clés (fieldname, fieldtype, required=on, fieldoptions…).
 * @param {Object} input
 * @returns {FieldDef}
 */
function normalizeFieldDef(input = {}) {
  const name = String(input.name ?? input.fieldname ?? input.field ?? input.key ?? '').trim();
  const rawType = normalizeKey(input.type ?? input.fieldtype ?? input.input_type ?? 'text');
  let type = TYPE_ALIASES[rawType] || (FIELD_TYPES.includes(rawType) ? rawType : 'text');
  if (QUANTITY_KEYS.has(normalizeKey(name))) type = 'quantity';
  const options = toOptions(input.options ?? input.fieldoptions ?? input.choices);
  if (options.length && type === 'text') type = 'dropdown';
  const regexSource = String(input.regex ?? input.regexpr ?? input.validation ?? input.pattern ?? '').trim();
  return {
    name,
    label: String(input.label ?? input.title ?? input.customname ?? name).trim() || name,
    type,
    required: toBool(input.required ?? input.is_required ?? false),
    options,
    regex: regexSource.length <= MAX_REGEX_LENGTH ? regexSource : '',
    minLength: toNumberOrNull(input.minLength ?? input.min_length ?? input.minlength),
    maxLength: toNumberOrNull(input.maxLength ?? input.max_length ?? input.maxlength),
    min: toNumberOrNull(input.min ?? input.minqnt ?? input.min_qty ?? input.min_quantity),
    max: toNumberOrNull(input.max ?? input.maxqnt ?? input.max_qty ?? input.max_quantity),
    adminOnly: toBool(input.adminOnly ?? input.adminonly ?? false),
    isPrimary: toBool(input.isPrimary ?? input.primary ?? false),
    defaultValue: input.defaultValue ?? input.default ?? input.default_value ?? null,
    description: String(input.description ?? input.help ?? '').trim(),
  };
}

function isQuantityField(def) {
  return def && (def.type === 'quantity' || QUANTITY_KEYS.has(normalizeKey(def.name)));
}

function safeRegexTest(source, value) {
  if (!source) return true;
  if (value.length > MAX_REGEX_INPUT) return false;
  let pattern = source;
  let flags = '';
  const literal = /^\/(.+)\/([gimsuy]*)$/.exec(source);
  if (literal) {
    pattern = literal[1];
    flags = literal[2].replace(/[gy]/g, '');
  }
  try {
    return new RegExp(pattern, flags).test(value);
  } catch {
    return true; // regex fournisseur invalide : on ne bloque pas la commande pour autant
  }
}

/** Valeurs saisies par le client, sous forme d'objet simple, sans quantité. */
function sanitizeUserData(userData) {
  const source = userData instanceof Map ? Object.fromEntries(userData) : (userData || {});
  const clean = Object.create(null); // sans prototype : une clé « __proto__ » reste une donnée comme une autre
  for (const [key, value] of Object.entries(source)) {
    if (!normalizeKey(key)) continue;
    if (QUANTITY_KEYS.has(normalizeKey(key))) continue; // la quantité est imposée par le serveur
    if (value === null || value === undefined) continue;
    if (typeof value === 'object') continue; // les champs fournisseur sont des valeurs simples
    const text = String(value).trim();
    if (!text) continue;
    clean[key] = text.slice(0, MAX_VALUE_LENGTH);
  }
  return clean;
}

/**
 * Construit les valeurs à envoyer au fournisseur.
 *
 * Correspondance, dans l'ordre :
 *  1. fieldMapping explicite de l'admin (siteField → providerField) ;
 *  2. même nom normalisé (« IMEI » = « imei », « Serial Number » = « serial_number ») ;
 *  3. valeur par défaut du fournisseur.
 *
 * @param {Object} params
 * @param {FieldDef[]} [params.schema] champs déclarés par le fournisseur pour ce produit (catalogue)
 * @param {boolean} [params.schemaKnown] true : le produit est au catalogue, même s'il ne demande aucun champ
 * @param {{siteField:string, providerField:string, required?:boolean, defaultValue?:string}[]} [params.fieldMapping]
 * @param {Object|Map} [params.userData] champs saisis par le client (Order.userSubmittedData)
 * @param {number} [params.quantity=1] quantité calculée par le serveur (Order.quantity)
 * @returns {{fields:Object, missing:string[], invalid:{name:string, reason:string}[], quantityField:(string|null), unmapped:string[]}}
 *   unmapped : champs du client qu'aucune correspondance ne couvre (catalogue inconnu seulement)
 */
function buildProviderFields({ schema = [], schemaKnown = false, fieldMapping = [], userData = {}, quantity = 1 } = {}) {
  const values = sanitizeUserData(userData);
  const valuesByKey = new Map(Object.entries(values).map(([k, v]) => [normalizeKey(k), v]));
  const mappingByProviderKey = new Map();
  for (const m of fieldMapping || []) {
    if (!m || !m.providerField) continue;
    mappingByProviderKey.set(normalizeKey(m.providerField), m);
  }

  const fields = {};
  const missing = [];
  const invalid = [];
  let quantityField = null;
  const qty = Number(quantity);

  if (!Number.isInteger(qty) || qty < 1) {
    invalid.push({ name: 'quantity', reason: 'quantité non entière ou inférieure à 1' });
  }

  const defs = (schema || []).map((d) => (d && d.name !== undefined && d.type !== undefined ? d : normalizeFieldDef(d)));

  // Sans schéma connu (catalogue non synchronisé) : seul le mapping explicite de l'admin est utilisé.
  if (defs.length === 0 && !schemaKnown) {
    const covered = new Set((fieldMapping || []).map((m) => normalizeKey(m && m.siteField)));
    const unmapped = Object.keys(values).filter((key) => !covered.has(normalizeKey(key)));
    for (const m of fieldMapping || []) {
      if (!m || !m.providerField || !m.siteField) continue;
      if (QUANTITY_KEYS.has(normalizeKey(m.siteField))) {
        fields[m.providerField] = qty;
        quantityField = m.providerField;
        continue;
      }
      const value = values[m.siteField] ?? valuesByKey.get(normalizeKey(m.siteField));
      if (value !== undefined && value !== '') fields[m.providerField] = value;
      else if (m.defaultValue) fields[m.providerField] = String(m.defaultValue);
      else if (m.required) missing.push(m.providerField);
    }
    return { fields, missing, invalid, quantityField, unmapped };
  }

  for (const def of defs) {
    if (!def.name) continue;
    if (isQuantityField(def)) {
      quantityField = def.name;
      if (def.min !== null && qty < def.min) invalid.push({ name: def.name, reason: `quantité inférieure au minimum (${def.min})` });
      if (def.max !== null && def.max > 0 && qty > def.max) invalid.push({ name: def.name, reason: `quantité supérieure au maximum (${def.max})` });
      fields[def.name] = qty;
      continue;
    }
    if (def.adminOnly) continue;

    const mapping = mappingByProviderKey.get(normalizeKey(def.name));
    let value;
    if (mapping && mapping.siteField) value = values[mapping.siteField] ?? valuesByKey.get(normalizeKey(mapping.siteField));
    if (value === undefined) value = valuesByKey.get(normalizeKey(def.name));
    if ((value === undefined || value === '') && mapping && mapping.defaultValue) value = String(mapping.defaultValue);
    if ((value === undefined || value === '') && def.defaultValue !== null && def.defaultValue !== undefined && def.defaultValue !== '') {
      value = String(def.defaultValue);
    }

    if (value === undefined || value === '') {
      if (def.required) missing.push(def.name);
      continue;
    }

    const text = String(value);
    if (def.type === 'dropdown' && def.options.length && !def.options.includes(text)) {
      invalid.push({ name: def.name, reason: 'valeur hors des choix proposés' });
      continue;
    }
    if (def.minLength !== null && text.length < def.minLength) {
      invalid.push({ name: def.name, reason: `moins de ${def.minLength} caractères` });
      continue;
    }
    if (def.maxLength !== null && def.maxLength > 0 && text.length > def.maxLength) {
      invalid.push({ name: def.name, reason: `plus de ${def.maxLength} caractères` });
      continue;
    }
    if ((def.type === 'number') && !Number.isFinite(Number(text))) {
      invalid.push({ name: def.name, reason: 'nombre attendu' });
      continue;
    }
    if (def.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) {
      invalid.push({ name: def.name, reason: 'adresse email invalide' });
      continue;
    }
    if (!safeRegexTest(def.regex, text)) {
      invalid.push({ name: def.name, reason: 'format invalide' });
      continue;
    }
    fields[def.name] = text;
  }

  return { fields, missing, invalid, quantityField, unmapped: [] };
}

module.exports = {
  FIELD_TYPES,
  QUANTITY_KEYS,
  normalizeKey,
  normalizeFieldDef,
  isQuantityField,
  sanitizeUserData,
  buildProviderFields,
};
