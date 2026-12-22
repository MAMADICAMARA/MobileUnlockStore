'use strict';
// Formules du cahier des charges (§3.2, §4, §10) : calcul pur, sans base de données.

const { computeCost, computePricing, readBenefit, toMicro, coversCost } = require('../../services/finance/pricing');
const { planReprice } = require('../../services/finance/repricing');

const { TEST_SETTINGS } = require('../helpers/finance');

const RATES = { USD: { id: 'usd', rateGnf: 10_000 }, USDT: { id: 'usdt', rateGnf: 10_000 } };
const RULES = TEST_SETTINGS;                    // données de test : les règles viennent de la base en production
const SETTINGS = { version: 1, values: RULES };
const codeOf = (fn) => { try { fn(); } catch (err) { return err.code; } return null; };

describe('coût majoré (§3.2)', () => {
  test('T01 : 15,50 USDT au taux 10 000 → 155 000 ; majoration 7 750 ; coût majoré 162 750', () => {
    expect(computeCost({ sourcePrice: 15.5, sourceCurrency: 'USDT', rateGnf: 10_000 }, RULES)).toMatchObject({
      sourceCurrency: 'USDT', rateGnf: 10_000, convertedGnf: 155_000, markupBps: 500, markupGnf: 7_750, markedCostGnf: 162_750,
    });
  });

  test('prix déjà en GNF : aucune conversion, aucun taux enregistré', () => {
    expect(computeCost({ sourcePrice: 50_000, sourceCurrency: 'GNF', rateGnf: 10_000 }, RULES)).toMatchObject({ rateGnf: null, convertedGnf: 50_000, markedCostGnf: 52_500 });
    expect(computeCost({ sourcePrice: 50_000, sourceCurrency: 'fg' }, RULES).markedCostGnf).toBe(52_500);
  });

  test('arrondi au GNF supérieur, jamais vers le bas', () => {
    expect(computeCost({ sourcePrice: 100_001, sourceCurrency: 'GNF' }, RULES).markedCostGnf).toBe(105_002); // 105 001,05
    expect(computeCost({ sourcePrice: 0.000001, sourceCurrency: 'USD', rateGnf: 10_000 }, RULES)).toMatchObject({ convertedGnf: 1, markedCostGnf: 1 });
    expect(computeCost({ sourcePrice: 1.234567, sourceCurrency: 'USDT', rateGnf: 10_007 }, RULES).markedCostGnf).toBe(12_973); // 12 972,25…
  });

  test('pas d’erreur de flottant : 0,1 et 0,3 USD tombent juste', () => {
    expect(computeCost({ sourcePrice: 0.1, sourceCurrency: 'USD', rateGnf: 10_000 }, RULES).markedCostGnf).toBe(1_050);
    expect(computeCost({ sourcePrice: 0.3, sourceCurrency: 'USD', rateGnf: 10_000 }, RULES).markedCostGnf).toBe(3_150);
    expect(toMicro(0.1)).toBe(100_000n);
    expect(toMicro('15.50')).toBe(15_500_000n);
    expect(toMicro('1.0000001')).toBe(1_000_001n); // 7e décimale : arrondi vers le haut
  });

  test('T04 : prix fournisseur nul, négatif ou invalide → refus explicite', () => {
    for (const bad of [0, -1, '-3', 'abc', '', null, undefined, NaN, Infinity, {}, '1e3']) {
      expect(codeOf(() => computeCost({ sourcePrice: bad, sourceCurrency: 'USD', rateGnf: 10_000 }, RULES))).toBe('INVALID_SOURCE_PRICE');
    }
  });

  test('devise inconnue ou absente, taux manquant → refus (aucune conversion devinée)', () => {
    expect(codeOf(() => computeCost({ sourcePrice: 5, sourceCurrency: 'EUR', rateGnf: 10_000 }, RULES))).toBe('UNKNOWN_CURRENCY');
    expect(codeOf(() => computeCost({ sourcePrice: 5, sourceCurrency: null }, RULES))).toBe('UNKNOWN_CURRENCY');
    expect(codeOf(() => computeCost({ sourcePrice: 5, sourceCurrency: 'USD', rateGnf: null }, RULES))).toBe('NO_RATE');
    expect(codeOf(() => computeCost({ sourcePrice: 5, sourceCurrency: 'USD', rateGnf: 9999.5 }, RULES))).toBe('NO_RATE');
  });
});

