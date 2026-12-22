'use strict';
// Imputation des charges sur une période : UNE règle, utilisée telle quelle par les cartes, les tableaux et
// les graphiques du Récapitulatif. Calcul en micro-GNF (BigInt), arrondi au GNF à la toute fin.
//
//  - récurrente : équivalent mensuel (trimestrielle ÷ 3, annuelle ÷ 12) réparti au prorata des jours de
//    chaque mois civil, entre sa date de début et sa date de fin (exclue). Mois civil complet = montant mensuel.
//  - ponctuelle : comptée en entier à sa date, OU, si l'amortissement est activé, répartie en N parts égales
//    sur N mois civils à partir du mois de paiement. Jamais les deux.
//  - variable : comptée en entier à sa date.
//  - annulée : jamais comptée.

const { addMonths, startOfMonth, daysBetween } = require('./period');

const MICRO = 1_000_000n;
const MONTHS_PER = Object.freeze({ monthly: 1n, quarterly: 3n, yearly: 12n });

const maxDate = (a, b) => (a > b ? a : b);
const minDate = (a, b) => (a < b ? a : b);

/** Part (micro-GNF) d'un montant mensuel sur [from, to[, au prorata des jours de chaque mois civil. */
function monthlyShare(monthlyMicro, start, end, from, to) {
  const lo = maxDate(start, from);
  const hi = end ? minDate(end, to) : to;
  if (!(lo < hi)) return 0n;
  let total = 0n;
  for (let month = startOfMonth(lo); month < hi; month = addMonths(month, 1)) {
    const next = addMonths(month, 1);
    const days = daysBetween(maxDate(month, lo), minDate(next, hi));
    if (days > 0) total += (monthlyMicro * BigInt(days)) / BigInt(daysBetween(month, next));
  }
  return total;
}

const inRange = (date, from, to) => date >= from && date < to;

/**
 * Part d'une charge imputée à [from, to[, en micro-GNF.
 * @param {Object} expense  document Expense (lean)
 */
function allocateMicro(expense, from, to) {
  if (expense.status === 'cancelled') return 0n;
  const amount = BigInt(expense.amountGnf) * MICRO;
  const start = new Date(expense.startDate);
  if (expense.kind === 'recurring') {
    const per = MONTHS_PER[expense.frequency];
    if (!per) return 0n;
    return monthlyShare(amount / per, start, expense.endDate ? new Date(expense.endDate) : null, from, to);
  }
  if (expense.kind === 'one_off' && expense.amortizationMonths > 1) {
    const first = startOfMonth(start);
    const months = BigInt(expense.amortizationMonths);
    return monthlyShare(amount / months, first, addMonths(first, expense.amortizationMonths), from, to);
  }
  return inRange(start, from, to) ? amount : 0n;
}

/**
 * Arrondit des montants micro-GNF au GNF en gardant leur somme exacte (plus forts restes) :
 * la somme des lignes d'un tableau ou des barres d'un graphique est toujours égale au total affiché.
 * @param {bigint[]} micros
 * @returns {number[]}
 */
function apportion(micros) {
  const total = micros.reduce((a, b) => a + b, 0n);
  const target = (total + MICRO / 2n) / MICRO; // arrondi au plus proche (montants positifs)
  const floors = micros.map((m) => m / MICRO);
  let missing = target - floors.reduce((a, b) => a + b, 0n);
  const order = micros.map((m, i) => [m % MICRO, i]).sort((a, b) => (b[0] > a[0] ? 1 : b[0] < a[0] ? -1 : a[1] - b[1]));
  for (const [, i] of order) {
    if (missing <= 0n) break;
    floors[i] += 1n;
    missing -= 1n;
  }
  return floors.map(Number);
}

/** Famille comptable d'une charge dans le Récapitulatif. */
const groupOf = (expense) => (expense.kind === 'recurring' ? 'fixed' : expense.kind === 'one_off' ? 'oneOff' : 'variable');

module.exports = { allocateMicro, apportion, groupOf, monthlyShare, MICRO };
