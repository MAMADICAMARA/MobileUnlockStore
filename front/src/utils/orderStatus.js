// Les statuts d'une commande, tels que le serveur les enregistre. Seul endroit où leur affichage est décidé.
import { AlertTriangle, Ban, CheckCircle, Clock, HelpCircle, Undo2, XCircle } from 'lucide-react';

// badge : pages client, toujours sombres. pill : espace admin, clair ou sombre.
const DISPLAY = {
  'En cours':  { icon: Clock,         badge: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
    pill: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/20' },
  'Terminé':   { icon: CheckCircle,   badge: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
    pill: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/20' },
  'Échoué':    { icon: AlertTriangle, badge: 'bg-orange-500/10 text-orange-400 border-orange-500/20',
    pill: 'bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-500/10 dark:text-orange-300 dark:border-orange-500/20' },
  'Rejeté':    { icon: Ban,           badge: 'bg-red-500/10 text-red-400 border-red-500/20',
    pill: 'bg-red-100 text-red-800 border-red-200 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/20' },
  'Annulé':    { icon: XCircle,       badge: 'bg-slate-500/10 text-slate-300 border-slate-500/30',
    pill: 'bg-slate-200 text-slate-700 border-slate-300 dark:bg-slate-500/10 dark:text-slate-300 dark:border-slate-500/30' },
  'Remboursé': { icon: Undo2,         badge: 'bg-violet-500/10 text-violet-300 border-violet-500/20',
    pill: 'bg-violet-100 text-violet-800 border-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:border-violet-500/20' },
};

export const ORDER_STATUSES = Object.keys(DISPLAY);

// Les plus anciennes commandes portent « en cours » en minuscules.
export const statusOf = (order) => (order?.status === 'en cours' ? 'En cours' : order?.status || '—');

/** { label, icon, badge, pill } ; un statut inconnu s'affiche tel quel, jamais sous le nom d'un autre. */
export const orderStatus = (order) => {
  const label = statusOf(order);
  return { label, ...(DISPLAY[label] || {
    icon: HelpCircle,
    badge: 'bg-slate-500/10 text-slate-300 border-slate-500/30',
    pill: 'bg-slate-200 text-slate-700 border-slate-300 dark:bg-slate-500/10 dark:text-slate-300 dark:border-slate-500/30',
  }) };
};

/** Le montant a été rendu au client. D'anciennes annulations n'ont pas toujours été remboursées : la date fait foi. */
export const isRefunded = (order) => Boolean(order?.refundedAt) || statusOf(order) === 'Remboursé';
