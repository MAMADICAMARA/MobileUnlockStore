'use strict';
// Calcul du prix de vente : SEULE source de vérité, utilisée par l'admin, la synchronisation,
// le changement de taux et le contrôle à l'achat. Entiers uniquement (BigInt) : aucun flottant.
// Les règles (majoration, arrondi, plafonds du bénéfice) viennent des paramètres financiers en base
// (services/finance/settings.js, ADR-002) et sont passées à chaque appel : aucune valeur métier ici.
//
//   convertiGnf    = ⌈prixSource × taux⌉                         (pas de conversion si GNF)
//   coûtMajoré     = ⌈prixSource × taux × (1 + majoration)⌉      (arrondi au GNF supérieur)
//   bénéfice       = montant fixe | ⌈coûtMajoré × % ⌉
//   prixDeVente    = ⌈(coûtMajoré + bénéfice) / pas⌉ × pas       (arrondi supérieur au pas)
//   bénéficeEstimé = prixDeVente − coûtMajoré

const MAX_SOURCE_MICRO = 10n ** 18n;    // garde-fou technique (dépassement de capacité)
const MICRO = 1_000_000n;               // prix source lu à 6 décimales (USDT)
const BPS = 10_000n;

const BENEFIT_MODES = Object.freeze(['fixed', 'percent']);
const FLOOR_MESSAGE = 'Le prix de vente doit être supérieur ou égal au coût fournisseur majoré.';

class PricingError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'PricingError';
    this.code = code;
  }
}

/** GNF, USD ou USDT ; null pour toute autre devise (aucune conversion devinée). */
function normalizeCurrency(currency) {
  const code = String(currency ?? '').trim().toUpperCase();
  if (code === 'GNF' || code === 'FG') return 'GNF';
  if (code === 'USD' || code === 'USDT') return code;
  return null;
}

/** "15.50" ou 15.5 → 15 500 000n micro-unités. Au-delà de 6 décimales : arrondi vers le haut. null si invalide. */
function toMicro(value) {
  let text;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0 || value >= 1e15) return null;
    text = String(value);
    if (/e/i.test(text)) text = value.toFixed(12); // très petites valeurs écrites 1e-7
  } else if (typeof value === 'string') {
    text = value.trim();
  } else {
    return null;
  }
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return null;
  const [, whole, frac = ''] = match;
  const micro = BigInt(whole) * MICRO + BigInt(frac.slice(0, 6).padEnd(6, '0')) + (/[1-9]/.test(frac.slice(6)) ? 1n : 0n);
  return micro > MAX_SOURCE_MICRO ? null : micro;
}

const ceilDiv = (a, b) => (a + b - 1n) / b;

/** Règles de calcul lues dans une version des paramètres ; refuse tout appel sans règles valides. */
function rulesOf(rules) {
  const ok = rules && ['markupBps', 'priceStepGnf', 'maxBenefitGnf', 'maxBenefitPercentBps']
    .every((key) => Number.isSafeInteger(rules[key]) && rules[key] >= 0) && rules.priceStepGnf >= 1;
  if (!ok) throw new PricingError('NO_SETTINGS', 'Paramètres financiers absents ou invalides : calcul du prix impossible.');
  return rules;
}

const percentText = (bps) => `${(bps / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })}`;
const gnfText = (n) => new Intl.NumberFormat('fr-FR').format(n).replace(/\u202f|\u00a0/g, ' ');

function toSafeNumber(big) {
  if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new PricingError('OUT_OF_RANGE', 'Montant hors limites.');
  return Number(big);
}

/**
 * Bénéfice saisi par l'admin → forme enregistrée.
 * fixed : montant entier en GNF ; percent : pourcentage (2 décimales max) enregistré en points de base.
 * Plafonds lus dans les paramètres financiers.
 * @returns {{benefitMode:'fixed'|'percent', benefitValue:number}}
 */
