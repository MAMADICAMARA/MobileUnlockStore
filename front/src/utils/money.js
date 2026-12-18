// Un montant s'écrit toujours avec SA devise : rien n'est converti ici.
export const formatMoney = (amount, currency = 'GNF') => {
  const value = Number(amount);
  if (amount === null || amount === undefined || !Number.isFinite(value)) return '—';
  const code = String(currency || 'GNF').toUpperCase();
  if (code === 'GNF' || code === 'FG') return `${value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} FG`;
  if (code === 'USD') return `$${value.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `${value.toLocaleString('fr-FR', { maximumFractionDigits: 6 })} ${code}`;
};
