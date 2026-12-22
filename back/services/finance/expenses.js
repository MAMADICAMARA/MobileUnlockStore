'use strict';
// Saisie des charges et des retraits LengoPay (admin). Tout est revalidé ici ; rien n'est supprimé.
//  - Charge récurrente dont le montant change : l'ancienne version se termine à la date d'effet et une
//    nouvelle commence (les périodes passées gardent l'ancien montant).
//  - Autre correction : faite sur place, avec valeur avant / après, motif, auteur et date.

const Expense = require('../../models/Expense');
const Withdrawal = require('../../models/Withdrawal');
const ExpenseTemplate = require('../../models/ExpenseTemplate');
const { toMicro, normalizeCurrency } = require('./pricing');
const { currentRates, rateOf } = require('./rates');
const { requireSettings } = require('./settings');
const { parseDay, startOfDay } = require('./period');
const { unchangedSince } = require('../../utils/cas');

const MICRO = 1_000_000n;
const MAX_AMOUNT_MICRO = 10n ** 12n * MICRO; // 1 000 milliards : garde-fou contre une faute de frappe
const FINANCIAL_FIELDS = ['kind', 'amount', 'currency', 'frequency', 'startDate', 'endDate', 'status', 'amortizationMonths'];
// Limites des frais de retrait et de l'amortissement : paramètres financiers en base (ADR-002).

class ExpenseRefused extends Error {
  constructor(message, httpStatus = 400, code = 'INVALID_INPUT') {
    super(message);
    this.name = 'ExpenseRefused';
    this.httpStatus = httpStatus;
    this.code = code;
  }
}

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const ceilDiv = (a, b) => (a + b - 1n) / b;
const percentText = (bps) => (bps / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 });

/** Limites en vigueur ; refuse la saisie si les paramètres financiers ne sont pas configurés. */
async function limits() {
  try {
    return (await requireSettings()).values;
  } catch (err) {
    if (err.name === 'SettingsRefused') throw new ExpenseRefused(err.message, err.httpStatus, err.code);
    throw err;
  }
}

function day(value, label) {
  const date = value instanceof Date ? startOfDay(value) : parseDay(value);
  if (!date) throw new ExpenseRefused(`${label} invalide : format AAAA-MM-JJ attendu.`);
  return date;
}

/** Montant saisi → { amount, currency, rateGnf, amountGnf } ; conversion au taux du jour, arrondie au GNF supérieur. */
async function readAmount(amount, currency) {
  const code = normalizeCurrency(currency);
  if (!code) throw new ExpenseRefused('Devise requise : GNF, USD ou USDT.');
  const micro = toMicro(typeof amount === 'number' ? amount : String(amount ?? ''));
  if (micro === null || micro <= 0n || micro > MAX_AMOUNT_MICRO) throw new ExpenseRefused('Montant invalide : nombre positif attendu.');
  if (code === 'GNF') return { amount: Number(amount), currency: 'GNF', rateGnf: null, amountGnf: Number(ceilDiv(micro, MICRO)) };
  const rate = rateOf(await currentRates(), code);
  if (!rate) throw new ExpenseRefused(`Aucun taux ${code} → GNF saisi : enregistrez-le dans les paramètres financiers avant cette charge.`, 409, 'NO_RATE');
  return { amount: Number(amount), currency: code, rateGnf: rate.rateGnf, amountGnf: Number(ceilDiv(micro * BigInt(rate.rateGnf), MICRO)) };
}

