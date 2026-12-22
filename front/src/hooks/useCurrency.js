import { useEffect, useSyncExternalStore } from 'react';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';

// La DB stocke TOUS les montants en FG (Francs Guinéens).
// Les visiteurs hors Guinée voient les prix en dollars, au taux USD saisi par l'admin (ADR-002) :
// aucun taux n'est écrit ici. Tant que ce taux n'est pas connu (chargement, aucun taux saisi, serveur
// injoignable), les montants sont affichés en FG, tels qu'ils seront débités : jamais de conversion devinée.

const REFRESH_MS = 5 * 60_000; // relecture technique du taux (alignée sur le cache HTTP de la route)

// Cache partagé par toutes les vues (useSyncExternalStore) : une vue abonnée après le chargement lit
// toujours le dernier taux connu, jamais une copie figée à son premier affichage.
let cached = { rateGnf: null, loadedAt: 0 };
let pending = null;
const listeners = new Set();

const subscribe = (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const getRate = () => cached.rateGnf;

function loadRate() {
  if (pending || Date.now() - cached.loadedAt < REFRESH_MS) return pending;
  pending = api.get('/api/system/display-rate')
    .then(({ data }) => {
      const rate = data?.data?.rateGnf;
      cached = { rateGnf: Number.isSafeInteger(rate) && rate > 0 ? rate : null, loadedAt: Date.now() };
    })
    .catch(() => { cached = { ...cached, loadedAt: Date.now() }; }) // garde le dernier taux connu, sinon FG
    .finally(() => {
      pending = null;
      listeners.forEach((notify) => notify());
    });
  return pending;
}

/** Taux USD → GNF en vigueur, ou null s'il n'est pas (encore) connu. */
function useDisplayRate(enabled) {
  const rateGnf = useSyncExternalStore(subscribe, getRate);
  useEffect(() => { if (enabled) loadRate(); }, [enabled]);
  return enabled ? rateGnf : null;
}

export const useCurrency = () => {
  const { user } = useAuth();
  // Pas de pays renseigné → Guinée par défaut (affichage en FG)
  const abroad = Boolean(user?.country) && user.country !== 'GN';
  const rateGnf = useDisplayRate(abroad);
  const inUsd = abroad && rateGnf !== null;

  const formatPrice = (fgAmount) => {
    if (typeof fgAmount !== 'number' || isNaN(fgAmount)) return '—';
    if (!inUsd) return `${Math.round(fgAmount).toLocaleString('fr-FR')} FG`;
    return `$${(fgAmount / rateGnf).toFixed(2)}`;
  };

  // Alias sémantique pour les soldes
  const formatBalance = formatPrice;

  // Retourne le montant comme nombre dans la devise d'affichage
  const toDisplay = (fgAmount) => {
    if (typeof fgAmount !== 'number' || isNaN(fgAmount)) return 0;
    return inUsd ? parseFloat((fgAmount / rateGnf).toFixed(2)) : Math.round(fgAmount);
  };

  return {
    formatPrice,
    formatBalance,
    toDisplay,
    currency: inUsd ? 'USD' : 'FG',
    symbol:   inUsd ? '$' : 'FG',
    rate:     inUsd ? 1 / rateGnf : 1,
    isGuinea: !abroad,
  };
};

export default useCurrency;
