'use strict';
// Finance (ADR-001, ADR-002) : état de configuration, paramètres financiers versionnés, taux de conversion,
// aperçu du prix de vente, recalcul général. Monté dans routes/adminRoutes.js, donc protégé par protect + admin.
// Aucune valeur métier ici : tout vient des paramètres financiers et des taux saisis en base.

const express = require('express');
const mongoose = require('mongoose');
const User = require('../../models/User');
const Provider = require('../../models/Provider');
const ProviderCatalogItem = require('../../models/ProviderCatalogItem');
const { readBenefit } = require('../../services/finance/pricing');
const { currentRates, rateHistory, checkRate, addRate, RATE_CURRENCIES } = require('../../services/finance/rates');
const { planReprice, repriceAll } = require('../../services/finance/repricing');
const settingsService = require('../../services/finance/settings');
const { refuseSensitiveCode } = require('../../utils/totp');
const { logAdmin } = require('../../utils/activityLogger');

const router = express.Router();
const refuse = (res, status, code, message, extra = {}) => res.status(status).json({ success: false, code, message, ...extra });

const KNOWN_REFUSALS = new Set(['SettingsRefused', 'RateRefused', 'PricingError']);
/** Erreur métier connue → réponse claire ; toute autre erreur remonte au gestionnaire global. */
function sendRefusal(res, err) {
  if (!KNOWN_REFUSALS.has(err.name)) throw err;
  const status = err.httpStatus || (err.code === 'NO_SETTINGS' ? 409 : 400);
  return refuse(res, status, err.code || 'INVALID_INPUT', err.message, err.extra || {});
}

/**
 * Action sensible : code de l'application d'authentification, vérifié et consommé (utils/totp.js : code à
 * usage unique, codes faux comptés et blocage). Appelé APRÈS les contrôles métier : un refus métier ne
 * consomme pas le code. Chaque refus est journalisé.
 * @returns {Promise<boolean>} vrai si la réponse de refus a été envoyée
 */
async function refusedSecondFactor(req, res, code, action) {
  const refusal = await refuseSensitiveCode(req.user._id, code, { action });
  if (!refusal) return false;
  await logAdmin(req, 'SENSITIVE_CODE_REFUSED', { action, code: refusal.code });
  refuse(res, refusal.status, refusal.code, refusal.message);
  return true;
}

/** Recalcul après un changement (taux, paramètres) : un échec est signalé, jamais masqué ni transformé en 500. */
async function repriceAfter(origin, by) {
  try {
    return { repricing: await repriceAll({ origin, by }), repricingError: null };
  } catch (err) {
    return { repricing: null, repricingError: err.message || 'Recalcul des prix interrompu.' };
  }
}

const REPRICE_FAILED = 'Enregistré, mais le recalcul des prix a échoué : les ventes concernées restent bloquées. Relancez « Recalculer les prix ».';

/** Produits publiés dont le prix n'a pas été calculé avec la version en vigueur (ou jamais tarifés). */
const pendingRepriceCount = (version) => ProviderCatalogItem.countDocuments({
  isPublished: true,
  $or: [{ 'pricing.benefitMode': { $nin: ['fixed', 'percent'] } }, { 'pricing.settingsVersion': { $ne: version } }],
});

// ─── État de configuration (liste de contrôle de mise en service) ──────────────────────────────────────
router.get('/finance/status', async (req, res) => {
  const [settings, rates, me] = await Promise.all([
    settingsService.currentSettings(), currentRates(), User.findById(req.user._id).select('twoFactorEnabled').lean(),
  ]);
  const pendingReprice = settings ? await pendingRepriceCount(settings.version) : null;
  const steps = [
    { key: 'twoFactor', done: Boolean(me && me.twoFactorEnabled), label: 'Double authentification activée sur votre compte' },
    { key: 'settings', done: Boolean(settings), label: 'Paramètres financiers saisis' },
    ...RATE_CURRENCIES.map((currency) => ({ key: `rate${currency}`, done: Boolean(rates[currency]), label: `Taux ${currency} → GNF saisi` })),
    { key: 'reprice', done: pendingReprice === 0, label: 'Prix des produits publiés recalculés avec les paramètres en vigueur' },
  ];
  res.json({
    success: true,
    data: {
      ready: steps.every((s) => s.done),
      salesOpen: Boolean(settings),
      steps,
      settings: settings ? { version: settings.version, createdAt: settings.createdAt, values: settings.values } : null,
      rates,
      pendingReprice,
    },
  });
});

// ─── Paramètres financiers ────────────────────────────────────────────────────────────────────────────
router.get('/finance/settings', async (req, res) => {
  const [current, history] = await Promise.all([settingsService.currentSettings(), settingsService.settingsHistory()]);
  res.json({
    success: true,
    data: { current, history, keys: settingsService.SETTING_KEYS, labels: settingsService.LABELS, pricingKeys: settingsService.PRICING_KEYS },
  });
});

