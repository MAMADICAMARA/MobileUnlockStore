// src/pages/admin/AdminRecapPage.jsx
// Récapitulatif financier : bénéfices réellement générés, charges de GSMFacile et commandes nécessaires pour
// les couvrir. Tous les chiffres sont calculés par le serveur (route admin protégée) ; cette page les affiche.
import { useCallback, useEffect, useState } from 'react';
import { Calculator, RefreshCw, AlertTriangle, Info, TrendingUp, ShoppingBag, Wallet, Target, Receipt, Scale, ListChecks } from 'lucide-react';
import adminService from '../../services/adminService';
import useFinanceStatus from '../../hooks/useFinanceStatus';
import { Panel, Tile } from './recap/ui';
import { inputClass, ghostButton, formatGnf, formatDay } from './recap/format';
import RecapCharts from './recap/RecapCharts';
import ExpensesSection from './recap/ExpensesSection';
import WithdrawalsSection from './recap/WithdrawalsSection';

const PRESETS = [
  ['month', 'Mois en cours'], ['prev_month', 'Mois précédent'], ['30d', '30 derniers jours'], ['year', 'Année en cours'], ['custom', 'Personnalisée'],
];
const GRANULARITIES = [['', 'Auto'], ['day', 'Jour'], ['week', 'Semaine'], ['month', 'Mois']];
const ALERT_LABELS = { loss: 'Vendue à perte', over_marked_cost: 'Coût > coût majoré', unknown_currency: 'Devise inconnue' };

const percent = (bps) => (bps === null || bps === undefined ? '—' : `${(bps / 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`);

