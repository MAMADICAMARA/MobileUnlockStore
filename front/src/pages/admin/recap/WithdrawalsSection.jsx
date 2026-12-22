// Retraits LengoPay : montant retiré, taux et frais réellement facturés (frais variables de GSMFacile).
// Fourchette des frais : paramètres financiers (ADR-002), contrôlée aussi par le serveur.
import { useState } from 'react';
import { Plus, Ban } from 'lucide-react';
import adminService from '../../../services/adminService';
import { Panel, Modal, Field } from './ui';
import { inputClass, primaryButton, ghostButton, formatGnf, formatDay, today } from './format';
import { percentOfBps } from '../../../utils/pricing';

function WithdrawalForm({ limits, onClose, onSaved }) {
  const [form, setForm] = useState({ date: today(), amountGnf: '', feeRatePercent: '', feeGnf: '', note: '' });
  const [error, setError] = useState('');
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const estimate = form.amountGnf && form.feeRatePercent ? Math.ceil((Number(form.amountGnf) * Number(form.feeRatePercent)) / 100) : null;
  const submit = async () => {
    try {
      await adminService.createWithdrawal(form);
      onSaved();
    } catch (err) {
      setError(err.message || 'Enregistrement impossible.');
    }
  };
  return (
    <Modal title="Enregistrer un retrait LengoPay" onClose={onClose}
      footer={<><button className={ghostButton} onClick={onClose}>Annuler</button><button className={primaryButton} onClick={submit} disabled={!form.amountGnf || (!form.feeGnf && !form.feeRatePercent)}>Enregistrer</button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date"><input className={inputClass} type="date" value={form.date} onChange={set('date')} /></Field>
        <Field label="Montant retiré (GNF)"><input className={inputClass} type="number" min="1" step="1" value={form.amountGnf} onChange={set('amountGnf')} /></Field>
        <Field label="Taux appliqué (%)" hint={limits ? `Entre ${percentOfBps(limits.withdrawalFeeMinBps)} et ${percentOfBps(limits.withdrawalFeeMaxBps)} %.` : 'Paramètres financiers non configurés.'}>
          <input className={inputClass} type="number" min={limits ? limits.withdrawalFeeMinBps / 100 : undefined} max={limits ? limits.withdrawalFeeMaxBps / 100 : undefined} step="0.01" value={form.feeRatePercent} onChange={set('feeRatePercent')} />
        </Field>
        <Field label="Frais réellement facturé (GNF)" hint={estimate !== null ? `Laissé vide : ${formatGnf(estimate)} (taux × montant).` : 'Le montant figurant sur le relevé LengoPay.'}>
          <input className={inputClass} type="number" min="0" step="1" value={form.feeGnf} onChange={set('feeGnf')} />
        </Field>
      </div>
      <Field label="Note (facultatif)"><input className={inputClass} value={form.note} onChange={set('note')} maxLength={500} /></Field>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    </Modal>
  );
}

export default function WithdrawalsSection({ rows, onChanged, limits }) {
  const [adding, setAdding] = useState(false);
  const cancel = async (w) => {
    const reason = window.prompt('Motif de l\'annulation de ce retrait :');
    if (!reason) return;
    try {
      await adminService.voidWithdrawal(w.id, { reason });
      onChanged();
    } catch (err) {
      window.alert(err.message || 'Annulation impossible.');
    }
  };
  return (
    <Panel id="recap-withdrawals" title="Retraits LengoPay" actions={<button className={primaryButton} onClick={() => setAdding(true)}><Plus className="w-4 h-4" />Ajouter</button>}>
      {rows.length === 0 ? <p className="text-sm text-slate-400">Aucun retrait sur la période.</p> : (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-slate-500 border-b border-white/10"><th className="py-2 pr-3 font-medium">Date</th><th className="py-2 pr-3 font-medium text-right">Montant</th><th className="py-2 pr-3 font-medium text-right">Taux</th><th className="py-2 pr-3 font-medium text-right">Frais</th><th className="py-2 sr-only">Actions</th></tr></thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.id} className="border-b border-white/5">
                <td className="py-2 pr-3 text-slate-300">{formatDay(w.date)}</td>
                <td className="py-2 pr-3 text-right tabular-nums text-slate-300">{formatGnf(w.amountGnf)}</td>
                <td className="py-2 pr-3 text-right tabular-nums text-slate-400">{w.feeRateBps != null ? `${(w.feeRateBps / 100).toLocaleString('fr-FR')} %` : '—'}</td>
                <td className="py-2 pr-3 text-right tabular-nums text-amber-300">{formatGnf(w.feeGnf)}</td>
                <td className="py-2 text-right"><button aria-label="Annuler ce retrait" className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-white/10" onClick={() => cancel(w)}><Ban className="w-4 h-4" /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {adding && <WithdrawalForm limits={limits} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); onChanged(); }} />}
    </Panel>
  );
}
