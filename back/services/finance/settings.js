'use strict';
// Paramètres financiers (ADR-002) : SEULE source des valeurs métier (majoration, arrondi, bornes du taux,
// intervalles de synchronisation, coupe-circuits, limites des retraits et de l'amortissement).
//
// Règles strictes :
//  - aucune valeur par défaut : sans version enregistrée, les fonctions qui en dépendent sont refusées ;
//  - validation sans conversion : une clé manquante, inconnue ou non entière refuse tout l'enregistrement ;
//  - écriture versionnée et conditionnelle (version attendue), jamais de modification d'une version.
// Le code ne garde que des invariants logiques (min ≤ max, proportion ≤ 100 %…), aucun choix métier.

const FinanceSettings = require('../../models/FinanceSettings');

const { SETTING_KEYS } = FinanceSettings;
const MINUTE_MS = 60_000;
const FULL_BPS = 10_000; // 100 % : borne logique d'une proportion, pas un choix métier

/** Clés dont un changement modifie les prix de vente : leur modification déclenche le recalcul général. */
const PRICING_KEYS = Object.freeze(['markupBps', 'priceStepGnf', 'maxBenefitGnf', 'maxBenefitPercentBps']);

const LABELS = Object.freeze({
  markupBps: 'Majoration du coût fournisseur',
  priceStepGnf: 'Arrondi du prix de vente',
  maxBenefitGnf: 'Bénéfice fixe maximal',
  maxBenefitPercentBps: 'Bénéfice en pourcentage maximal',
  rateMinGnf: 'Taux de change minimal accepté',
  rateMaxGnf: 'Taux de change maximal accepté',
  rateMaxStepBps: 'Variation de taux sans confirmation',
  autoSyncIntervalMinutes: 'Intervalle de synchronisation automatique',
  staleAfterMinutes: 'Arrêt des ventes sans synchronisation depuis',
  syncLockMinutes: 'Durée du verrou de synchronisation',
  syncRetryMinutes: 'Nouvel essai après un échec',
  schedulerTickMinutes: 'Fréquence de vérification du planificateur',
  massChangeRatioBps: 'Coupe-circuit : part des produits publiés touchés',
  massChangeMinProducts: 'Coupe-circuit : nombre minimal de produits touchés',
  syncMaxCostChangeBps: 'Variation de coût qui dépublie un produit',
  withdrawalFeeMinBps: 'Frais de retrait minimal',
  withdrawalFeeMaxBps: 'Frais de retrait maximal',
  amortizationMinMonths: 'Amortissement minimal',
  amortizationMaxMonths: 'Amortissement maximal',
});

class SettingsRefused extends Error {
  constructor(httpStatus, code, message, extra = {}) {
    super(message);
    this.name = 'SettingsRefused';
    this.httpStatus = httpStatus;
    this.code = code;
    this.extra = extra;
  }
}

const notConfigured = () => new SettingsRefused(409, 'FINANCE_NOT_CONFIGURED',
  'Paramètres financiers non configurés : un administrateur doit les saisir (Admin → Paramètres financiers) avant toute opération de prix.');

const view = (doc) => (doc ? {
  id: doc._id, version: doc.version, values: { ...doc.values }, reason: doc.reason,
  createdBy: doc.createdBy, createdAt: doc.createdAt, previousVersion: doc.previousVersion,
} : null);

/** Version en vigueur, ou null si aucune n'a jamais été saisie. */
async function currentSettings() {
  return view(await FinanceSettings.findOne().sort({ version: -1 }).lean());
}

/**
 * Version en vigueur ; refuse si aucune n'existe.
 * @throws {SettingsRefused} FINANCE_NOT_CONFIGURED
 */
async function requireSettings() {
  const settings = await currentSettings();
  if (!settings) throw notConfigured();
  return settings;
}

const settingsHistory = (limit = 50) => FinanceSettings.find().sort({ version: -1 }).limit(limit)
  .populate('createdBy', 'name email').lean().then((rows) => rows.map(view));

