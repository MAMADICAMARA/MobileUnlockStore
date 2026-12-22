'use strict';
// Recalcul du prix de vente d'un produit : une seule décision, que le déclencheur soit l'admin,
// la synchronisation du catalogue, un changement de taux ou un recalcul général.
//
// Règle stricte : le prix de vente suit le coût fournisseur dans les deux sens.
// Quand le calcul n'est pas sûr, le produit est DÉPUBLIÉ (jamais vendu à un prix douteux) :
//  - devise inconnue, prix source invalide ;
//  - ancien produit (sans bénéfice défini) dont le prix actuel est sous le coût majoré ;
//  - à la synchronisation, coût qui varie au-delà du seuil des paramètres financiers (erreur probable du fournisseur) ;
//  - paramètres financiers absents.
// Exception : un taux pas encore saisi n'est pas un défaut du produit mais une configuration incomplète (à la
// mise en service, un taux ne peut être saisi qu'après les paramètres). Le produit est laissé tel quel et reste
// invendable : le contrôle à l'achat refuse tout prix incalculable. La saisie du taux le recalcule ; un ancien
// produit garde alors son prix s'il couvre le coût majoré.
// Toutes les règles viennent d'UNE version des paramètres financiers, passée par l'appelant (ADR-002).
//
// Écritures concurrentes (synchronisation, admin, recalculs simultanés) : chaque écriture est conditionnelle
// (updatedAt du produit lu). En cas de conflit, le produit ET l'état financier (paramètres, taux) sont relus
// et le prix recalculé : la dernière écriture est toujours calculée sur l'état le plus récent, jamais perdue.
// Le produit est lu AVANT l'état financier : un changement de taux postérieur à la lecture est vu, ou
// provoque un conflit.

const ProviderCatalogItem = require('../../models/ProviderCatalogItem');
const Provider = require('../../models/Provider');
const PriceChange = require('../../models/PriceChange');
const { computeCost, computePricing, normalizeCurrency, coversCost } = require('./pricing');
const { currentRates, rateOf, RATE_CURRENCIES } = require('./rates');
const { requireSettings } = require('./settings');
const { notifyAllAdmins } = require('../../utils/notifications');
const { unchangedSince } = require('../../utils/cas');

const BLOCK_MESSAGES = Object.freeze({
  UNKNOWN_CURRENCY: 'devise du fournisseur inconnue',
  INVALID_SOURCE_PRICE: 'prix fournisseur absent ou invalide',
  NO_RATE: 'taux de conversion non saisi', // anciens blocages seulement : un taux manquant ne dépublie plus
  NO_SETTINGS: 'paramètres financiers absents',
  OUT_OF_RANGE: 'montant hors limites',
  INVALID_BENEFIT: 'bénéfice hors des plafonds en vigueur',
  BELOW_COST_LEGACY: 'prix actuel inférieur au coût majoré : définissez un bénéfice',
  COST_JUMP: 'coût fournisseur en variation au-delà du seuil autorisé : vérifiez puis republiez',
  CONCURRENT_UPDATE: 'modifié sans cesse par d\'autres opérations pendant la mise à jour : vérifiez puis republiez',
});

// Conflits d'écriture successifs tolérés sur un même produit avant de renoncer (constante technique de
// concurrence, pas une règle métier). Au-delà, le produit est laissé tel quel (recalcul) ou retiré de la
// vente (synchronisation) : jamais vendu sur un calcul non enregistré.
const MAX_WRITE_ATTEMPTS = 3;

const rulesOf = (settings) => {
  if (!settings || !settings.values) throw Object.assign(new Error('Paramètres financiers absents.'), { name: 'PricingError', code: 'NO_SETTINGS' });
  return settings.values;
};

const ORIGIN_LABELS = Object.freeze({ sync: 'la synchronisation du catalogue', rate: 'le changement de taux', reprice: 'le recalcul des prix', settings: 'la modification des paramètres financiers', admin: 'une modification admin' });

/** Entrée du calcul de coût pour un prix et une devise donnés, avec le taux en vigueur. */
function costInput(price, currency, rates) {
  const code = normalizeCurrency(currency);
  const rate = code && code !== 'GNF' ? rateOf(rates, code) : null;
  return { input: { sourcePrice: price, sourceCurrency: currency, rateGnf: rate ? rate.rateGnf : null }, rateId: rate ? rate.id : null };
}

