// src/pages/admin/AdminFinanceSettingsPage.jsx
// Paramètres financiers (ADR-002) : liste de contrôle de mise en service, paramètres versionnés, taux de
// conversion et recalcul des prix. Aucune valeur métier n'est fournie par l'application : tout est saisi ici.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { SlidersHorizontal, CheckCircle2, Circle, RefreshCw } from 'lucide-react';
import adminService from '../../services/adminService';
import useFinanceStatus, { notifyFinanceChanged } from '../../hooks/useFinanceStatus';
import { Panel } from './recap/ui';
import { primaryButton } from './recap/format';
import SettingsPanel from './finance/SettingsPanel';
import RatesPanel from './finance/RatesPanel';

function RepricePanel({ status }) {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const run = async () => {
    setRunning(true);
    setResult(null);
    try {
      const { data } = await adminService.repriceCatalog();
      setResult({ ok: true, text: `${data.data.repriced} prix recalculé(s), ${data.data.blocked} produit(s) dépublié(s) par sécurité, ${data.data.unchanged} inchangé(s), ${data.data.skipped} laissé(s) à la synchronisation en cours.` });
      notifyFinanceChanged();
    } catch (err) {
      setResult({ ok: false, text: err.message || 'Recalcul impossible.' });
    } finally {
      setRunning(false);
    }
  };
  return (
    <Panel id="finance-reprice" title="Recalcul des prix">
      <p className="text-sm text-slate-400 mb-3">
        Applique les paramètres et les taux en vigueur à tous les produits publiés ou déjà tarifés. Un produit dont le prix ne peut pas être
        calculé, ou un ancien produit vendu sous son coût majoré, est dépublié et signalé.
        {Number.isInteger(status?.pendingReprice) && status.pendingReprice > 0 && <strong className="text-amber-300"> {status.pendingReprice} produit(s) publié(s) en attente.</strong>}
      </p>
      <button className={primaryButton} onClick={run} disabled={running || !status?.salesOpen}>
        <RefreshCw className={`w-4 h-4 ${running ? 'animate-spin' : ''}`} />{running ? 'Recalcul…' : 'Recalculer les prix'}
      </button>
      {result && <p role="status" className={`mt-3 text-sm ${result.ok ? 'text-emerald-300' : 'text-red-300'}`}>{result.text}</p>}
    </Panel>
  );
}

export default function AdminFinanceSettingsPage() {
  const { status, error } = useFinanceStatus();

  return (
    <div className="min-h-screen bg-slate-950 p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-amber-500/20 to-emerald-600/20 border border-white/10">
            <SlidersHorizontal className="h-5 w-5 text-amber-300" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Paramètres financiers</h1>
            <p className="text-sm text-slate-400">Majoration, arrondi, taux, synchronisation et seuils de sécurité : chaque valeur est saisie, versionnée et tracée.</p>
          </div>
        </div>

        {error && <div role="alert" className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm">{error}</div>}

        {status && (
          <Panel id="finance-checklist" title={status.ready ? 'Mise en service terminée' : 'Mise en service : étapes à suivre dans l\'ordre'}>
            <ol className="space-y-2">
              {status.steps.map((step, i) => (
                <li key={step.key} className="flex items-center gap-2 text-sm">
                  {step.done ? <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> : <Circle className="w-4 h-4 text-slate-500 shrink-0" />}
                  <span className={step.done ? 'text-slate-400' : 'text-white'}>{i + 1}. {step.label}</span>
                  {step.key === 'twoFactor' && !step.done && <Link to="/admin/profile" className="text-xs text-cyan-400 underline">Activer</Link>}
                </li>
              ))}
            </ol>
          </Panel>
        )}

        <SettingsPanel />
        <div className="grid lg:grid-cols-2 gap-5">
          <RatesPanel configured={Boolean(status?.salesOpen)} />
          <RepricePanel status={status} />
        </div>
      </div>
    </div>
  );
}