/** Durées en millisecondes, lues dans une version (jamais de valeur de secours). */
const durations = (values) => ({
  autoSyncIntervalMs: values.autoSyncIntervalMinutes * MINUTE_MS,
  staleAfterMs: values.staleAfterMinutes * MINUTE_MS,
  lockMs: values.syncLockMinutes * MINUTE_MS,
  retryMs: values.syncRetryMinutes * MINUTE_MS,
  tickMs: values.schedulerTickMinutes * MINUTE_MS,
});

/**
 * Validation stricte d'une version complète. Toutes les erreurs sont renvoyées ensemble ; rien n'est converti.
 * @returns {Object} les valeurs, telles quelles
 * @throws {SettingsRefused} INVALID_SETTINGS avec `errors` : { clé: message }
 */
function validateValues(input) {
  const errors = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new SettingsRefused(400, 'INVALID_SETTINGS', 'Paramètres attendus sous forme d\'objet.', { errors: { _: 'Objet attendu.' } });
  }
  for (const key of Object.keys(input)) {
    if (!SETTING_KEYS.includes(key)) errors[key] = 'Paramètre inconnu.';
  }
  const v = {};
  for (const key of SETTING_KEYS) {
    const value = input[key];
    if (value === undefined || value === null || value === '') { errors[key] = 'Valeur obligatoire.'; continue; }
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) { errors[key] = 'Nombre entier attendu (aucune conversion).'; continue; }
    if (value < 0) { errors[key] = 'Valeur négative refusée.'; continue; }
    v[key] = value;
  }

  const check = (key, ok, message) => { if (v[key] !== undefined && !errors[key] && !ok(v[key])) errors[key] = message; };
  const atLeast = (min) => (x) => x >= min;
  const proportion = (x) => x <= FULL_BPS;

  check('priceStepGnf', atLeast(1), 'Au moins 1 GNF.');
  check('maxBenefitGnf', atLeast(1), 'Au moins 1 GNF.');
  check('maxBenefitPercentBps', atLeast(1), 'Au moins 0,01 %.');
  check('rateMinGnf', atLeast(1), 'Au moins 1 GNF.');
  for (const key of ['rateMaxStepBps', 'massChangeRatioBps', 'syncMaxCostChangeBps', 'withdrawalFeeMinBps', 'withdrawalFeeMaxBps']) {
    check(key, proportion, 'Une proportion ne dépasse pas 100 %.');
  }
  check('massChangeRatioBps', atLeast(1), 'Au moins 0,01 %.');
  check('syncMaxCostChangeBps', atLeast(1), 'Au moins 0,01 %.');
  check('massChangeMinProducts', atLeast(1), 'Au moins 1 produit.');
  for (const key of ['autoSyncIntervalMinutes', 'staleAfterMinutes', 'syncLockMinutes', 'syncRetryMinutes', 'schedulerTickMinutes']) {
    check(key, (x) => x >= 1 && Number.isSafeInteger(x * MINUTE_MS), 'Au moins 1 minute.');
  }
  check('amortizationMinMonths', atLeast(2), 'Au moins 2 mois (amortir sur 1 mois revient à ne pas amortir).');

  const both = (a, b) => v[a] !== undefined && v[b] !== undefined && !errors[a] && !errors[b];
  if (both('rateMinGnf', 'rateMaxGnf') && v.rateMinGnf >= v.rateMaxGnf) errors.rateMaxGnf = 'Doit être supérieur au taux minimal.';
  if (both('autoSyncIntervalMinutes', 'staleAfterMinutes') && v.staleAfterMinutes <= v.autoSyncIntervalMinutes) {
    errors.staleAfterMinutes = 'Doit dépasser l\'intervalle de synchronisation, sinon les ventes s\'arrêtent entre deux synchronisations.';
  }
  for (const key of ['syncLockMinutes', 'syncRetryMinutes', 'schedulerTickMinutes']) {
    if (both(key, 'autoSyncIntervalMinutes') && v[key] > v.autoSyncIntervalMinutes) errors[key] = 'Ne peut pas dépasser l\'intervalle de synchronisation.';
  }
  if (both('withdrawalFeeMinBps', 'withdrawalFeeMaxBps') && v.withdrawalFeeMinBps > v.withdrawalFeeMaxBps) errors.withdrawalFeeMaxBps = 'Doit être supérieur ou égal au frais minimal.';
  if (both('amortizationMinMonths', 'amortizationMaxMonths') && v.amortizationMinMonths > v.amortizationMaxMonths) errors.amortizationMaxMonths = 'Doit être supérieur ou égal à l\'amortissement minimal.';

  if (Object.keys(errors).length) {
    throw new SettingsRefused(400, 'INVALID_SETTINGS', `Paramètres refusés : ${Object.keys(errors).length} erreur(s). Rien n'a été enregistré.`, { errors });
  }
  return v;
}

