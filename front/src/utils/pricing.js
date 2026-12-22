// Outils d'affichage de la tarification. Aucune valeur métier ici (ADR-002) : majoration, arrondi, seuils et
// intervalles viennent toujours du serveur (paramètres financiers en base).

// Forme de saisie du bénéfice à partir du réglage enregistré par le serveur
// (le pourcentage est stocké en points de base : 1000 = 10 %). Aucun calcul de prix ici.
export function initialBenefit(pricing) {
  if (!pricing || !pricing.benefitMode) return { mode: 'fixed', value: '' };
  return pricing.benefitMode === 'percent'
    ? { mode: 'percent', value: String(pricing.benefitValue / 100) }
    : { mode: 'fixed', value: String(pricing.benefitValue) };
}

// Raison d'un blocage de prix (services/finance/repricing.js côté serveur). Les seuils sont dans les paramètres.
export const BLOCK_LABELS = {
  UNKNOWN_CURRENCY: 'devise du fournisseur inconnue',
  INVALID_SOURCE_PRICE: 'prix fournisseur absent ou invalide',
  NO_RATE: 'taux de conversion non saisi',
  NO_SETTINGS: 'paramètres financiers absents',
  OUT_OF_RANGE: 'montant hors limites',
  INVALID_BENEFIT: 'bénéfice hors des plafonds en vigueur',
  BELOW_COST_LEGACY: 'ancien prix inférieur au coût majoré',
  COST_JUMP: 'coût fournisseur en variation au-delà du seuil autorisé',
  CONCURRENT_UPDATE: 'modifié sans cesse par d\'autres opérations pendant la mise à jour',
};

/** Refus du code de double authentification : le champ est vidé pour saisir le code suivant. */
export const isSecondFactorRefusal = (err) => ['TWO_FACTOR_INVALID', 'TWO_FACTOR_REPLAY', 'ACCOUNT_LOCKED'].includes(err?.code);

/** 500 → « 5 » ; 1250 → « 12,5 » (points de base → pourcentage lisible). */
export const percentOfBps = (bps) => (Number.isFinite(bps) ? (bps / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) : '—');

/** 300 → « 5 h » ; 90 → « 1 h 30 » ; 45 → « 45 min ». */
export function formatMinutes(minutes) {
  if (!Number.isFinite(minutes)) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}
