'use strict';
// Récapitulatif financier d'une période (cahier des charges §5, §6, §9). Lecture seule.
//
// Règles (affichées sur la page, identiques partout) :
//  - Commandes retenues : statut « Terminé », date de fin (completedAt) dans la période. Une commande en cours,
//    échouée, rejetée, annulée ou remboursée (toujours intégralement) est exclue.
//  - Bénéfice brut : prix payé − coût fournisseur majoré, d'après l'instantané figé sur la commande.
//    Les frais de transfert vers le compte fournisseur sont couverts par la majoration : jamais
//    déduits une seconde fois. Commandes sans instantané : comptées à part, exclues du bénéfice.
//  - Charges : voir services/finance/charges.js.
//  - Objectif de couverture : charges fixes + ponctuelles de la période ; frais variables : bénéfice net seulement.

const Order = require('../../models/Order');
const Provider = require('../../models/Provider');
const Expense = require('../../models/Expense');
const Withdrawal = require('../../models/Withdrawal');
const { allocateMicro, apportion, groupOf, MICRO } = require('./charges');
const { buckets, isoDay, startOfDay } = require('./period');
const { LOCAL_STATUS } = require('../providers/core/states');

const MAX_ORDERS_LISTED = 300;
const NOT_COMPUTABLE = 'Objectif non calculable — aucune contribution positive enregistrée';

const RULES = Object.freeze([
  'Commandes retenues : statut « Terminé », rattachées à leur date de fin. En cours, échouées, rejetées, annulées et remboursées sont exclues.',
  'Bénéfice brut = prix payé − coût fournisseur majoré (majoration des paramètres financiers, figée sur chaque commande). Le coût réellement facturé est affiché à côté quand il est connu.',
  'Les frais de transfert vers le compte fournisseur sont couverts par la majoration : ils ne sont pas déduits une seconde fois.',
  'Charges récurrentes : équivalent mensuel (trimestrielle ÷ 3, annuelle ÷ 12) réparti au prorata des jours. Ponctuelles : à leur date, ou réparties en parts égales sur N mois civils si l\'amortissement est activé, jamais les deux.',
  'Frais variables (retraits LengoPay, autres frais saisis) : à leur date, déduits du bénéfice net, hors objectif de couverture.',
  'Objectif = arrondi supérieur (charges fixes et ponctuelles ÷ contribution moyenne réelle par commande).',
]);

const sum = (list, pick) => list.reduce((total, x) => total + (pick(x) || 0), 0);
const roundGnf = (micro) => Number((micro + MICRO / 2n) / MICRO);

/** Objectif de commandes (§6), sans division par zéro, en entiers. */
function coverageOf({ gross, completed, charges }) {
  if (charges <= 0) return { charges, computable: true, estimatedOrders: 0, remainingOrders: 0, ratioBps: null, averageContribution: completed ? Math.round(gross / completed) : null, message: 'Aucune charge à couvrir sur la période.' };
  if (completed <= 0 || gross <= 0) return { charges, computable: false, estimatedOrders: null, remainingOrders: null, ratioBps: gross > 0 ? Math.floor((gross * 10_000) / charges) : 0, averageContribution: completed ? Math.round(gross / completed) : null, message: NOT_COMPUTABLE };
  // ⌈charges ÷ (brut ÷ n)⌉ = ⌈charges × n ÷ brut⌉
  const estimated = Number((BigInt(charges) * BigInt(completed) + BigInt(gross) - 1n) / BigInt(gross));
  return {
    charges, computable: true, estimatedOrders: estimated, remainingOrders: Math.max(0, estimated - completed),
    ratioBps: Math.floor((gross * 10_000) / charges), averageContribution: Math.round(gross / completed), message: null,
  };
}

function groupBy(list, keyOf, labelOf) {
  const map = new Map();
  for (const order of list) {
    const key = keyOf(order);
    const row = map.get(key) || { key, label: labelOf(order), orders: 0, revenueGnf: 0, markedCostGnf: 0, grossGnf: 0 };
    row.orders += 1;
    row.revenueGnf += order.financial.amountGnf;
    row.markedCostGnf += order.financial.markedCostTotalGnf;
    row.grossGnf += order.financial.estimatedProfitGnf;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => b.grossGnf - a.grossGnf);
}

/**
 * @param {{from:Date, to:Date, granularity:string}} period
 * @param {{now?:Date}} [options]
 */
