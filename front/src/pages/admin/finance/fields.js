// Description des champs des paramètres financiers : UNIQUEMENT la présentation (groupe, unité, aide).
// Aucune valeur, aucun défaut, aucune borne métier ici (ADR-002) : les valeurs viennent du serveur, et c'est
// lui qui valide. Les libellés officiels sont aussi renvoyés par le serveur.

export const GROUPS = [
  { id: 'pricing', title: 'Tarification', help: 'S\'applique à chaque prix de vente. Une modification recalcule tout le catalogue publié.' },
  { id: 'rates', title: 'Taux de change', help: 'Protège contre une faute de frappe lors de la saisie d\'un taux.' },
  { id: 'sync', title: 'Synchronisation des catalogues', help: 'Fraîcheur des prix fournisseur : sans synchronisation réussie dans le délai, les ventes s\'arrêtent.' },
  { id: 'breakers', title: 'Coupe-circuits', help: 'Arrête une synchronisation ou dépublie un produit quand les prix reçus semblent faux.' },
  { id: 'charges', title: 'Retraits et charges', help: 'Fourchette des frais de retrait et durée d\'amortissement acceptées.' },
];

/** unit : bps (saisi en %), gnf, minutes, months, count. */
export const FIELDS = [
  { key: 'markupBps', group: 'pricing', unit: 'bps', help: 'Ajoutée au coût fournisseur converti (couvre les frais de transfert).' },
  { key: 'priceStepGnf', group: 'pricing', unit: 'gnf', help: 'Le prix de vente est arrondi au multiple supérieur.' },
  { key: 'maxBenefitGnf', group: 'pricing', unit: 'gnf' },
  { key: 'maxBenefitPercentBps', group: 'pricing', unit: 'bps' },
  { key: 'rateMinGnf', group: 'rates', unit: 'gnf', help: 'Pour 1 USD ou 1 USDT.' },
  { key: 'rateMaxGnf', group: 'rates', unit: 'gnf', help: 'Pour 1 USD ou 1 USDT.' },
  { key: 'rateMaxStepBps', group: 'rates', unit: 'bps', help: 'Au-delà, la saisie d\'un taux demande une confirmation explicite.' },
  { key: 'autoSyncIntervalMinutes', group: 'sync', unit: 'minutes' },
  { key: 'staleAfterMinutes', group: 'sync', unit: 'minutes', help: 'Doit dépasser l\'intervalle de synchronisation.' },
  { key: 'syncLockMinutes', group: 'sync', unit: 'minutes' },
  { key: 'syncRetryMinutes', group: 'sync', unit: 'minutes' },
  { key: 'schedulerTickMinutes', group: 'sync', unit: 'minutes' },
  { key: 'massChangeRatioBps', group: 'breakers', unit: 'bps', help: 'Part des produits publiés dont le prix change en une synchronisation.' },
  { key: 'massChangeMinProducts', group: 'breakers', unit: 'count' },
  { key: 'syncMaxCostChangeBps', group: 'breakers', unit: 'bps', help: 'Variation du coût d\'un produit publié en une synchronisation.' },
  { key: 'withdrawalFeeMinBps', group: 'charges', unit: 'bps' },
  { key: 'withdrawalFeeMaxBps', group: 'charges', unit: 'bps' },
  { key: 'amortizationMinMonths', group: 'charges', unit: 'months' },
  { key: 'amortizationMaxMonths', group: 'charges', unit: 'months' },
];

export const UNIT_SUFFIX = { bps: '%', gnf: 'GNF', minutes: 'min', months: 'mois', count: 'produits' };

/** Valeur serveur → texte du champ (aucune valeur inventée : absent → vide). */
export function toInput(unit, value) {
  if (!Number.isSafeInteger(value)) return '';
  return unit === 'bps' ? String(value / 100) : String(value);
}

/**
 * Texte saisi → entier attendu par le serveur, sans arrondi ni correction silencieuse.
 * @returns {{value:number}|{error:string}}
 */
export function fromInput(unit, text) {
  const raw = String(text ?? '').trim().replace(',', '.');
  if (raw === '') return { error: 'Valeur obligatoire.' };
  if (unit === 'bps') {
    const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(raw);
    if (!match) return { error: 'Pourcentage positif, 2 décimales au plus.' };
    return { value: Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0')) };
  }
  if (!/^\d+$/.test(raw)) return { error: 'Nombre entier positif attendu.' };
  const value = Number(raw);
  return Number.isSafeInteger(value) ? { value } : { error: 'Nombre trop grand.' };
}

/** Valeur entière → texte lisible avec son unité. */
export function formatValue(unit, value) {
  if (!Number.isSafeInteger(value)) return '—';
  if (unit === 'bps') return `${(value / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`;
  return `${value.toLocaleString('fr-FR')} ${UNIT_SUFFIX[unit]}`;
}

export const unitOf = (key) => (FIELDS.find((f) => f.key === key) || {}).unit;