describe('prix de vente = coût majoré + bénéfice, arrondi à la centaine supérieure', () => {
  const t01 = { sourcePrice: 15.5, sourceCurrency: 'USDT', rateGnf: 10_000 };

  test('T02 : bénéfice fixe de 17 250 → prix de vente 180 000, bénéfice estimé 17 250', () => {
    expect(computePricing({ ...t01, benefitMode: 'fixed', benefitValue: 17_250 }, RULES)).toMatchObject({ sellingPriceGnf: 180_000, estimatedProfitGnf: 17_250 });
  });

  test('arrondi : 162 750 + 15 000 = 177 750 → 177 800 (jamais moins)', () => {
    expect(computePricing({ ...t01, benefitMode: 'fixed', benefitValue: 15_000 }, RULES)).toMatchObject({ benefitGnf: 15_000, sellingPriceGnf: 177_800, estimatedProfitGnf: 15_050 });
  });

  test('bénéfice en pourcentage du coût majoré : 10 % → 16 275 → 179 025 → 179 100', () => {
    expect(computePricing({ ...t01, benefitMode: 'percent', benefitValue: 1_000 }, RULES)).toMatchObject({ benefitGnf: 16_275, sellingPriceGnf: 179_100 });
  });

  test('bénéfice nul : le prix couvre quand même le coût majoré', () => {
    const p = computePricing({ ...t01, benefitMode: 'fixed', benefitValue: 0 }, RULES);
    expect(p.sellingPriceGnf).toBe(162_800);
    expect(coversCost(p.sellingPriceGnf, p.markedCostGnf)).toBe(true);
  });

  test('saisie du bénéfice', () => {
    expect(readBenefit('fixed', '17250', RULES)).toEqual({ benefitMode: 'fixed', benefitValue: 17_250 });
    expect(readBenefit('percent', 12.5, RULES)).toEqual({ benefitMode: 'percent', benefitValue: 1_250 });
    expect(readBenefit('percent', '1000', RULES)).toEqual({ benefitMode: 'percent', benefitValue: 100_000 });
    for (const [mode, value] of [['fixed', -5], ['fixed', 1.5], ['fixed', 'abc'], ['percent', 12.345], ['percent', 1000.01], ['percent', -1], ['other', 5], ['fixed', null]]) {
      expect(codeOf(() => readBenefit(mode, value, RULES))).toBe('INVALID_BENEFIT');
    }
  });
});

describe('recalcul automatique (règle stricte)', () => {
  const priced = (extra = {}) => ({
    _id: 'x', name: 'Produit', price: 15.5, currency: 'USDT', isPublished: true, sellingPrice: 180_000,
    pricing: { benefitMode: 'fixed', benefitValue: 17_250, convertedGnf: 155_000, markedCostGnf: 162_750 },
    ...extra,
  });

  test('le prix fournisseur monte : le prix de vente monte, le bénéfice est gardé', () => {
    const plan = planReprice(priced(), { rates: RATES, settings: SETTINGS, origin: 'sync', price: 16, currency: 'USDT' });
    expect(plan.outcome).toBe('repriced');
    expect(plan.set.sellingPrice).toBe(185_300); // 168 000 + 17 250 = 185 250 → 185 300
  });

  test('le prix fournisseur baisse : le prix de vente baisse aussi', () => {
    expect(planReprice(priced(), { rates: RATES, settings: SETTINGS, origin: 'sync', price: 14, currency: 'USDT' }).set.sellingPrice).toBe(164_300);
  });

  test('variation de plus de 30 % à la synchronisation → produit dépublié, pas de nouveau prix', () => {
    const plan = planReprice(priced(), { rates: RATES, settings: SETTINGS, origin: 'sync', price: 25, currency: 'USDT' });
    expect(plan).toMatchObject({ outcome: 'blocked', reason: 'COST_JUMP', set: { isPublished: false } });
    expect(plan.set.sellingPrice).toBeUndefined();
  });

  test('prix reçu invalide ou devise inconnue → dépublié', () => {
    expect(planReprice(priced(), { rates: RATES, settings: SETTINGS, origin: 'sync', price: 0, currency: 'USDT' }).reason).toBe('INVALID_SOURCE_PRICE');
    expect(planReprice(priced(), { rates: RATES, settings: SETTINGS, origin: 'sync', price: 15.5, currency: 'EUR' }).reason).toBe('UNKNOWN_CURRENCY');
  });

  test('ancien produit rentable : son prix est gardé (bénéfice fixe déduit)', () => {
    const plan = planReprice(priced({ pricing: null, sellingPrice: 200_000 }), { rates: RATES, settings: SETTINGS, origin: 'reprice' });
    expect(plan.pricing).toMatchObject({ benefitMode: 'fixed', benefitValue: 37_250, sellingPriceGnf: 200_000 });
  });

  test('ancien produit vendu à perte → dépublié, aucune hausse silencieuse', () => {
    expect(planReprice(priced({ pricing: null, sellingPrice: 150_000 }), { rates: RATES, settings: SETTINGS, origin: 'reprice' }))
      .toMatchObject({ outcome: 'blocked', reason: 'BELOW_COST_LEGACY', set: { isPublished: false } });
  });

  test('la devise du fournisseur sert quand le produit n’en indique pas', () => {
    const plan = planReprice(priced({ currency: null }), { rates: RATES, settings: SETTINGS, origin: 'reprice', fallbackCurrency: 'USDT' });
    expect(plan.set.sellingPrice).toBe(180_000);
  });
});