/** Changements valeur par valeur entre deux versions. */
function diffValues(before, after) {
  return SETTING_KEYS
    .filter((key) => !before || before[key] !== after[key])
    .map((key) => ({ key, label: LABELS[key], before: before ? before[key] : null, after: after[key] }));
}

const pricingChanged = (before, after) => !before || PRICING_KEYS.some((key) => before[key] !== after[key]);

function readHeader({ reason, expectedVersion }, current) {
  const motive = typeof reason === 'string' ? reason.trim() : '';
  if (motive.length < 3) throw new SettingsRefused(400, 'REASON_REQUIRED', 'Indiquez le motif de la modification (3 caractères au moins).');
  const expected = current ? current.version : null;
  if (expectedVersion !== expected) {
    throw new SettingsRefused(409, 'SETTINGS_CHANGED',
      'Les paramètres ont changé depuis l\'ouverture du formulaire. Rechargez la page et vérifiez les valeurs en vigueur.',
      { currentVersion: expected });
  }
  return motive.slice(0, 500);
}

/**
 * Tous les contrôles d'un enregistrement, sans rien écrire. Appelé AVANT la double authentification :
 * une demande refusée (valeur invalide, version périmée, confirmation absente) ne consomme pas le code.
 * @returns {Promise<{next:Object, current:Object|null, motive:string, changes:Array}>}
 * @throws {SettingsRefused}
 */
async function checkSave({ values, reason, expectedVersion, confirm }) {
  const next = validateValues(values);
  const current = await currentSettings();
  const motive = readHeader({ reason, expectedVersion }, current);
  const changes = diffValues(current && current.values, next);
  if (!changes.length) throw new SettingsRefused(400, 'NO_CHANGE', 'Aucune valeur modifiée : rien à enregistrer.');
  if (confirm !== true) {
    throw new SettingsRefused(409, 'CONFIRMATION_REQUIRED', 'Vérifiez l\'aperçu des changements puis confirmez l\'enregistrement.', { changes });
  }
  return { next, current, motive, changes };
}

/**
 * Enregistre une nouvelle version complète (contrôles de checkSave refaits ici). Écriture conditionnelle :
 * l'index unique sur la version refuse un second enregistrement concurrent sur la même version de départ.
 * @returns {Promise<{settings:Object, previous:Object|null, changes:Array, pricingChanged:boolean}>}
 * @throws {SettingsRefused}
 */
async function saveSettings({ values, reason, expectedVersion, confirm, adminId }) {
  if (!adminId) throw new SettingsRefused(400, 'INVALID_INPUT', 'Auteur de la modification requis.');
  const { next, current, motive, changes } = await checkSave({ values, reason, expectedVersion, confirm });
  let saved;
  try {
    saved = await FinanceSettings.create({
      version: current ? current.version + 1 : 1, values: next, reason: motive, createdBy: adminId,
      previousVersion: current ? current.version : null,
    });
  } catch (err) {
    if (err.code === 11000) throw new SettingsRefused(409, 'SETTINGS_CHANGED', 'Un autre administrateur vient d\'enregistrer des paramètres. Rechargez la page.');
    throw err;
  }
  return { settings: view(saved.toObject()), previous: current, changes, pricingChanged: pricingChanged(current && current.values, next) };
}

module.exports = {
  currentSettings, requireSettings, settingsHistory, checkSave, saveSettings, validateValues, diffValues, pricingChanged, readHeader,
  durations, SettingsRefused, notConfigured, SETTING_KEYS, PRICING_KEYS, LABELS,
};