/** Coût actuel d'un produit (contrôle à l'achat, instantané de commande). Lève PricingError si incalculable. */
function costNow(item, rates, settings) {
  const currency = item.currency || (item.pricing && item.pricing.sourceCurrency) || null;
  return computeCost(costInput(item.price, currency, rates).input, rulesOf(settings));
}

/** Prix de vente complet d'un produit tarifé, selon les règles et taux donnés. Lève PricingError si incalculable. */
function pricingNow(item, rates, settings) {
  const currency = item.currency || (item.pricing && item.pricing.sourceCurrency) || null;
  const { benefitMode, benefitValue } = item.pricing || {};
  return computePricing({ ...costInput(item.price, currency, rates).input, benefitMode, benefitValue }, rulesOf(settings));
}

const configOf = (item) => (item.pricing && item.pricing.benefitMode
  ? { benefitMode: item.pricing.benefitMode, benefitValue: item.pricing.benefitValue }
  : null);

/**
 * Ce qu'il faut écrire sur le produit, sans rien écrire.
 * Pour l'origine « admin », une erreur de calcul est levée (PricingError) au lieu de dépublier.
 * @returns {{outcome:'repriced'|'blocked'|null, reason?:string, set:Object|null, pricing?:Object}}
 */
function planReprice(item, { rates, settings, origin, by = null, now = new Date(), price = item.price, currency, fallbackCurrency = null, benefit = null }) {
  const config = benefit || configOf(item);
  if (!config && !item.isPublished) return { outcome: null, set: null };

  const sourceCurrency = (currency === undefined ? item.currency : currency) || fallbackCurrency || null;
  const block = (reason) => ({
    outcome: 'blocked', reason,
    set: { isPublished: false, publishedAt: null, pricing: { ...(item.pricing || {}), blockedReason: reason, blockedAt: now } },
  });

  const { input, rateId } = costInput(price, sourceCurrency, rates);
  let cost;
  let rules;
  try {
    rules = rulesOf(settings);
    cost = computeCost(input, rules);
  } catch (err) {
    if (origin === 'admin' || !err.code) throw err;
    if (err.code === 'NO_RATE') return { outcome: null, reason: 'NO_RATE', set: null }; // en attente du taux (voir l'en-tête)
    return block(err.code);
  }

  let chosen = config;
  if (!chosen) {
    // Transition : produit publié avant cette règle. Son prix actuel est gardé s'il couvre le coût majoré.
    if (!coversCost(item.sellingPrice, cost.markedCostGnf)) return block('BELOW_COST_LEGACY');
    chosen = { benefitMode: 'fixed', benefitValue: Math.floor(item.sellingPrice - cost.markedCostGnf) };
  }

  const previous = item.pricing && item.pricing.convertedGnf;
  if (origin === 'sync' && item.isPublished && previous > 0
    && Math.abs(cost.convertedGnf - previous) * 10_000 > previous * rules.syncMaxCostChangeBps) {
    return block('COST_JUMP');
  }

  let result;
  try {
    result = computePricing({ ...input, ...chosen }, rules);
  } catch (err) {
    if (origin === 'admin' || !err.code) throw err;
    return block(err.code);
  }
  const pricing = { ...result, rateId, settingsVersion: settings.version, origin, computedAt: now, computedBy: by, blockedReason: null, blockedAt: null };
  return { outcome: 'repriced', pricing, set: { sellingPrice: result.sellingPriceGnf, pricing } };
}

/** Paramètres et taux en vigueur ; `settings` imposé par l'appelant (aperçu d'une future version) si fourni. */
async function financialContext(settings = null) {
  const [current, rates] = await Promise.all([settings || requireSettings(), currentRates()]);
  return { settings: current, rates };
}

/** Empreinte d'un état financier : version des paramètres et taux utilisés. Deux empreintes égales = même calcul. */
const stateOf = ({ settings, rates }) => [settings.version, ...RATE_CURRENCIES.map((c) => String(rates[c] ? rates[c].id : '-'))].join('|');

/** Vrai si le plan n'apporte rien : même prix, même taux, même version, ou déjà bloqué pour la même raison. */
function isUnchanged(item, plan) {
  if (!plan.set) return true;
  const same = plan.outcome === 'repriced' && plan.set.sellingPrice === item.sellingPrice && item.pricing
    && !item.pricing.blockedReason && String(item.pricing.rateId || '') === String(plan.pricing.rateId || '')
    && item.pricing.markedCostGnf === plan.pricing.markedCostGnf && item.pricing.benefitMode === plan.pricing.benefitMode
    && item.pricing.settingsVersion === plan.pricing.settingsVersion;
  const alreadyBlocked = plan.outcome === 'blocked' && !item.isPublished && item.pricing && item.pricing.blockedReason === plan.reason;
  return Boolean(same || alreadyBlocked);
}

