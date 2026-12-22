// src/components/admin/PricingPanel.jsx
// Tarification d'un produit fournisseur. L'admin choisit le BÉNÉFICE ; le serveur calcule tout le reste
// (conversion, majoration, coût majoré, prix de vente arrondi). Aucun calcul financier et aucune valeur
// métier ici : chaque valeur et chaque libellé (taux de majoration, pas d'arrondi) viennent du serveur.
import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Lock } from 'lucide-react';
import adminService from '../../services/adminService';
import { formatMoney } from '../../utils/money';
import { percentOfBps } from '../../utils/pricing';

const PREVIEW_DELAY_MS = 300;

const Row = ({ label, value, strong, hint }) => (
  <div className="flex items-baseline justify-between gap-3 py-1">
    <span className="text-xs text-gray-500 dark:text-gray-400">{label}{hint && <span className="ml-1 text-gray-400">{hint}</span>}</span>
    <span className={`text-sm tabular-nums ${strong ? 'font-bold text-gray-900 dark:text-white' : 'text-gray-700 dark:text-gray-200'}`}>{value}</span>
  </div>
);

/**
 * @param {{item:Object, mode:string, value:string, onChange:Function, onPreview:Function, confirmed:Object|null}} props
 * onPreview(pricing|null, error|null) : le parent active « Enregistrer » seulement avec un calcul valide.
 */
export default function PricingPanel({ item, mode, value, onChange, onPreview, confirmed }) {
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (value === '') { setPreview(null); setError(''); onPreview(null, null); return undefined; }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const { data } = await adminService.previewPricing({ catalogItemId: item._id, benefitMode: mode, benefitValue: value });
        if (cancelled) return;
        setPreview(data.data); setError(''); onPreview(data.data, null);
      } catch (err) {
        if (cancelled) return;
        const message = err.response?.data?.message || 'Calcul impossible.';
        setPreview(null); setError(message); onPreview(null, message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, PREVIEW_DELAY_MS);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [item._id, mode, value]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = confirmed || preview;
  const legacy = !item.pricing?.benefitMode && item.sellingPrice != null;
  const blocked = item.pricing?.blockedReason;

  return (
    <div className="rounded-xl border border-gray-200 dark:border-white/10 p-4 space-y-3">
      <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">Tarification</p>

      {blocked && (
        <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 rounded-lg p-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          Produit dépublié par sécurité ({blocked}). Vérifiez le calcul ci-dessous puis republiez.
        </p>
      )}
      {legacy && !blocked && (
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Prix actuel (ancienne règle) : {formatMoney(item.sellingPrice)}. Choisissez un bénéfice pour appliquer la nouvelle règle.
        </p>
      )}

      {/* Bénéfice : seul champ saisi */}
      <div>
        <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">Bénéfice</label>
        <div className="flex gap-2">
          <div className="flex rounded-xl border border-gray-200 dark:border-white/15 overflow-hidden shrink-0" role="group" aria-label="Type de bénéfice">
            {[['fixed', 'GNF'], ['percent', '%']].map(([key, label]) => (
              <button key={key} type="button" aria-pressed={mode === key}
                onClick={() => onChange(key, '')}
                className={`px-3 text-sm font-medium transition ${mode === key ? 'bg-indigo-600 text-white' : 'bg-white dark:bg-slate-700 text-gray-600 dark:text-gray-300'}`}>
                {label}
              </button>
            ))}
          </div>
          <input
            type="number" inputMode="decimal" min="0" step={mode === 'percent' ? '0.01' : '1'}
            value={value}
            onChange={(e) => onChange(mode, e.target.value)}
            placeholder={mode === 'percent' ? 'Ex : 10' : 'Ex : 15000'}
            aria-invalid={Boolean(error)}
            className="flex-1 min-w-0 px-3 py-2.5 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-slate-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
          />
        </div>
        <p className="text-xs text-gray-400 mt-1">
          {mode === 'percent' ? 'Pourcentage du coût majoré.' : 'Montant ajouté au coût majoré.'} Le prix de vente suit automatiquement le prix du fournisseur.
        </p>
      </div>

      {/* Détail officiel (serveur) */}
      <div aria-live="polite" className="bg-gray-50 dark:bg-white/5 rounded-xl px-3 py-2 divide-y divide-gray-100 dark:divide-white/10">
        {loading && !shown && <p className="flex items-center gap-2 text-xs text-gray-400 py-2"><Loader2 className="w-3 h-3 animate-spin" /> Calcul…</p>}
        {!loading && !shown && !error && <p className="text-xs text-gray-400 py-2">Saisissez un bénéfice pour voir le calcul.</p>}
        {shown && (
          <>
            <div>
              <Row label="Prix fournisseur" value={formatMoney(shown.sourcePrice, shown.sourceCurrency)} />
              {shown.rateGnf != null && <Row label="Taux appliqué" value={`1 ${shown.sourceCurrency} = ${formatMoney(shown.rateGnf)}`} />}
              {shown.rateGnf != null && <Row label="Converti" value={formatMoney(shown.convertedGnf)} />}
              <Row label={`Majoration ${percentOfBps(shown.markupBps)} %`} hint={<Lock className="inline w-3 h-3" aria-label="non modifiable" />} value={`+ ${formatMoney(shown.markupGnf)}`} />
              <Row label="Coût majoré" value={formatMoney(shown.markedCostGnf)} strong />
            </div>
            <div>
              <Row label={`Bénéfice${shown.benefitMode === 'percent' ? ` (${shown.benefitValue / 100} %)` : ''}`} value={`+ ${formatMoney(shown.benefitGnf)}`} />
              <Row label="Prix de vente" hint={shown.priceStepGnf ? `(arrondi supérieur à ${formatMoney(shown.priceStepGnf)})` : null} value={formatMoney(shown.sellingPriceGnf)} strong />
              <Row label="Bénéfice estimé" value={formatMoney(shown.estimatedProfitGnf)} />
            </div>
            {confirmed && <p className="text-xs text-green-600 dark:text-green-400 py-1.5">Valeurs confirmées par le serveur.</p>}
          </>
        )}
      </div>

      {error && (
        <p className="flex items-center gap-1.5 text-sm text-red-600 dark:text-red-400" role="alert">
          <AlertTriangle className="w-4 h-4 shrink-0" />{error}
        </p>
      )}
    </div>
  );
}
