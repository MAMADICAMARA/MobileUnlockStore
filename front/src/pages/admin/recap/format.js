// Formats et libellés de la page Récapitulatif.
export const inputClass = 'w-full px-3 py-2 bg-white/5 border border-white/10 rounded-lg text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/30';
export const buttonClass = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-50';
export const primaryButton = `${buttonClass} bg-cyan-600 hover:bg-cyan-500 text-white`;
export const ghostButton = `${buttonClass} bg-white/5 border border-white/10 text-slate-300 hover:border-cyan-500/50`;

export const formatGnf = (n) => (n === null || n === undefined || !Number.isFinite(Number(n)) ? '—' : `${Number(n).toLocaleString('fr-FR')} FG`);
export const formatDay = (value) => (value ? new Date(value).toLocaleDateString('fr-FR', { timeZone: 'UTC' }) : '—');
export const today = () => new Date().toISOString().slice(0, 10);

export const KIND_LABELS = { recurring: 'Récurrente', one_off: 'Ponctuelle', variable: 'Frais variable' };
export const FREQUENCY_LABELS = { monthly: 'Mensuelle', quarterly: 'Trimestrielle', yearly: 'Annuelle' };
export const CATEGORY_LABELS = { hosting: 'Hébergement', subscription: 'Abonnement', activation: 'Activation', payment_fees: 'Frais de paiement', other: 'Autre' };
export const STATUS_LABELS = { planned: 'Prévue', paid: 'Payée', cancelled: 'Annulée' };
