'use strict';
// Données de TEST des paramètres financiers et des taux (ADR-002). L'application n'a aucune valeur par
// défaut : chaque test qui vend, synchronise ou tarifie configure explicitement ses paramètres ici.

const mongoose = require('mongoose');

const M = (name) => require(`../../models/${name}`);

/** Valeurs de test (reprennent le cahier des charges) ; un test peut en surcharger une partie. */
const TEST_SETTINGS = Object.freeze({
  markupBps: 500, priceStepGnf: 100, maxBenefitGnf: 1_000_000_000, maxBenefitPercentBps: 100_000,
  rateMinGnf: 5_000, rateMaxGnf: 20_000, rateMaxStepBps: 1_000,
  autoSyncIntervalMinutes: 300, staleAfterMinutes: 600, syncLockMinutes: 30, syncRetryMinutes: 30, schedulerTickMinutes: 10,
  massChangeRatioBps: 2_000, massChangeMinProducts: 3, syncMaxCostChangeBps: 3_000,
  withdrawalFeeMinBps: 100, withdrawalFeeMaxBps: 250, amortizationMinMonths: 2, amortizationMaxMonths: 60,
});
const TEST_RATES = Object.freeze({ USD: 10_000, USDT: 10_000 });

/**
 * Enregistre une version de paramètres et des taux.
 * @param {{values?:Object, rates?:Object|null}} [options] rates: null → aucun taux
 * @returns {Promise<{version:number, values:Object}>}
 */
async function configureFinance({ values = {}, rates = TEST_RATES } = {}) {
  const last = await M('FinanceSettings').findOne().sort({ version: -1 }).lean();
  const doc = await M('FinanceSettings').create({
    version: last ? last.version + 1 : 1, values: { ...TEST_SETTINGS, ...values }, reason: 'Données de test',
    createdBy: new mongoose.Types.ObjectId(), previousVersion: last ? last.version : null,
  });
  for (const [currency, rateGnf] of Object.entries(rates || {})) {
    await M('ExchangeRate').create({ currency, rateGnf, effectiveFrom: new Date(Date.now() - 1000), note: 'Données de test' });
  }
  return { version: doc.version, values: { ...doc.values } };
}

module.exports = { configureFinance, TEST_SETTINGS, TEST_RATES };