/** Champs d'une charge, validés et cohérents entre eux. */
async function readExpense(body, base = {}) {
  const input = { ...base, ...body };
  const kind = input.kind;
  if (!Expense.KINDS.includes(kind)) throw new ExpenseRefused('Type de charge invalide : récurrente, ponctuelle ou variable.');
  const label = text(input.label, 120);
  if (!label) throw new ExpenseRefused('Libellé requis.');
  const { category } = input;
  if (!Expense.CATEGORIES.includes(category)) throw new ExpenseRefused('Catégorie requise.');

  const money = await readAmount(input.amount, input.currency);
  const startDate = day(input.startDate, kind === 'recurring' ? 'Date de début' : 'Date de la charge');
  const out = {
    label, category, kind, ...money, startDate, note: text(input.note, 500),
    frequency: null, endDate: null, status: 'planned', amortizationMonths: null,
  };

  if (kind === 'recurring') {
    if (!['monthly', 'quarterly', 'yearly'].includes(input.frequency)) throw new ExpenseRefused('Fréquence requise : mensuelle, trimestrielle ou annuelle.');
    out.frequency = input.frequency;
    if (input.endDate !== undefined && input.endDate !== null && input.endDate !== '') {
      out.endDate = day(input.endDate, 'Date de fin');
      if (out.endDate <= startDate) throw new ExpenseRefused('La date de fin doit suivre la date de début.');
    }
    out.status = 'planned';
  } else {
    if (!['planned', 'paid'].includes(input.status || 'planned')) throw new ExpenseRefused('Statut invalide : prévue ou payée.');
    out.status = input.status || 'planned';
    if (kind === 'one_off' && input.amortizationMonths !== undefined && input.amortizationMonths !== null && input.amortizationMonths !== '') {
      const { amortizationMinMonths, amortizationMaxMonths } = await limits();
      const months = typeof input.amortizationMonths === 'string' && /^\d+$/.test(input.amortizationMonths.trim()) ? Number(input.amortizationMonths) : input.amortizationMonths;
      if (!Number.isSafeInteger(months) || months < amortizationMinMonths || months > amortizationMaxMonths) {
        throw new ExpenseRefused(`Amortissement : nombre entier de mois entre ${amortizationMinMonths} et ${amortizationMaxMonths}.`);
      }
      out.amortizationMonths = months;
    }
  }
  return out;
}

const financialView = (doc) => Object.fromEntries(FINANCIAL_FIELDS.map((f) => [f, doc[f] ?? null]).concat([['amountGnf', doc.amountGnf], ['label', doc.label]]));
const sameValue = (a, b) => (a instanceof Date || b instanceof Date ? String(a && new Date(a).getTime()) === String(b && new Date(b).getTime()) : (a ?? null) === (b ?? null));

async function createExpense(body, adminId) {
  const data = await readExpense(body);
  return (await Expense.create({ ...data, createdBy: adminId, history: [{ by: adminId, action: 'create', after: financialView(data) }] })).toObject();
}

/**
 * @param {{changes:Object, reason?:string, effectiveFrom?:string}} input
 * @returns {Promise<{expense:Object, replaced?:Object}>}
 */