describe('règles lues dans les paramètres financiers (ADR-002)', () => {
  const t01 = { sourcePrice: 15.5, sourceCurrency: 'USDT', rateGnf: 10_000 };

  test('sans paramètres : aucun calcul (aucune valeur par défaut)', () => {
    expect(codeOf(() => computeCost(t01))).toBe('NO_SETTINGS');
    expect(codeOf(() => computeCost(t01, {}))).toBe('NO_SETTINGS');
    expect(codeOf(() => computePricing({ ...t01, benefitMode: 'fixed', benefitValue: 0 }))).toBe('NO_SETTINGS');
    expect(codeOf(() => readBenefit('fixed', 10))).toBe('NO_SETTINGS');
    expect(codeOf(() => computeCost(t01, { ...RULES, priceStepGnf: 0 }))).toBe('NO_SETTINGS');
    expect(codeOf(() => computeCost(t01, { ...RULES, markupBps: '500' }))).toBe('NO_SETTINGS');
    expect(() => planReprice({ price: 15.5, currency: 'USDT', isPublished: true, sellingPrice: 1 }, { rates: RATES, settings: null, origin: 'admin', benefit: { benefitMode: 'fixed', benefitValue: 0 } }))
      .toThrow(/Paramètres financiers absents/);
  });

  test('majoration et arrondi suivent la version en vigueur', () => {
    const rules = { ...RULES, markupBps: 700, priceStepGnf: 500 };
    expect(computeCost(t01, rules)).toMatchObject({ markupBps: 700, markupGnf: 10_850, markedCostGnf: 165_850 });
    expect(computePricing({ ...t01, benefitMode: 'fixed', benefitValue: 0 }, rules)).toMatchObject({ sellingPriceGnf: 166_000, priceStepGnf: 500 });
  });

  test('plafonds du bénéfice lus dans les paramètres', () => {
    const rules = { ...RULES, maxBenefitGnf: 50_000, maxBenefitPercentBps: 2_000 };
    expect(readBenefit('fixed', 50_000, rules).benefitValue).toBe(50_000);
    expect(codeOf(() => readBenefit('fixed', 50_001, rules))).toBe('INVALID_BENEFIT');
    expect(codeOf(() => readBenefit('percent', '20.01', rules))).toBe('INVALID_BENEFIT');
  });

  test('seuil de variation à la synchronisation lu dans les paramètres', () => {
    const item = { _id: 'x', name: 'P', price: 15.5, currency: 'USDT', isPublished: true, sellingPrice: 180_000,
      pricing: { benefitMode: 'fixed', benefitValue: 17_250, convertedGnf: 155_000, markedCostGnf: 162_750 } };
    const loose = { version: 2, values: { ...RULES, syncMaxCostChangeBps: 9_000 } };
    expect(planReprice(item, { rates: RATES, settings: loose, origin: 'sync', price: 25, currency: 'USDT' }).outcome).toBe('repriced');
    const tight = { version: 3, values: { ...RULES, syncMaxCostChangeBps: 100 } };
    expect(planReprice(item, { rates: RATES, settings: tight, origin: 'sync', price: 16, currency: 'USDT' }).reason).toBe('COST_JUMP');
  });

  test('la version appliquée est enregistrée sur le produit', () => {
    const plan = planReprice({ price: 10_000, currency: 'GNF', isPublished: false }, { rates: RATES, settings: { version: 7, values: RULES }, origin: 'admin', benefit: { benefitMode: 'fixed', benefitValue: 500 } });
    expect(plan.pricing).toMatchObject({ settingsVersion: 7, sellingPriceGnf: 11_000 });
  });
});