/** Aperçu obligatoire avant enregistrement : changements valeur par valeur et effet sur le catalogue. Rien n'est écrit. */
router.post('/finance/settings/preview', async (req, res) => {
  try {
    const values = settingsService.validateValues(req.body && req.body.values);
    const current = await settingsService.currentSettings();
    const changes = settingsService.diffValues(current && current.values, values);
    const impact = settingsService.pricingChanged(current && current.values, values)
      ? await repriceAll({ origin: 'settings', settings: { version: current ? current.version + 1 : 1, values }, dryRun: true })
      : null;
    return res.json({ success: true, data: { currentVersion: current ? current.version : null, changes, impact } });
  } catch (err) {
    return sendRefusal(res, err);
  }
});

router.post('/finance/settings', async (req, res) => {
  const { values, reason, expectedVersion, confirm, code } = req.body || {};
  try {
    await settingsService.checkSave({ values, reason, expectedVersion, confirm });
  } catch (err) {
    return sendRefusal(res, err);
  }
  if (await refusedSecondFactor(req, res, code, 'paramètres financiers')) return undefined;
  let saved;
  try {
    saved = await settingsService.saveSettings({ values, reason, expectedVersion, confirm, adminId: req.user._id });
  } catch (err) {
    return sendRefusal(res, err);
  }
  const { repricing, repricingError } = saved.pricingChanged ? await repriceAfter('settings', req.user._id) : { repricing: null, repricingError: null };
  await logAdmin(req, 'FINANCE_SETTINGS_CHANGED', {
    version: saved.settings.version, previousVersion: saved.previous ? saved.previous.version : null,
    reason: saved.settings.reason, changes: saved.changes, repricing, repricingError,
  });
  if (repricingError) return res.status(207).json({ success: false, code: 'REPRICE_FAILED', message: REPRICE_FAILED, data: { settings: saved.settings } });
  return res.status(201).json({ success: true, data: { settings: saved.settings, changes: saved.changes, repricing } });
});

// ─── Taux de conversion ───────────────────────────────────────────────────────────────────────────────
router.get('/finance/rates', async (req, res) => {
  const [current, history, settings] = await Promise.all([currentRates(), rateHistory(), settingsService.currentSettings()]);
  const limits = settings
    ? { rateMinGnf: settings.values.rateMinGnf, rateMaxGnf: settings.values.rateMaxGnf, rateMaxStepBps: settings.values.rateMaxStepBps }
    : null;
  res.json({ success: true, data: { current, history, currencies: RATE_CURRENCIES, limits } });
});

router.post('/finance/rates', async (req, res) => {
  const { currency, rateGnf, note, confirmLargeChange, code } = req.body || {};
  try {
    await checkRate({ currency, rateGnf, confirmLargeChange });
  } catch (err) {
    return sendRefusal(res, err);
  }
  if (await refusedSecondFactor(req, res, code, `taux ${currency}`)) return undefined;
  let added;
  try {
    added = await addRate({ currency, rateGnf, note, confirmLargeChange, adminId: req.user._id });
  } catch (err) {
    return sendRefusal(res, err);
  }
  const { rate, previous } = added;
  // Le taux est enregistré : on le journalise quoi qu'il arrive au recalcul, et un échec du recalcul est signalé.
  const { repricing, repricingError } = await repriceAfter('rate', req.user._id);
  await logAdmin(req, 'EXCHANGE_RATE_CHANGED', { currency, previous, rateGnf: rate.rateGnf, repricing, repricingError });
  if (repricingError) return res.status(207).json({ success: false, code: 'REPRICE_FAILED', message: REPRICE_FAILED, data: { rate, previous } });
  return res.status(201).json({ success: true, data: { rate, previous, repricing } });
});

// ─── Aperçu du prix de vente (modal produit) ──────────────────────────────────────────────────────────
/** Calcul officiel du prix de vente pour un bénéfice donné, sans rien enregistrer. */
router.post('/finance/pricing-preview', async (req, res) => {
  const { catalogItemId, benefitMode, benefitValue } = req.body || {};
  if (typeof catalogItemId !== 'string' || !mongoose.isValidObjectId(catalogItemId)) return refuse(res, 400, 'INVALID_INPUT', 'Produit invalide.');
  const item = await ProviderCatalogItem.findById(catalogItemId).lean();
  if (!item) return refuse(res, 404, 'NOT_FOUND', 'Produit introuvable.');
  const provider = await Provider.findById(item.providerId).select('capabilities.currency').lean();
  try {
    const settings = await settingsService.requireSettings();
    const plan = planReprice(item, {
      rates: await currentRates(), settings, origin: 'admin', by: req.user._id,
      benefit: readBenefit(benefitMode, benefitValue, settings.values),
      fallbackCurrency: (provider && provider.capabilities && provider.capabilities.currency) || null,
    });
    const { rateId, computedBy, ...pricing } = plan.pricing;
    return res.json({ success: true, data: pricing });
  } catch (err) {
    return sendRefusal(res, err);
  }
});

/** Applique les règles en vigueur à tout le catalogue publié ou tarifé. */
router.post('/finance/reprice', async (req, res) => {
  try {
    const summary = await repriceAll({ origin: 'reprice', by: req.user._id });
    await logAdmin(req, 'CATALOG_REPRICED', summary);
    return res.json({ success: true, data: summary });
  } catch (err) {
    return sendRefusal(res, err);
  }
});

module.exports = router;