/**
 * Applique les règles en vigueur à UN produit, par écriture conditionnelle. En cas de conflit : relecture du
 * produit et de l'état financier, nouveau calcul, au plus MAX_WRITE_ATTEMPTS fois.
 * @param {Object} item produit lu (lean)
 * @param {{origin:string, by?:*, now?:Date, context:Object, fallbackCurrency?:string|null, fixedSettings?:Object|null}} options
 * @returns {Promise<{status:'repriced'|'blocked'|'unchanged'|'conflict', item:Object|null, plan:Object|null, context:Object}>}
 */
async function repriceItem(item, { origin, by = null, now = new Date(), context, fallbackCurrency = null, fixedSettings = null }) {
  let current = item;
  let ctx = context;
  for (let attempt = 1; attempt <= MAX_WRITE_ATTEMPTS; attempt += 1) {
    const plan = planReprice(current, { rates: ctx.rates, settings: ctx.settings, origin, by, now, fallbackCurrency });
    if (isUnchanged(current, plan)) return { status: 'unchanged', item: current, plan, context: ctx };
    const written = await ProviderCatalogItem.updateOne(unchangedSince(current), { $set: plan.set });
    if (written.matchedCount) return { status: plan.outcome, item: current, plan, context: ctx };
    current = await ProviderCatalogItem.findById(item._id).lean();
    if (!current) return { status: 'unchanged', item: null, plan: null, context: ctx };
    ctx = await financialContext(fixedSettings);
  }
  return { status: 'conflict', item: current, plan: null, context: ctx };
}

/**
 * Recalcule un produit avec l'état financier en vigueur (après une écriture admin dont les taux ou paramètres
 * ont changé pendant le calcul). Journalise le changement.
 * @returns {Promise<{status:string, item:Object|null}>} item : produit à jour (relu)
 */
async function repriceOne(itemId, { origin = 'reprice', by = null } = {}) {
  const item = await ProviderCatalogItem.findById(itemId).lean();
  if (!item) return { status: 'unchanged', item: null };
  const context = await financialContext();
  const provider = await Provider.findById(item.providerId).select('capabilities.currency').lean();
  const result = await repriceItem(item, {
    origin, by, context, fallbackCurrency: (provider && provider.capabilities && provider.capabilities.currency) || null,
  });
  if ((result.status === 'repriced' || result.status === 'blocked') && isWorthLogging(result.item, result.plan, origin)) {
    await recordChanges([changeOf(result.item, result.plan, { origin, by })], origin);
  }
  return { status: result.status, item: await ProviderCatalogItem.findById(itemId).lean() };
}

/** Vrai si le changement mérite une ligne au journal (prix ou publication modifiés). */
function isWorthLogging(item, plan, origin) {
  if (!plan.set) return false;
  if (origin === 'admin') return true;
  if (plan.outcome === 'blocked') return item.isPublished === true;
  return plan.set.sellingPrice !== item.sellingPrice;
}

function snapshot(source, pricing) {
  return {
    price: source.price ?? null,
    currency: source.currency ?? null,
    rateGnf: pricing ? pricing.rateGnf ?? null : null,
    markedCostGnf: pricing ? pricing.markedCostGnf ?? null : null,
    benefitMode: pricing ? pricing.benefitMode ?? null : null,
    benefitValue: pricing ? pricing.benefitValue ?? null : null,
    sellingPrice: source.sellingPrice ?? null,
    isPublished: source.isPublished ?? null,
  };
}

/** Ligne du journal des prix pour un plan appliqué. */
function changeOf(item, plan, { origin, by = null, price = item.price, currency = item.currency }) {
  const after = { ...item, price, currency, ...plan.set };
  return {
    doc: {
      catalogItemId: item._id, providerId: item.providerId || null, origin, outcome: plan.outcome,
      reason: plan.reason || null, by, before: snapshot(item, item.pricing), after: snapshot(after, plan.set.pricing),
    },
    name: item.name,
  };
}

