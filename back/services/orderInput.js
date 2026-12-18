'use strict';
// Ce que le client commande, décidé une seule fois par le serveur :
//  - une seule quantité : celle qui est facturée est celle qui part chez le fournisseur ;
//  - aucun champ perdu en silence : un champ que le produit ne déclare pas est refusé, pas ignoré.
// Les mêmes règles (buildProviderFields) servent à la commande et à l'envoi au fournisseur.

const {
  QUANTITY_KEYS, normalizeKey, normalizeFieldDef, isQuantityField, buildProviderFields,
} = require('./providers/core/fields');

const QUANTITY_PATTERN = /^\d{1,7}$/;

/** Commande refusée : le message est destiné au client. */
class OrderRefused extends Error {
  constructor(httpStatus, message, extra = {}) {
    super(message);
    this.name = 'OrderRefused';
    this.httpStatus = httpStatus;
    this.extra = extra;
  }
}

// Formulaire d'un service manuel dont l'admin n'a déclaré aucun champ.
// Défini ici, et seulement ici : la page de commande l'affiche, la commande le contrôle.
const DEFAULT_FIELDS = Object.freeze({
  IMEI: [
    { name: 'imei', label: 'Numéro IMEI', type: 'text', required: true, validation: '^[0-9]{15}$', placeholder: '123456789012345', helpText: 'Composez *#06# pour obtenir votre IMEI' },
    { name: 'imageUrl', label: 'Lien image (optionnel)', type: 'url', required: false, placeholder: 'https://exemple.com/photo.jpg', helpText: "Photo de l'étiquette IMEI ou du téléphone" },
  ],
  Server: [
    { name: 'username', label: "Nom d'utilisateur (logiciel)", type: 'text', required: true, placeholder: 'john_doe', helpText: "Nom d'utilisateur du compte logiciel" },
    { name: 'email', label: 'Email (compte logiciel)', type: 'email', required: true, placeholder: 'votre@email.com', helpText: 'Email utilisé pour ouvrir le compte logiciel' },
  ],
  Credit: [
    { name: 'email', label: 'Email de réception', type: 'email', required: true, placeholder: 'votre@email.com', helpText: 'Les identifiants seront envoyés ici' },
    { name: 'quantity', label: 'Quantité', type: 'number', required: true, helpText: 'Nombre de crédits souhaités' },
  ],
  Rental: [
    { name: 'notes', label: 'Notes (optionnel)', type: 'text', required: false, placeholder: 'Informations complémentaires...' },
  ],
});

/** Champs demandés au client pour un service manuel. */
function fieldsOfService(service) {
  return service.fieldsRequired && service.fieldsRequired.length ? service.fieldsRequired : (DEFAULT_FIELDS[service.category] || []);
}

const positive = (n) => (n !== null && n !== undefined && n !== '' && Number.isFinite(Number(n)) && Number(n) > 0 ? Number(n) : null);
const highest = (...values) => Math.max(1, ...values.map(positive).filter((n) => n !== null));
const lowest = (...values) => {
  const given = values.map(positive).filter((n) => n !== null);
  return given.length ? Math.min(...given) : null;
};

/** Règles de commande d'un produit du catalogue : le plus strict entre fournisseur et admin. */
function catalogRules(item) {
  const fields = (item.fields || []).map(normalizeFieldDef);
  const field = fields.find(isQuantityField) || {};
  const supplier = item.quantity || {};
  return {
    fields,
    hasQuantity: Boolean(field.name) || Boolean(supplier.enabled),
    minQuantity: highest(field.min, supplier.min, item.minQuantity),
    maxQuantity: lowest(field.max, supplier.max, item.maxQuantity),
  };
}

/** Règles de commande d'un service manuel. maxQuantity 0 = pas de limite. */
function serviceRules(service) {
  const fields = fieldsOfService(service).map((f) => normalizeFieldDef(f.toObject ? f.toObject() : f));
  return {
    fields,
    hasQuantity: service.category === 'Credit' || fields.some(isQuantityField),
    minQuantity: highest(service.minQuantity),
    maxQuantity: lowest(service.maxQuantity),
  };
}

function decideQuantity(rules, userData, quantity) {
  const given = [quantity, ...Object.entries(userData).filter(([key]) => QUANTITY_KEYS.has(normalizeKey(key))).map(([, value]) => value)]
    .filter((value) => value !== undefined && value !== null && String(value).trim() !== '');

  const numbers = new Set(given.map((value) => (QUANTITY_PATTERN.test(String(value).trim()) ? Number(value) : NaN)));
  if ([...numbers].some((n) => !Number.isInteger(n) || n < 1)) throw new OrderRefused(400, 'La quantité doit être un nombre entier positif.');
  if (numbers.size > 1) throw new OrderRefused(400, 'Deux quantités différentes ont été reçues. Actualisez la page puis réessayez.');

  const [qty = 1] = numbers;
  if (!rules.hasQuantity) {
    if (qty > 1) throw new OrderRefused(400, 'Ce produit se commande à l\'unité : la quantité doit être 1.');
    return 1;
  }
  if (qty < rules.minQuantity) throw new OrderRefused(400, `Quantité minimale : ${rules.minQuantity}`);
  if (rules.maxQuantity !== null && qty > rules.maxQuantity) throw new OrderRefused(400, `Quantité maximale : ${rules.maxQuantity}`);
  return qty;
}

/**
 * Contrôle la saisie du client.
 * @param {{fields:Object[], hasQuantity:boolean, minQuantity:number, maxQuantity:(number|null)}} rules
 * @param {Object} userData champs saisis
 * @param {*} quantity quantité envoyée à part par la page (facultative)
 * @returns {{data:Object, quantity:number}} données à enregistrer, rangées sous les noms déclarés par le produit
 * @throws {OrderRefused}
 */
function readOrderInput(rules, userData, quantity) {
  const source = userData && typeof userData === 'object' && !Array.isArray(userData) ? userData : {};
  const qty = decideQuantity(rules, source, quantity);

  const labels = new Map(rules.fields.map((def) => [normalizeKey(def.name), def.label || def.name]));
  const accepted = new Set(rules.fields.filter((def) => !def.adminOnly).map((def) => normalizeKey(def.name)));
  const errors = [];

  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || value === null || String(value).trim() === '') continue;
    if (QUANTITY_KEYS.has(normalizeKey(key))) continue;
    if (!accepted.has(normalizeKey(key))) errors.push(`Champ inconnu : « ${key.slice(0, 60)} »`);
    else if (typeof value === 'object') errors.push(`Valeur invalide pour « ${labels.get(normalizeKey(key))} »`);
  }

  const { fields, missing, invalid } = buildProviderFields({ schema: rules.fields, userData: source, quantity: qty });
  const label = (name) => labels.get(normalizeKey(name)) || name;
  missing.forEach((name) => errors.push(`Le champ « ${label(name)} » est requis`));
  invalid.forEach(({ name, reason }) => errors.push(`« ${label(name)} » : ${reason}`));
  if (errors.length) throw new OrderRefused(400, errors.length === 1 ? errors[0] : 'Données invalides', { errors });

  return { data: storable(fields), quantity: qty };
}

/** MongoDB refuse « . » et « $ » dans un nom : ils sont retirés, l'envoi retrouve le champ sans la ponctuation. */
const storableName = (name) => String(name).replace(/\./g, '').replace(/^\$+/, '');
function storable(fields) {
  return Object.fromEntries(Object.entries(fields).map(([name, value]) => [storableName(name), value]));
}

module.exports = { OrderRefused, DEFAULT_FIELDS, fieldsOfService, catalogRules, serviceRules, readOrderInput, storableName };