function BreakdownTable({ title, rows, id }) {
  return (
    <Panel id={id} title={title}>
      {rows.length === 0 ? <p className="text-sm text-slate-400">Aucune commande avec données financières sur la période.</p> : (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-slate-500 border-b border-white/10"><th className="py-2 pr-3 font-medium">Nom</th><th className="py-2 pr-3 font-medium text-right">Cmd</th><th className="py-2 pr-3 font-medium text-right">CA</th><th className="py-2 font-medium text-right">Brut</th></tr></thead>
          <tbody>
            {rows.slice(0, 10).map((r) => (
              <tr key={r.key} className="border-b border-white/5">
                <td className="py-2 pr-3 text-slate-300 truncate max-w-[12rem]">{r.label}</td>
                <td className="py-2 pr-3 text-right tabular-nums text-slate-400">{r.orders}</td>
                <td className="py-2 pr-3 text-right tabular-nums text-slate-300">{formatGnf(r.revenueGnf)}</td>
                <td className={`py-2 text-right tabular-nums ${r.grossGnf < 0 ? 'text-red-400' : 'text-emerald-400'}`}>{formatGnf(r.grossGnf)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

export default function AdminRecapPage() {
  const [query, setQuery] = useState({ preset: 'month', from: '', to: '', granularity: '' });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { settings: finance } = useFinanceStatus();

  const load = useCallback(async () => {
    if (query.preset === 'custom' && (!query.from || !query.to)) return;
    setLoading(true);
    setError('');
    try {
      const params = { preset: query.preset, ...(query.granularity ? { granularity: query.granularity } : {}), ...(query.preset === 'custom' ? { from: query.from, to: query.to } : {}) };
      const { data: body } = await adminService.getRecap(params);
      setData(body.data);
    } catch (err) {
      setError(err.message || 'Impossible de charger le récapitulatif.');
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => { load(); }, [load]);

  const c = data?.cards;
  const coverage = c?.coverage;

  return (
    <div className="min-h-screen bg-slate-950 p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* En-tête et filtres */}
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-emerald-500/20 to-cyan-600/20 border border-white/10">
              <Calculator className="h-5 w-5 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">Récapitulatif</h1>
              <p className="text-sm text-slate-400">{data ? `Du ${formatDay(data.period.from)} au ${formatDay(data.period.to)}` : 'Bénéfices, charges et objectif de couverture'}</p>
            </div>
          </div>
          <button onClick={load} className={ghostButton}><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Actualiser</button>
        </div>

        <div className="flex flex-wrap items-end gap-2" role="group" aria-label="Période">
          {PRESETS.map(([key, label]) => (
            <button key={key} aria-pressed={query.preset === key} onClick={() => setQuery((q) => ({ ...q, preset: key }))}
              className={`px-3 py-2 rounded-lg text-sm border transition-colors ${query.preset === key ? 'bg-cyan-600 border-cyan-500 text-white' : 'bg-white/5 border-white/10 text-slate-300 hover:border-cyan-500/50'}`}>
              {label}
            </button>
          ))}
          {query.preset === 'custom' && (
            <>
              <label className="text-xs text-slate-400">Du<input type="date" className={`${inputClass} mt-1`} value={query.from} onChange={(e) => setQuery((q) => ({ ...q, from: e.target.value }))} /></label>
              <label className="text-xs text-slate-400">Au<input type="date" className={`${inputClass} mt-1`} value={query.to} onChange={(e) => setQuery((q) => ({ ...q, to: e.target.value }))} /></label>
            </>
          )}
          <label className="text-xs text-slate-400 ml-auto">Regrouper par
            <select className={`${inputClass} mt-1`} value={query.granularity} onChange={(e) => setQuery((q) => ({ ...q, granularity: e.target.value }))}>
              {GRANULARITIES.map(([k, v]) => <option key={k} value={k} className="bg-slate-900">{v}</option>)}
            </select>
          </label>
        </div>

        {error && <div role="alert" className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm">{error}</div>}

        {loading && !data ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">{[...Array(7)].map((_, i) => <div key={i} className="h-28 bg-white/5 rounded-2xl animate-pulse border border-white/10" />)}</div>
        ) : data && (
          <>
            {/* Cartes synthétiques (§9) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
              <Tile icon={Wallet} label="CA encaissé" value={formatGnf(c.revenueGnf)} sub={data.incomplete.orders ? `dont ${formatGnf(data.incomplete.revenueGnf)} sans données de coût` : 'Commandes terminées et payées'} />
              <Tile icon={ShoppingBag} label="Commandes terminées" value={c.completedOrders.toLocaleString('fr-FR')} sub={`${c.reliableOrders} avec données financières`} />
              <Tile icon={TrendingUp} label="Bénéfice brut" value={formatGnf(c.grossGnf)} tone={c.grossGnf < 0 ? 'bad' : 'good'}
                sub={<>Base : <strong className="text-slate-400">coût fournisseur majoré</strong> (majoration figée sur chaque commande){c.actual.orders > 0 && <><br />Coût réel connu ({c.actual.orders}) : {formatGnf(c.actual.grossGnf)}</>}</>} />
              <Tile icon={Scale} label="Bénéfice net estimé" value={formatGnf(c.netGnf)} tone={c.netGnf < 0 ? 'bad' : 'good'} sub="Brut − frais variables − charges" />
              <Tile icon={Receipt} label="Charges de la période" value={formatGnf(c.chargesGnf)}
                sub={<>Fixes {formatGnf(c.fixedGnf)} · ponctuelles {formatGnf(c.oneOffGnf)}{c.oneOffPlannedGnf > 0 && ` (dont prévues ${formatGnf(c.oneOffPlannedGnf)})`}<br />Frais variables {formatGnf(c.variableGnf)}</>} />
              <Tile icon={Target} label="Objectif de couverture" value={coverage.computable ? percent(coverage.ratioBps) : '—'} tone={coverage.ratioBps >= 10_000 ? 'good' : 'warn'}
                sub={coverage.computable ? (coverage.estimatedOrders ? `${coverage.estimatedOrders} commandes estimées · contribution moyenne ${formatGnf(coverage.averageContribution)}` : coverage.message) : coverage.message} />
              <Tile icon={ListChecks} label="Commandes restantes" value={coverage.computable ? coverage.remainingOrders.toLocaleString('fr-FR') : '—'}
                tone={coverage.computable && coverage.remainingOrders === 0 ? 'good' : 'neutral'} sub={coverage.computable ? (coverage.remainingOrders === 0 ? 'Charges couvertes' : 'pour couvrir les charges de la période') : 'Objectif non calculable'} />
            </div>

            {/* Avertissements de fiabilité */}
            {data.incomplete.orders > 0 && (
              <p className="flex items-start gap-2 text-sm text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl p-3">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                {data.incomplete.orders} commande(s) terminée(s) n'ont pas de données financières (passées avant la nouvelle tarification ou service manuel) : comptées dans le CA, exclues du bénéfice et de l'objectif.
              </p>
            )}
            {c.actual.alerts > 0 && (
              <p className="flex items-start gap-2 text-sm text-red-300 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{c.actual.alerts} commande(s) facturée(s) par le fournisseur au-dessus du coût majoré : voir le tableau des commandes.
              </p>
            )}
            <details className="bg-white/5 border border-white/10 rounded-xl p-3 text-sm text-slate-400">
              <summary className="cursor-pointer text-slate-300 flex items-center gap-2"><Info className="w-4 h-4" />Règles de calcul (identiques dans les cartes, tableaux et graphiques)</summary>
              <ul className="mt-2 space-y-1 list-disc pl-5">{data.rules.map((rule) => <li key={rule}>{rule}</li>)}</ul>
            </details>

            <RecapCharts series={data.series} granularity={data.period.granularity} />

            <div className="grid lg:grid-cols-3 gap-5">
              <div className="lg:col-span-2"><ExpensesSection rows={data.expenses} onChanged={load} limits={finance} /></div>
              <Panel id="recap-activation" title="Suivi des activations">
                {data.activations.length === 0 ? <p className="text-sm text-slate-400">Aucune activation enregistrée (charge de catégorie « Activation »).</p> : data.activations.map((a) => (
                  <div key={a.id} className="space-y-1.5 text-sm">
                    <p className="text-slate-200 font-medium">{a.label}</p>
                    <p className="text-slate-400">{a.status === 'paid' ? 'Payée' : 'Prévue'} le {formatDay(a.date)} · {formatGnf(a.amountGnf)}</p>
                    {a.amortizationMonths ? (
                      <>
                        <p className="text-slate-400">Récupération sur {a.amortizationMonths} mois : {formatGnf(a.monthlyProvisionGnf)} / mois</p>
                        <div className="h-2 bg-white/5 rounded-full overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={a.amountGnf} aria-valuenow={a.provisionedGnf}>
                          <div className="h-2 bg-emerald-500" style={{ width: `${Math.min(100, (a.provisionedGnf / a.amountGnf) * 100)}%` }} />
                        </div>
                        <p className="text-xs text-slate-500">Provisionné à ce jour {formatGnf(a.provisionedGnf)} · reste {formatGnf(a.remainingGnf)}</p>
                      </>
                    ) : <p className="text-xs text-slate-500">Comptée en une fois à sa date ({formatGnf(a.inPeriodGnf)} sur cette période).</p>}
                  </div>
                ))}
              </Panel>
            </div>

            <div className="grid lg:grid-cols-3 gap-5">
              <WithdrawalsSection rows={data.withdrawals} onChanged={load} limits={finance} />
              <BreakdownTable id="recap-providers" title="Par fournisseur" rows={data.byProvider} />
              <BreakdownTable id="recap-services" title="Par service" rows={data.byService} />
            </div>

            <Panel id="recap-orders" title={`Commandes intégrées au calcul (${data.orders.list.length}${data.orders.total > data.orders.list.length ? ` sur ${data.orders.total}` : ''})`}>
              {data.orders.list.length === 0 ? <p className="text-sm text-slate-400">Aucune commande terminée sur la période.</p> : (
                <div className="overflow-x-auto -mx-5 px-5 max-h-[28rem] overflow-y-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-slate-900">
                      <tr className="text-left text-xs text-slate-500 border-b border-white/10">
                        <th className="py-2 pr-3 font-medium">Terminée le</th><th className="py-2 pr-3 font-medium">Produit</th><th className="py-2 pr-3 font-medium">Fournisseur</th>
                        <th className="py-2 pr-3 font-medium text-right">Payé</th><th className="py-2 pr-3 font-medium text-right">Coût majoré</th><th className="py-2 pr-3 font-medium text-right">Coût réel</th><th className="py-2 font-medium text-right">Brut</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.orders.list.map((o) => (
                        <tr key={o.id} className={`border-b border-white/5 ${o.complete ? '' : 'opacity-60'}`}>
                          <td className="py-2 pr-3 text-slate-400 whitespace-nowrap">{formatDay(o.completedAt)}</td>
                          <td className="py-2 pr-3 text-slate-300 max-w-[16rem] truncate" title={o.transactionId}>{o.name}{o.quantity > 1 && ` ×${o.quantity}`}</td>
                          <td className="py-2 pr-3 text-slate-400">{o.provider || '—'}</td>
                          <td className="py-2 pr-3 text-right tabular-nums text-slate-300">{formatGnf(o.amountGnf)}</td>
                          <td className="py-2 pr-3 text-right tabular-nums text-slate-400">{o.complete ? formatGnf(o.markedCostGnf) : 'sans données'}</td>
                          <td className="py-2 pr-3 text-right tabular-nums text-slate-400">{formatGnf(o.actualCostGnf)}{o.alert && <span className="block text-xs text-red-400">{ALERT_LABELS[o.alert]}</span>}</td>
                          <td className={`py-2 text-right tabular-nums ${o.grossGnf === null ? 'text-slate-500' : o.grossGnf < 0 ? 'text-red-400' : 'text-emerald-400'}`}>{formatGnf(o.grossGnf)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </>
        )}
      </div>
    </div>
  );
}