/** Écrit le journal et prévient les admins des produits dépubliés. Ne bloque jamais l'appelant. */
async function recordChanges(changes, origin) {
  if (!changes.length) return;
  await PriceChange.insertMany(changes.map((c) => c.doc), { ordered: false })
    .catch((err) => console.error('[PRICING] Journal des prix non écrit :', err.message));
  const blocked = changes.filter((c) => c.doc.outcome === 'blocked');
  if (!blocked.length) return;
  const lines = blocked.slice(0, 5).map((c) => `« ${c.name} » (${BLOCK_MESSAGES[c.doc.reason] || c.doc.reason})`);
  await notifyAllAdmins({
    title: `⚠️ ${blocked.length} produit(s) dépublié(s) par sécurité`,
    message: `Lors de ${ORIGIN_LABELS[origin] || origin} : ${lines.join(', ')}${blocked.length > 5 ? `, et ${blocked.length - 5} autre(s)` : ''}. Ouvrez le catalogue fournisseur pour les vérifier.`,
    type: 'warning',
  });
}

/**
 * Recalcule tous les produits publiés ou déjà tarifés (changement de taux ou de paramètres, recalcul général).
 * Écriture conditionnelle produit par produit ; un conflit (synchronisation, admin, autre recalcul) relit le
 * produit et l'état financier puis recalcule. `skipped` : produits en conflit permanent, laissés tels quels
 * (le contrôle à l'achat refuse toute vente dont le prix ne correspond pas aux règles du moment).
 * dryRun : ne rien écrire, seulement compter (aperçu d'impact d'une modification des paramètres).
 * @param {{origin?:string, by?:*, settings?:Object, dryRun?:boolean}} [options] settings : version à appliquer (par défaut celle en vigueur)
 * @returns {Promise<{repriced:number, blocked:number, unchanged:number, skipped:number, samples?:Array}>}
 * @throws {SettingsRefused} si aucun paramètre n'est configuré
 */
async function repriceAll({ origin = 'reprice', by = null, settings = null, dryRun = false } = {}) {
  if (!settings) await requireSettings(); // refus immédiat si rien n'est configuré
  const items = await ProviderCatalogItem.find({
    $or: [{ isPublished: true }, { 'pricing.benefitMode': { $in: ['fixed', 'percent'] } }],
  }).lean();
  let context = await financialContext(settings); // lu APRÈS les produits (voir en-tête)
  const providerIds = [...new Set(items.map((item) => String(item.providerId)))];
  const providers = await Provider.find({ _id: { $in: providerIds } }).select('capabilities.currency').lean();
  const fallback = new Map(providers.map((p) => [String(p._id), (p.capabilities && p.capabilities.currency) || null]));

  const summary = { repriced: 0, blocked: 0, unchanged: 0, skipped: 0 };
  const samples = [];
  const changes = [];
  const now = new Date();
  for (const item of items) {
    const fallbackCurrency = fallback.get(String(item.providerId)) || null;
    if (dryRun) {
      const plan = planReprice(item, { rates: context.rates, settings: context.settings, origin, by, now, fallbackCurrency });
      if (isUnchanged(item, plan)) { summary.unchanged += 1; continue; }
      const priceMoves = plan.outcome === 'blocked' || plan.set.sellingPrice !== item.sellingPrice;
      summary[priceMoves ? plan.outcome : 'unchanged'] += 1;
      if (priceMoves && samples.length < 20) {
        samples.push({ id: item._id, name: item.name, outcome: plan.outcome, reason: plan.reason || null, before: item.sellingPrice ?? null, after: plan.outcome === 'repriced' ? plan.set.sellingPrice : null });
      }
      continue;
    }

    const result = await repriceItem(item, { origin, by, now, context, fallbackCurrency, fixedSettings: settings });
    context = result.context; // un conflit a relu l'état financier : la suite du catalogue l'utilise aussi
    if (result.status === 'conflict') { summary.skipped += 1; continue; }
    summary[result.status] += 1;
    if (result.status !== 'unchanged' && isWorthLogging(result.item, result.plan, origin)) {
      changes.push(changeOf(result.item, result.plan, { origin, by }));
    }
  }
  if (dryRun) return { ...summary, samples };
  await recordChanges(changes, origin);
  return summary;
}

module.exports = {
  planReprice, repriceAll, repriceOne, repriceItem, financialContext, stateOf, isUnchanged, recordChanges, changeOf,
  isWorthLogging, costNow, pricingNow, BLOCK_MESSAGES, MAX_WRITE_ATTEMPTS,
};
