// Taux de conversion vers le GNF : taux en vigueur, saisie (double authentification), historique.
// Aucun taux n'est fourni par l'application : une devise sans taux saisi n'est pas vendable (ADR-002).
import { useEffect, useState } from 'react';
import { Plus, ShieldCheck } from 'lucide-react';
import adminService from '../../../services/adminService';
import { notifyFinanceChanged, onFinanceChanged } from '../../../hooks/useFinanceStatus';
import { Panel, Modal, Field } from '../recap/ui';
import { inputClass, primaryButton, ghostButton, formatGnf } from '../recap/format';
import { percentOfBps, isSecondFactorRefusal } from '../../../utils/pricing';

const dateTime = (value) => (value ? new Date(value).toLocaleString('fr-FR') : '—');

function RateDialog({ currency, current, limits, onClose, onSaved }) {
  const [rate, setRate] = useState('');
  const [note, setNote] = useState('');
  const [code, setCode] = useState('');
  const [largeChange, setLargeChange] = useState(null); // message du serveur à confirmer
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const valid = /^\d+$/.test(rate.trim()) && Number.isSafeInteger(Number(rate));

  const submit = async (confirmLargeChange = false) => {
    setSaving(true);
    setError('');
    try {
      const { data } = await adminService.addExchangeRate({ currency, rateGnf: Number(rate), note, code, confirmLargeChange });
      notifyFinanceChanged();
      onSaved(data.success === false ? data.message : null);
    } catch (err) {
      if (err.code === 'LARGE_CHANGE') setLargeChange(err.message);
      else setError(err.message || 'Enregistrement impossible.');
      if (isSecondFactorRefusal(err)) setCode(''); // un code ne sert qu'une fois : saisir le suivant
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={`Nouveau taux ${currency} → GNF`} onClose={onClose}
      footer={<>
        <button className={ghostButton} onClick={onClose}>Annuler</button>
        {largeChange
          ? <button className={`${primaryButton} !bg-amber-600 hover:!bg-amber-500`} onClick={() => submit(true)} disabled={saving || !/^\d{6}$/.test(code)}>Je confirme ce changement</button>
          : <button className={primaryButton} onClick={() => submit(false)} disabled={saving || !valid || !/^\d{6}$/.test(code)}><ShieldCheck className="w-4 h-4" />{saving ? 'Enregistrement…' : 'Enregistrer'}</button>}
      </>}>
      <p className="text-sm text-slate-400">Taux en vigueur : {current ? `1 ${currency} = ${formatGnf(current.rateGnf)}` : 'aucun'}</p>
      <Field label={`Valeur de 1 ${currency} en GNF`}
        hint={limits ? `Nombre entier entre ${formatGnf(limits.rateMinGnf)} et ${formatGnf(limits.rateMaxGnf)} ; au-delà de ${percentOfBps(limits.rateMaxStepBps)} % de variation, une confirmation est demandée.` : null}>
        <input className={inputClass} inputMode="numeric" value={rate} onChange={(e) => { setRate(e.target.value); setLargeChange(null); }} />
      </Field>
      <Field label="Source ou note (facultatif)"><input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></Field>
      <Field label="Code de double authentification">
        <input className={inputClass} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" />
      </Field>
      <p className="text-xs text-slate-500">Les prix de vente de tout le catalogue sont recalculés aussitôt après l'enregistrement.</p>
      {largeChange && <p role="alert" className="text-sm text-amber-300">{largeChange}</p>}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    </Modal>
  );
}

export default function RatesPanel({ configured }) {
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState(null);

  const load = async () => {
    try {
      const { data: body } = await adminService.getExchangeRates();
      setData(body.data);
    } catch (err) {
      setMessage({ tone: 'bad', text: err.message || 'Taux indisponibles.' });
    }
  };
  // Bornes et seuil du taux : relus à chaque changement financier (paramètres enregistrés depuis l'ouverture).
  useEffect(() => { load(); return onFinanceChanged(load); }, []);

  const saved = async (warning) => {
    setEditing(null);
    await load();
    setMessage(warning ? { tone: 'warn', text: warning } : { tone: 'good', text: 'Taux enregistré ; prix recalculés.' });
  };

  return (
    <Panel id="finance-rates" title="Taux de conversion">
      {!configured && <p className="text-sm text-slate-400 mb-3">Enregistrez d'abord les paramètres financiers : ils fixent les bornes acceptées pour un taux.</p>}
      <div className="grid sm:grid-cols-2 gap-3">
        {(data?.currencies || []).map((currency) => {
          const current = data.current[currency];
          return (
            <div key={currency} className={`rounded-xl border p-4 ${current ? 'border-white/10 bg-white/5' : 'border-red-500/30 bg-red-500/10'}`}>
              <p className="text-xs text-slate-400">1 {currency}</p>
              <p className={`text-xl font-bold tabular-nums ${current ? 'text-white' : 'text-red-300'}`}>{current ? formatGnf(current.rateGnf) : 'Non saisi'}</p>
              <p className="text-xs text-slate-500 mb-2">{current ? `depuis le ${dateTime(current.effectiveFrom)}` : `Produits en ${currency} non vendables`}</p>
              <button className={ghostButton} onClick={() => setEditing(currency)} disabled={!configured}><Plus className="w-4 h-4" />Nouveau taux</button>
            </div>
          );
        })}
      </div>
      {message && <p className={`mt-3 text-sm ${message.tone === 'good' ? 'text-emerald-300' : message.tone === 'warn' ? 'text-amber-300' : 'text-red-300'}`} role="status">{message.text}</p>}
      {data?.history?.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-slate-300">Historique des taux ({data.history.length})</summary>
          <table className="mt-2 w-full text-sm">
            <thead><tr className="text-left text-xs text-slate-500 border-b border-white/10"><th className="py-1.5 pr-2 font-medium">Date</th><th className="py-1.5 pr-2 font-medium">Devise</th><th className="py-1.5 pr-2 font-medium text-right">Taux</th><th className="py-1.5 pr-2 font-medium">Par</th><th className="py-1.5 font-medium">Note</th></tr></thead>
            <tbody>
              {data.history.map((r) => (
                <tr key={r._id} className="border-b border-white/5">
                  <td className="py-1.5 pr-2 text-slate-400 whitespace-nowrap">{dateTime(r.effectiveFrom)}</td>
                  <td className="py-1.5 pr-2 text-slate-300">{r.currency}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums text-slate-200">{formatGnf(r.rateGnf)}</td>
                  <td className="py-1.5 pr-2 text-slate-400">{r.createdBy?.name || '—'}</td>
                  <td className="py-1.5 text-slate-500 truncate max-w-[16rem]">{r.note || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      {editing && <RateDialog currency={editing} current={data.current[editing]} limits={data.limits} onClose={() => setEditing(null)} onSaved={saved} />}
    </Panel>
  );
}