function readBenefit(mode, value, rules) {
  const { maxBenefitGnf, maxBenefitPercentBps } = rulesOf(rules);
  const invalid = () => new PricingError('INVALID_BENEFIT',
    `Bénéfice invalide : montant entier entre 0 et ${gnfText(maxBenefitGnf)} GNF, ou pourcentage entre 0 et ${percentText(maxBenefitPercentBps)} % (2 décimales au plus).`);
  if (!BENEFIT_MODES.includes(mode)) throw invalid();
  const text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : typeof value === 'string' ? value.trim() : '';
  if (mode === 'fixed') {
    if (!/^\d+$/.test(text)) throw invalid();
    const amount = Number(text);
    if (!Number.isSafeInteger(amount) || amount > maxBenefitGnf) throw invalid();
    return { benefitMode: 'fixed', benefitValue: amount };
  }
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) throw invalid();
  const bps = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  if (!Number.isSafeInteger(bps) || bps > maxBenefitPercentBps) throw invalid();
  return { benefitMode: 'percent', benefitValue: bps };
}

/**
 * Coût fournisseur ramené en GNF puis majoré (majoration des paramètres financiers).
 * @param {{sourcePrice:*, sourceCurrency:*, rateGnf?:number|null}} input
 * @param {{markupBps:number}} rules
 */
function computeCost({ sourcePrice, sourceCurrency, rateGnf = null }, rules) {
  const { markupBps } = rulesOf(rules);
  const currency = normalizeCurrency(sourceCurrency);
  if (!currency) {
    throw new PricingError('UNKNOWN_CURRENCY',
      `Devise du fournisseur inconnue ou non prise en charge (${sourceCurrency ?? 'non renseignée'}). Devises acceptées : GNF, USD, USDT.`);
  }
  const micro = toMicro(sourcePrice);
  if (micro === null || micro <= 0n) {
    throw new PricingError('INVALID_SOURCE_PRICE', 'Prix fournisseur absent, nul, négatif ou non numérique : enregistrement refusé.');
  }
  let rate = 1n;
  if (currency !== 'GNF') {
    if (!Number.isSafeInteger(rateGnf) || rateGnf <= 0) throw new PricingError('NO_RATE', `Aucun taux de conversion ${currency} → GNF valide.`);
    rate = BigInt(rateGnf);
  }
  const exact = micro * rate; // micro-GNF
  const convertedGnf = ceilDiv(exact, MICRO);
  const markedCostGnf = ceilDiv(exact * (BPS + BigInt(markupBps)), MICRO * BPS);
  return {
    sourcePrice: Number(sourcePrice),
    sourceCurrency: currency,
    rateGnf: currency === 'GNF' ? null : rateGnf,
    convertedGnf: toSafeNumber(convertedGnf),
    markupBps,
    markupGnf: toSafeNumber(markedCostGnf - convertedGnf),
    markedCostGnf: toSafeNumber(markedCostGnf),
  };
}

/**
 * Prix de vente complet à partir du coût et du bénéfice enregistré.
 * @param {{sourcePrice:*, sourceCurrency:*, rateGnf?:number|null, benefitMode:string, benefitValue:number}} input
 * @param {Object} rules valeurs d'une version des paramètres financiers
 */
function computePricing({ benefitMode, benefitValue, ...costInput }, rules) {
  const cost = computeCost(costInput, rules);
  const benefit = readBenefit(benefitMode, benefitMode === 'percent' ? (benefitValue / 100).toFixed(2) : benefitValue, rules);
  const marked = BigInt(cost.markedCostGnf);
  const benefitGnf = benefit.benefitMode === 'fixed'
    ? BigInt(benefit.benefitValue)
    : ceilDiv(marked * BigInt(benefit.benefitValue), BPS);
  const step = BigInt(rules.priceStepGnf);
  const sellingPriceGnf = ceilDiv(marked + benefitGnf, step) * step;
  return {
    ...cost,
    ...benefit,
    benefitGnf: toSafeNumber(benefitGnf),
    sellingPriceGnf: toSafeNumber(sellingPriceGnf),
    estimatedProfitGnf: toSafeNumber(sellingPriceGnf - marked),
    priceStepGnf: rules.priceStepGnf,
  };
}

/** Règle absolue : vrai si le prix de vente couvre le coût majoré. */
const coversCost = (sellingPrice, markedCostGnf) => Number.isFinite(sellingPrice) && sellingPrice >= markedCostGnf;

module.exports = {
  computeCost, computePricing, readBenefit, coversCost, normalizeCurrency, toMicro,
  PricingError, FLOOR_MESSAGE, BENEFIT_MODES,
};