async function updateExpense(id, { changes = {}, reason, effectiveFrom } = {}, adminId) {
  const current = await Expense.findById(id).lean();
  if (!current) throw new ExpenseRefused('Charge introuvable.', 404, 'NOT_FOUND');
  if (current.status === 'cancelled' || (current.endDate && current.endDate <= new Date())) throw new ExpenseRefused('Cette charge est terminée ou annulée : créez-en une nouvelle.', 409, 'EXPENSE_CLOSED');
  const motive = text(reason, 300);

  const base = { ...current, startDate: current.startDate, endDate: current.endDate };
  const next = await readExpense(changes, base);
  if (sameValue(next.amount, current.amount) && next.currency === current.currency) {
    Object.assign(next, { rateGnf: current.rateGnf, amountGnf: current.amountGnf }); // montant inchangé : taux d'origine gardé
  }
  const touched = FINANCIAL_FIELDS.concat(['amountGnf']).filter((f) => !sameValue(next[f], current[f]));

  // Montant d'une charge récurrente : nouvelle version à partir de la date d'effet.
  if (current.kind === 'recurring' && touched.some((f) => ['amount', 'currency', 'frequency', 'amountGnf'].includes(f))) {
    const from = effectiveFrom ? day(effectiveFrom, 'Date d\'effet') : startOfDay(new Date());
    if (from <= new Date(current.startDate)) throw new ExpenseRefused('La date d\'effet doit suivre la date de début de la charge.');
    const closed = await Expense.findOneAndUpdate(
      unchangedSince(current),
      { $set: { endDate: from }, $push: { history: { by: adminId, action: 'replace', reason: motive, before: { endDate: current.endDate }, after: { endDate: from } } } },
      { returnDocument: 'after' },
    ).lean();
    if (!closed) throw new ExpenseRefused('La charge a changé entre-temps. Actualisez puis réessayez.', 409, 'CONFLICT');
    const created = await Expense.create({
      ...next, startDate: from, endDate: current.endDate && current.endDate > from ? current.endDate : null, previousId: id, createdBy: adminId,
      history: [{ by: adminId, action: 'create', reason: motive, before: financialView(current), after: financialView(next) }],
    });
    return { expense: created.toObject(), replaced: closed };
  }

  if (touched.length && !motive) throw new ExpenseRefused('Indiquez le motif de la correction.', 400, 'REASON_REQUIRED');
  const updated = await Expense.findOneAndUpdate(
    unchangedSince(current),
    { $set: next, $push: { history: { by: adminId, action: 'update', reason: motive, before: financialView(current), after: financialView(next) } } },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) throw new ExpenseRefused('La charge a changé entre-temps. Actualisez puis réessayez.', 409, 'CONFLICT');
  return { expense: updated };
}

/** Récurrente : ne compte plus à partir de endDate (aujourd'hui par défaut). Ponctuelle / variable : annulée. */
async function deactivateExpense(id, { endDate, reason } = {}, adminId) {
  const current = await Expense.findById(id).lean();
  if (!current) throw new ExpenseRefused('Charge introuvable.', 404, 'NOT_FOUND');
  const motive = text(reason, 300);
  if (current.kind === 'recurring') {
    const end = endDate ? day(endDate, 'Date de fin') : startOfDay(new Date());
    if (end <= new Date(current.startDate)) throw new ExpenseRefused('La date de fin doit suivre la date de début.');
    if (current.endDate && current.endDate <= end) throw new ExpenseRefused('Cette charge est déjà terminée à cette date.', 409, 'EXPENSE_CLOSED');
    return Expense.findOneAndUpdate({ _id: id }, {
      $set: { endDate: end },
      $push: { history: { by: adminId, action: 'deactivate', reason: motive, before: { endDate: current.endDate }, after: { endDate: end } } },
    }, { returnDocument: 'after' }).lean();
  }
  if (current.status === 'cancelled') throw new ExpenseRefused('Cette charge est déjà annulée.', 409, 'EXPENSE_CLOSED');
  if (!motive) throw new ExpenseRefused('Indiquez le motif de l\'annulation.', 400, 'REASON_REQUIRED');
  return Expense.findOneAndUpdate({ _id: id, status: { $ne: 'cancelled' } }, {
    $set: { status: 'cancelled' },
    $push: { history: { by: adminId, action: 'cancel', reason: motive, before: { status: current.status }, after: { status: 'cancelled' } } },
  }, { returnDocument: 'after' }).lean();
}

/**
 * Retrait LengoPay : le frais réellement facturé ; à défaut, taux × montant arrondi au GNF supérieur.
 * Strict : le taux, saisi ou déduit du frais, doit rester dans la fourchette des paramètres financiers.
 */