async function buildRecap(period, { now = new Date() } = {}) {
  const { from, to } = period;
  const [orders, expenses, withdrawals] = await Promise.all([
    Order.find({ status: LOCAL_STATUS.DONE, completedAt: { $gte: from, $lt: to } })
      .select('serviceDetails amount quantity financial financialActual providerId catalogItemId completedAt transactionId')
      .sort({ completedAt: -1 }).lean(),
    Expense.find({ startDate: { $lt: to } }).sort({ startDate: 1 }).lean(),
    Withdrawal.find({ voidedAt: null, date: { $gte: from, $lt: to } }).sort({ date: 1 }).lean(),
  ]);

  const reliable = orders.filter((o) => o.financial);
  const incomplete = orders.filter((o) => !o.financial);
  const withActual = reliable.filter((o) => o.financialActual && Number.isFinite(o.financialActual.costGnf));

  const revenue = sum(orders, (o) => o.amount);
  const gross = sum(reliable, (o) => o.financial.estimatedProfitGnf);

  // Charges : une ligne par charge, arrondies ensemble pour que le tableau tombe juste sur les cartes.
  const relevant = expenses.filter((e) => allocateMicro(e, from, to) > 0n || (e.kind === 'recurring' && (!e.endDate || e.endDate > from)));
  const micros = relevant.map((e) => allocateMicro(e, from, to));
  const groups = { fixed: [], oneOff: [], variable: [] };
  relevant.forEach((e, i) => groups[groupOf(e)].push(i));
  const rounded = {};
  for (const [group, indexes] of Object.entries(groups)) {
    apportion(indexes.map((i) => micros[i])).forEach((value, j) => { rounded[indexes[j]] = value; });
  }
  const expenseRows = relevant.map((e, i) => ({
    id: e._id, label: e.label, category: e.category, kind: e.kind, group: groupOf(e), frequency: e.frequency,
    amount: e.amount, currency: e.currency, amountGnf: e.amountGnf, allocatedGnf: rounded[i],
    startDate: e.startDate, endDate: e.endDate, status: e.status, amortizationMonths: e.amortizationMonths,
    active: e.status !== 'cancelled' && (!e.endDate || e.endDate > now), note: e.note,
  }));
  const totalOf = (group) => sum(expenseRows.filter((r) => r.group === group), (r) => r.allocatedGnf);
  const fixed = totalOf('fixed');
  const oneOff = totalOf('oneOff');
  const variableExpenses = totalOf('variable');
  const withdrawalFees = sum(withdrawals, (w) => w.feeGnf);
  const variable = variableExpenses + withdrawalFees;
  const paidOneOff = sum(expenseRows.filter((r) => r.group === 'oneOff' && r.status === 'paid'), (r) => r.allocatedGnf);
  const net = gross - variable - fixed - oneOff;

  // Graphique : mêmes règles, intervalle par intervalle ; arrondi réparti pour que la somme = les cartes.
  const slots = buckets(period);
  const slotOf = (date) => {
    const t = new Date(date).getTime();
    return slots.findIndex((s) => t >= s.from.getTime() && t < s.to.getTime());
  };
  const chargeMicros = slots.map((s) => relevant.filter((e) => groupOf(e) !== 'variable').reduce((acc, e) => acc + allocateMicro(e, s.from, s.to), 0n));
  const variableMicros = slots.map((s) => relevant.filter((e) => groupOf(e) === 'variable').reduce((acc, e) => acc + allocateMicro(e, s.from, s.to), 0n));
  const chargeSlots = apportion(chargeMicros);
  const variableSlots = apportion(variableMicros);
  const series = slots.map((s, i) => ({ key: s.key, from: s.from, to: s.to, orders: 0, revenueGnf: 0, grossGnf: 0, chargesGnf: chargeSlots[i], variableGnf: variableSlots[i] }));
  for (const order of reliable) {
    const i = slotOf(order.completedAt);
    if (i < 0) continue;
    series[i].orders += 1;
    series[i].revenueGnf += order.financial.amountGnf;
    series[i].grossGnf += order.financial.estimatedProfitGnf;
  }
  for (const w of withdrawals) {
    const i = slotOf(w.date);
    if (i >= 0) series[i].variableGnf += w.feeGnf;
  }
  let cumulativeGross = 0;
  let cumulativeNet = 0;
  for (const point of series) {
    point.netGnf = point.grossGnf - point.chargesGnf - point.variableGnf;
    cumulativeGross += point.grossGnf;
    cumulativeNet += point.netGnf;
    Object.assign(point, { cumulativeGrossGnf: cumulativeGross, cumulativeNetGnf: cumulativeNet });
  }

  // Répartition par fournisseur et par service
  const providerIds = [...new Set(orders.map((o) => String(o.providerId || '')).filter(Boolean))];
  const names = new Map((await Provider.find({ _id: { $in: providerIds } }).select('name').lean()).map((p) => [String(p._id), p.name]));
  const byProvider = groupBy(reliable, (o) => String(o.providerId || 'manual'), (o) => (o.providerId ? names.get(String(o.providerId)) || 'Fournisseur supprimé' : 'Traitement manuel'));
  const byService = groupBy(reliable, (o) => String(o.catalogItemId || o.serviceDetails?.name || '—'), (o) => o.serviceDetails?.name || '—');

  // Suivi des activations (LengoPay) : payé, provisionné à ce jour, reste à provisionner.
  const today = startOfDay(now);
  const activations = expenses.filter((e) => e.category === 'activation' && e.kind === 'one_off' && e.status !== 'cancelled').map((e) => {
    const amortized = e.amortizationMonths > 1;
    const provisioned = amortized ? roundGnf(allocateMicro(e, new Date(0), new Date(today.getTime() + 86_400_000))) : (new Date(e.startDate) <= now ? e.amountGnf : 0);
    return {
      id: e._id, label: e.label, amountGnf: e.amountGnf, status: e.status, date: e.startDate, amortizationMonths: e.amortizationMonths,
      monthlyProvisionGnf: amortized ? Math.round(e.amountGnf / e.amortizationMonths) : null,
      provisionedGnf: Math.min(provisioned, e.amountGnf), remainingGnf: Math.max(0, e.amountGnf - provisioned),
      inPeriodGnf: expenseRows.find((r) => String(r.id) === String(e._id))?.allocatedGnf || 0,
    };
  });

  return {
    period: { from: isoDay(from), to: isoDay(new Date(to.getTime() - 86_400_000)), granularity: period.granularity, preset: period.preset },
    rules: RULES,
    cards: {
      revenueGnf: revenue,
      completedOrders: orders.length,
      reliableOrders: reliable.length,
      reliableRevenueGnf: sum(reliable, (o) => o.financial.amountGnf),
      markedCostGnf: sum(reliable, (o) => o.financial.markedCostTotalGnf),
      grossGnf: gross,
      grossBasis: 'marked_cost',
      actual: {
        orders: withActual.length,
        costGnf: sum(withActual, (o) => o.financialActual.costGnf),
        grossGnf: sum(withActual, (o) => o.financial.amountGnf - o.financialActual.costGnf),
        alerts: withActual.filter((o) => o.financialActual.alert === 'loss' || o.financialActual.alert === 'over_marked_cost').length,
      },
      variableGnf: variable,
      variableDetail: { withdrawalFeesGnf: withdrawalFees, otherGnf: variableExpenses },
      fixedGnf: fixed,
      oneOffGnf: oneOff,
      oneOffPaidGnf: paidOneOff,
      oneOffPlannedGnf: oneOff - paidOneOff,
      chargesGnf: fixed + oneOff,
      netGnf: net,
      cumulativeGrossGnf: gross,
      cumulativeNetGnf: net,
      coverage: coverageOf({ gross, completed: reliable.length, charges: fixed + oneOff }),
    },
    incomplete: { orders: incomplete.length, revenueGnf: sum(incomplete, (o) => o.amount) },
    series,
    expenses: expenseRows,
    withdrawals: withdrawals.map((w) => ({ id: w._id, date: w.date, amountGnf: w.amountGnf, feeRateBps: w.feeRateBps, feeGnf: w.feeGnf, note: w.note })),
    activations,
    byProvider,
    byService,
    orders: {
      total: orders.length,
      list: orders.slice(0, MAX_ORDERS_LISTED).map((o) => ({
        id: o._id, transactionId: o.transactionId, completedAt: o.completedAt, name: o.serviceDetails?.name || '—', quantity: o.quantity,
        provider: o.providerId ? names.get(String(o.providerId)) || null : null, amountGnf: o.amount,
        markedCostGnf: o.financial ? o.financial.markedCostTotalGnf : null,
        actualCostGnf: o.financialActual && Number.isFinite(o.financialActual.costGnf) ? o.financialActual.costGnf : null,
        grossGnf: o.financial ? o.financial.estimatedProfitGnf : null, alert: o.financialActual?.alert || null, complete: Boolean(o.financial),
      })),
    },
  };
}

module.exports = { buildRecap, coverageOf, RULES, NOT_COMPUTABLE };
