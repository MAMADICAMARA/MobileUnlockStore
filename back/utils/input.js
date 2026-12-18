'use strict';
// Lecture prudente de ce qu'envoie un navigateur : un type inattendu donne un 400 clair, jamais une panne.

const OBJECT_ID = /^[0-9a-f]{24}$/i;

/** Demande refusée : le message est destiné à la personne qui l'a envoyée. */
class BadRequest extends Error {
  constructor(message, { status = 400, code } = {}) {
    super(message);
    this.name = 'BadRequest';
    this.httpStatus = status;
    if (code) this.code = code;
  }
}

const isId = (value) => typeof value === 'string' && OBJECT_ID.test(value);
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Texte saisi : absent → '' ; autre chose qu'un texte → refus. */
function text(value, label, { min = 0, max = 1000 } = {}) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw new BadRequest(`${label} : texte attendu.`);
  const clean = value.trim();
  if (clean.length < min) throw new BadRequest(min === 1 ? `${label} : champ requis.` : `${label} : ${min} caractères au minimum.`);
  if (clean.length > max) throw new BadRequest(`${label} : ${max} caractères au maximum.`);
  return clean;
}

/** Choix dans une liste fermée ; absent ou inconnu → undefined (filtre ignoré). */
const oneOf = (value, allowed) => (allowed.includes(value) ? value : undefined);

/** Recherche libre : « contient », sans tenir compte des majuscules ; vide ou inattendu → null. */
function searchPattern(value, max = 100) {
  const words = typeof value === 'string' ? value.replace(/\0/g, '').trim().slice(0, max) : '';
  return words ? new RegExp(escapeRegExp(words), 'i') : null;
}

/** Pagination d'une liste, toujours bornée. */
function pageOf(query, { limit: fallback = 20, max = 100 } = {}) {
  const whole = (value, or) => { const n = Number.parseInt(value, 10); return Number.isFinite(n) && n > 0 ? n : or; };
  const page = Math.min(whole(query.page, 1), 1_000_000);
  const limit = Math.min(whole(query.limit, fallback), max);
  return { page, limit, skip: (page - 1) * limit, describe: (total) => ({ total, page, limit, pages: Math.ceil(total / limit) }) };
}

/** Sur tout le routeur : un identifiant d'URL mal formé est refusé avant d'atteindre la base. */
function requireIds(router, ...names) {
  for (const name of names) {
    router.param(name, (req, res, next, value) => next(isId(value) ? undefined : new BadRequest('Identifiant invalide.')));
  }
}

module.exports = { BadRequest, isId, isObject, escapeRegExp, text, oneOf, searchPattern, pageOf, requireIds };
