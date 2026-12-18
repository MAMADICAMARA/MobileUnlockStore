import { useAuth } from '../context/AuthContext';

// La DB stocke TOUS les montants en FG (Francs Guinéens).
// Taux fixe plateforme : 1 USD = 10 000 FG
export const GN_RATE = 10_000;

export const useCurrency = () => {
  const { user } = useAuth();
  // Guinée → afficher en FG tel quel
  // Autre pays → convertir FG → USD (÷ 10 000)
  // Pas de pays renseigné → Guinée par défaut
  const isGuinea = !user?.country || user?.country === 'GN';

  const formatPrice = (fgAmount) => {
    if (typeof fgAmount !== 'number' || isNaN(fgAmount)) return '—';
    if (isGuinea) {
      // Affichage direct en FG
      return `${Math.round(fgAmount).toLocaleString('fr-FR')} FG`;
    }
    // Conversion FG → USD pour les non-Guinéens
    return `$${(fgAmount / GN_RATE).toFixed(2)}`;
  };

  // Alias sémantique pour les soldes
  const formatBalance = formatPrice;

  // Retourne le montant comme nombre dans la devise d'affichage
  const toDisplay = (fgAmount) => {
    if (typeof fgAmount !== 'number' || isNaN(fgAmount)) return 0;
    return isGuinea ? Math.round(fgAmount) : parseFloat((fgAmount / GN_RATE).toFixed(2));
  };

  return {
    formatPrice,
    formatBalance,
    toDisplay,
    currency: isGuinea ? 'FG' : 'USD',
    symbol:   isGuinea ? 'FG' : '$',
    rate:     isGuinea ? 1 : 1 / GN_RATE,
    isGuinea,
  };
};

export default useCurrency;
