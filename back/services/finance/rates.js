'use strict';
// Taux de conversion vers le GNF : lus depuis l'historique (models/ExchangeRate.js), saisis par un admin.
// Aucune valeur initiale ni de secours (ADR-002) : une devise sans taux saisi n'a PAS de taux, et tout
// calcul qui en a besoin est refusé (NO_RATE). Bornes et seuil de confirmation : paramètres financiers.

const ExchangeRate = require('../../models/ExchangeRate');
const { requireSettings } = require('./settings');

const { RATE_CURRENCIES } = ExchangeRate;

class RateRefused extends Error {
  constructor(httpStatus, code, message) {
    super(message);
    this.name = 'RateRefused';
    this.httpStatus = httpStatus;
    this.code = code;
  }
}

const formatGnf = (n) => new Intl.NumberFormat('fr-FR').format(n).replace(/\u202f|\u00a0/g, ' ');
const formatPercent = (bps) => (bps / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 });

/** Taux en vigueur : { USD: {id, rateGnf, effectiveFrom} | null, USDT: … | null }. Les anciennes lignes « seed » sont ignorées. */
async function currentRates(now = new Date()) {
  const rows = await Promise.all(RATE_CURRENCIES.map(async (currency) => {
    const row = await ExchangeRate.findOne({ currency, seed: { $ne: true }, effectiveFrom: { $lte: now } }).sort({ effectiveFrom: -1, _id: -1 }).lean();
    return [currency, row ? { id: row._id, rateGnf: row.rateGnf, effectiveFrom: row.effectiveFrom } : null];
  }));
  return Object.fromEntries(rows);
}

/** Taux d'une devise normalisée (USD, USDT) ; null pour le GNF, une devise inconnue ou un taux jamais saisi. */
const rateOf = (rates, currency) => (currency && Object.hasOwn(rates, currency) ? rates[currency] : null);

const rateHistory = (limit = 50) => ExchangeRate.find({ seed: { $ne: true } }).sort({ effectiveFrom: -1, _id: -1 }).limit(limit)
  .populate('createdBy', 'name email').lean();

/**
 * Tous les contrôles d'un nouveau taux, sans rien écrire. Appelé AVANT la double authentification :
 * un refus (taux hors bornes, variation à confirmer) ne consomme pas le code.
 * Strict : entier JSON (aucune conversion), dans les bornes des paramètres financiers ; au-delà du seuil
 * de variation, confirmation explicite.
 * @returns {Promise<{current:Object|null}>} taux en vigueur de la devise (null : premier taux)
 * @throws {RateRefused|SettingsRefused}
 */
async function checkRate({ currency, rateGnf, confirmLargeChange }) {
  const { values } = await requireSettings();
  if (!RATE_CURRENCIES.includes(currency)) throw new RateRefused(400, 'INVALID_INPUT', `Devise invalide : ${RATE_CURRENCIES.join(' ou ')}.`);
  if (typeof rateGnf !== 'number' || !Number.isSafeInteger(rateGnf) || rateGnf < values.rateMinGnf || rateGnf > values.rateMaxGnf) {
    throw new RateRefused(400, 'INVALID_INPUT',
      `Taux invalide : nombre entier entre ${formatGnf(values.rateMinGnf)} et ${formatGnf(values.rateMaxGnf)} GNF pour 1 ${currency}.`);
  }
  const current = (await currentRates())[currency];
  if (current) {
    if (rateGnf === current.rateGnf) throw new RateRefused(400, 'SAME_RATE', 'Ce taux est déjà en vigueur.');
    const changeBps = Math.round((Math.abs(rateGnf - current.rateGnf) * 10_000) / current.rateGnf);
    if (changeBps > values.rateMaxStepBps && confirmLargeChange !== true) {
      throw new RateRefused(409, 'LARGE_CHANGE',
        `Variation de ${formatPercent(changeBps)} % (de ${formatGnf(current.rateGnf)} à ${formatGnf(rateGnf)} GNF). Au-delà de ${formatPercent(values.rateMaxStepBps)} %, confirmez explicitement le changement.`);
    }
  }
  return { current };
}

/**
 * Nouveau taux. N'écrase rien : ajoute une ligne à l'historique, chaînée au taux qu'elle remplace.
 * L'index unique sur ce chaînage refuse un second taux enregistré en même temps sur la même base
 * (deux admins, deux onglets) : la variation a toujours été contrôlée par rapport au taux réellement remplacé.
 * @throws {RateRefused|SettingsRefused}
 */
async function addRate({ currency, rateGnf, note, confirmLargeChange, adminId }) {
  if (!adminId) throw new RateRefused(400, 'INVALID_INPUT', 'Auteur du taux requis.');
  const { current } = await checkRate({ currency, rateGnf, confirmLargeChange });
  let row;
  try {
    row = await ExchangeRate.create({
      currency, rateGnf, previousRateId: current ? current.id : undefined, createdBy: adminId,
      note: typeof note === 'string' ? note.trim().slice(0, 500) : '', effectiveFrom: new Date(),
    });
  } catch (err) {
    if (err.code === 11000) {
      throw new RateRefused(409, 'RATE_CHANGED', 'Un autre taux vient d\'être enregistré pour cette devise. Rechargez la page et vérifiez le taux en vigueur.');
    }
    throw err;
  }
  return { rate: row.toObject(), previous: current ? current.rateGnf : null };
}

module.exports = { currentRates, rateOf, rateHistory, checkRate, addRate, RateRefused, RATE_CURRENCIES };
