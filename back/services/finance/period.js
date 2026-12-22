'use strict';
// Périodes du Récapitulatif. Heure de Conakry = UTC (pas d'heure d'été) : tous les calculs sont en UTC.
// Une période est un intervalle [from, to[ de jours entiers.

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 3 * 366;
const PRESETS = Object.freeze(['month', 'prev_month', '30d', 'year', 'custom']);
const GRANULARITIES = Object.freeze(['day', 'week', 'month']);

class PeriodError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PeriodError';
    this.httpStatus = 400;
    this.code = 'INVALID_PERIOD';
  }
}

const startOfDay = (date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
const startOfMonth = (date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
const addDays = (date, n) => new Date(date.getTime() + n * DAY_MS);
const addMonths = (date, n) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + n, 1));
const daysBetween = (a, b) => Math.round((b.getTime() - a.getTime()) / DAY_MS);
const isoDay = (date) => date.toISOString().slice(0, 10);

/** « AAAA-MM-JJ » → Date à minuit UTC ; null si la date n'existe pas. */
function parseDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || isoDay(date) !== value ? null : date;
}

/**
 * @param {{preset?:string, from?:string, to?:string, granularity?:string}} query  to : dernier jour inclus
 * @returns {{preset:string, from:Date, to:Date, granularity:string, days:number}}
 */
function resolvePeriod({ preset = 'month', from, to, granularity } = {}, now = new Date()) {
  if (!PRESETS.includes(preset)) throw new PeriodError('Période inconnue.');
  const today = startOfDay(now);
  let start;
  let end;
  if (preset === 'month') { start = startOfMonth(today); end = addMonths(start, 1); }
  if (preset === 'prev_month') { end = startOfMonth(today); start = addMonths(end, -1); }
  if (preset === '30d') { end = addDays(today, 1); start = addDays(end, -30); }
  if (preset === 'year') { start = new Date(Date.UTC(today.getUTCFullYear(), 0, 1)); end = new Date(Date.UTC(today.getUTCFullYear() + 1, 0, 1)); }
  if (preset === 'custom') {
    start = parseDay(from);
    const last = parseDay(to);
    if (!start || !last) throw new PeriodError('Dates invalides : format AAAA-MM-JJ attendu.');
    if (last < start) throw new PeriodError('La date de fin doit suivre la date de début.');
    end = addDays(last, 1);
  }
  const days = daysBetween(start, end);
  if (days > MAX_RANGE_DAYS) throw new PeriodError('Période trop longue (3 ans au plus).');
  const chosen = granularity === undefined || granularity === '' ? (days <= 62 ? 'day' : days <= 190 ? 'week' : 'month') : granularity;
  if (!GRANULARITIES.includes(chosen)) throw new PeriodError('Regroupement inconnu : day, week ou month.');
  return { preset, from: start, to: end, granularity: chosen, days };
}

/** Intervalles du graphique : jours, semaines (du lundi) ou mois, coupés aux bornes de la période. */
function buckets({ from, to, granularity }) {
  const list = [];
  let cursor = from;
  while (cursor < to) {
    let next;
    if (granularity === 'day') next = addDays(cursor, 1);
    else if (granularity === 'week') next = addDays(cursor, 7 - ((cursor.getUTCDay() + 6) % 7));
    else next = addMonths(cursor, 1);
    if (next > to) next = to;
    list.push({ key: isoDay(cursor), from: cursor, to: next });
    cursor = next;
  }
  return list;
}

module.exports = {
  resolvePeriod, buckets, parseDay, isoDay, startOfDay, startOfMonth, addDays, addMonths, daysBetween,
  PeriodError, PRESETS, GRANULARITIES, DAY_MS,
};