async function createWithdrawal(body = {}, adminId) {
  const { withdrawalFeeMinBps, withdrawalFeeMaxBps } = await limits();
  const range = `entre ${percentText(withdrawalFeeMinBps)} et ${percentText(withdrawalFeeMaxBps)} %`;
  const date = day(body.date, 'Date du retrait');
  const amount = typeof body.amountGnf === 'string' && /^\d+$/.test(body.amountGnf.trim()) ? Number(body.amountGnf) : body.amountGnf;
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new ExpenseRefused('Montant retiré invalide : nombre entier de GNF attendu.');

  let feeRateBps = null;
  if (body.feeRatePercent !== undefined && body.feeRatePercent !== null && body.feeRatePercent !== '') {
    const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(body.feeRatePercent).trim());
    feeRateBps = match ? Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0')) : NaN;
    if (!Number.isInteger(feeRateBps) || feeRateBps < withdrawalFeeMinBps || feeRateBps > withdrawalFeeMaxBps) {
      throw new ExpenseRefused(`Taux de frais invalide : ${range}, 2 décimales au plus.`);
    }
  }
  let feeGnf;
  if (body.feeGnf !== undefined && body.feeGnf !== null && body.feeGnf !== '') {
    feeGnf = typeof body.feeGnf === 'string' && /^\d+$/.test(body.feeGnf.trim()) ? Number(body.feeGnf) : body.feeGnf;
    if (!Number.isSafeInteger(feeGnf) || feeGnf < 0 || feeGnf > amount) throw new ExpenseRefused('Frais facturé invalide : nombre entier de GNF, inférieur au montant retiré.');
    // Le frais saisi doit correspondre à un taux de la fourchette (à l'arrondi au GNF près) : une faute de frappe est refusée.
    const low = (BigInt(amount) * BigInt(withdrawalFeeMinBps)) / 10_000n;
    const high = ceilDiv(BigInt(amount) * BigInt(withdrawalFeeMaxBps), 10_000n);
    if (BigInt(feeGnf) < low || BigInt(feeGnf) > high) {
      throw new ExpenseRefused(`Frais facturé incohérent : il doit correspondre à un taux ${range} du montant retiré (entre ${low} et ${high} GNF).`);
    }
    if (feeRateBps !== null) {
      // Frais ET taux saisis : ils doivent concorder, à l'arrondi au GNF près (sinon l'un des deux est faux).
      const atRateLow = (BigInt(amount) * BigInt(feeRateBps)) / 10_000n;
      const atRateHigh = ceilDiv(BigInt(amount) * BigInt(feeRateBps), 10_000n);
      if (BigInt(feeGnf) < atRateLow || BigInt(feeGnf) > atRateHigh) {
        throw new ExpenseRefused(`Frais facturé et taux incohérents : ${percentText(feeRateBps)} % de ${amount} GNF donne ${atRateHigh} GNF, pas ${feeGnf}. Corrigez l'un des deux ou n'en saisissez qu'un.`);
      }
    }
  } else if (feeRateBps !== null) {
    feeGnf = Number(ceilDiv(BigInt(amount) * BigInt(feeRateBps), 10_000n));
  } else {
    throw new ExpenseRefused('Indiquez le frais facturé ou son taux.');
  }
  return (await Withdrawal.create({ date, amountGnf: amount, feeRateBps, feeGnf, note: text(body.note, 500), createdBy: adminId })).toObject();
}

async function voidWithdrawal(id, { reason } = {}, adminId) {
  const motive = text(reason, 300);
  if (!motive) throw new ExpenseRefused('Indiquez le motif de l\'annulation.', 400, 'REASON_REQUIRED');
  const voided = await Withdrawal.findOneAndUpdate(
    { _id: id, voidedAt: null },
    { $set: { voidedAt: new Date(), voidedBy: adminId, voidReason: motive } },
    { returnDocument: 'after' },
  ).lean();
  if (!voided) throw new ExpenseRefused('Retrait introuvable ou déjà annulé.', 404, 'NOT_FOUND');
  return voided;
}

// ─── Modèles de charges (préremplissage du formulaire, saisis par l'admin) ──────────────────────────────

const TEMPLATE_FIELDS = ['label', 'category', 'kind', 'amount', 'currency', 'frequency', 'status', 'amortizationMonths', 'note'];
const templateView = (doc) => Object.fromEntries(TEMPLATE_FIELDS.map((f) => [f, doc[f] ?? null]));

