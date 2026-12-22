// Barre d'alerte de l'espace admin : mise en service financière incomplète (ADR-002).
// Rouge : aucun paramètre financier, ventes fournisseur suspendues. Orange : étapes restantes (taux, recalcul…).
import { Link, useLocation } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import useFinanceStatus from '../../hooks/useFinanceStatus';

export default function FinanceAlert() {
  const { status } = useFinanceStatus();
  const { pathname } = useLocation();
  if (!status || status.ready || pathname.startsWith('/admin/parametres-financiers')) return null;
  const remaining = status.steps.filter((s) => !s.done);
  const blocking = !status.salesOpen;
  return (
    <div role="alert" className={`mb-4 flex flex-wrap items-center gap-2 rounded-xl border p-3 text-sm ${blocking
      ? 'bg-red-500/10 border-red-500/30 text-red-300'
      : 'bg-amber-500/10 border-amber-500/30 text-amber-300'}`}>
      <AlertTriangle className="w-4 h-4 shrink-0" />
      <span className="flex-1 min-w-0">
        {blocking
          ? 'Paramètres financiers non configurés : ventes des produits fournisseur, synchronisation et tarification suspendues.'
          : `Mise en service financière incomplète : ${remaining.map((s) => s.label.toLowerCase()).join(' ; ')}.`}
      </span>
      <Link to="/admin/parametres-financiers" className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold text-white ${blocking ? 'bg-red-600 hover:bg-red-700' : 'bg-amber-600 hover:bg-amber-700'}`}>
        Ouvrir les paramètres financiers
      </Link>
    </div>
  );
}