/** Champs d'un modèle, validés strictement (mêmes règles que la charge, sans date ni conversion). */
async function readTemplate(body = {}) {
  const label = text(body.label, 120);
  if (!label) throw new ExpenseRefused('Libellé requis.');
  if (!Expense.CATEGORIES.includes(body.category)) throw new ExpenseRefused('Catégorie requise.');
  if (!Expense.KINDS.includes(body.kind)) throw new ExpenseRefused('Type de charge invalide : récurrente, ponctuelle ou variable.');
  const currency = normalizeCurrency(body.currency);
  if (!currency) throw new ExpenseRefused('Devise requise : GNF, USD ou USDT.');
  const micro = toMicro(typeof body.amount === 'number' ? body.amount : String(body.amount ?? ''));
  if (micro === null || micro <= 0n || micro > MAX_AMOUNT_MICRO) throw new ExpenseRefused('Montant invalide : nombre positif attendu.');
  const out = { label, category: body.category, kind: body.kind, amount: Number(body.amount), currency, frequency: null, status: null, amortizationMonths: null, note: text(body.note, 500) };
  if (body.kind === 'recurring') {
    if (!['monthly', 'quarterly', 'yearly'].includes(body.frequency)) throw new ExpenseRefused('Fréquence requise : mensuelle, trimestrielle ou annuelle.');
    out.frequency = body.frequency;
  } else {
    if (!['planned', 'paid'].includes(body.status)) throw new ExpenseRefused('Statut requis : prévue ou payée.');
    out.status = body.status;
    if (body.kind === 'one_off' && body.amortizationMonths !== undefined && body.amortizationMonths !== null && body.amortizationMonths !== '') {
      const { amortizationMinMonths, amortizationMaxMonths } = await limits();
      const months = typeof body.amortizationMonths === 'string' && /^\d+$/.test(body.amortizationMonths.trim()) ? Number(body.amortizationMonths) : body.amortizationMonths;
      if (!Number.isSafeInteger(months) || months < amortizationMinMonths || months > amortizationMaxMonths) {
        throw new ExpenseRefused(`Amortissement : nombre entier de mois entre ${amortizationMinMonths} et ${amortizationMaxMonths}.`);
      }
      out.amortizationMonths = months;
    }
  }
  return out;
}

const listTemplates = ({ all = false } = {}) => ExpenseTemplate.find(all ? {} : { active: true }).sort({ label: 1 }).lean();

async function createTemplate(body, adminId) {
  const data = await readTemplate(body);
  return (await ExpenseTemplate.create({ ...data, createdBy: adminId, history: [{ by: adminId, action: 'create', after: templateView(data) }] })).toObject();
}

async function updateTemplate(id, body, adminId) {
  const current = await ExpenseTemplate.findById(id).lean();
  if (!current) throw new ExpenseRefused('Modèle introuvable.', 404, 'NOT_FOUND');
  if (!current.active) throw new ExpenseRefused('Ce modèle est désactivé.', 409, 'TEMPLATE_INACTIVE');
  const data = await readTemplate(body);
  const updated = await ExpenseTemplate.findOneAndUpdate(
    { ...unchangedSince(current), active: true },
    { $set: data, $push: { history: { by: adminId, action: 'update', before: templateView(current), after: templateView(data) } } },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) throw new ExpenseRefused('Le modèle a été modifié entre-temps : rechargez la page.', 409, 'TEMPLATE_CHANGED');
  return updated;
}

async function deactivateTemplate(id, adminId) {
  const updated = await ExpenseTemplate.findOneAndUpdate(
    { _id: id, active: true },
    { $set: { active: false }, $push: { history: { by: adminId, action: 'deactivate', before: { active: true }, after: { active: false } } } },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) throw new ExpenseRefused('Modèle introuvable ou déjà désactivé.', 404, 'NOT_FOUND');
  return updated;
}

module.exports = {
  listTemplates, createTemplate, updateTemplate, deactivateTemplate, readTemplate,
  createExpense, updateExpense, deactivateExpense, createWithdrawal, voidWithdrawal, readExpense, ExpenseRefused };
