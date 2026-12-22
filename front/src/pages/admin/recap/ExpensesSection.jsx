// Charges de GSMFacile : tableau de la période, ajout, correction, désactivation (jamais de suppression).
// Aucune charge ni aucun montant n'est fourni par le code (ADR-002) : les modèles de préremplissage sont
// saisis par l'admin et enregistrés en base ; les limites d'amortissement viennent des paramètres financiers.
import { useEffect, useState } from 'react';
import { Plus, Pencil, Power, History, BookmarkPlus, X } from 'lucide-react';
import adminService from '../../../services/adminService';
import { Panel, Modal, Field } from './ui';
import {
  inputClass, primaryButton, ghostButton, formatGnf, formatDay, today, KIND_LABELS, FREQUENCY_LABELS, CATEGORY_LABELS, STATUS_LABELS,
} from './format';

// Formulaire vide : aucun montant, aucune devise ni catégorie choisis à la place de l'admin.
const EMPTY = { label: '', category: '', kind: 'recurring', amount: '', currency: '', frequency: '', startDate: today(), endDate: '', status: 'planned', amortize: false, amortizationMonths: '', note: '' };

const fromExpense = (e) => ({
  label: e.label, category: e.category, kind: e.kind, amount: String(e.amount), currency: e.currency, frequency: e.frequency || '',
  startDate: String(e.startDate).slice(0, 10), endDate: e.endDate ? String(e.endDate).slice(0, 10) : '', status: e.status === 'cancelled' ? 'planned' : e.status,
  amortize: Boolean(e.amortizationMonths), amortizationMonths: e.amortizationMonths ? String(e.amortizationMonths) : '', note: e.note || '',
});

/** Modèle enregistré → champs du formulaire (la date reste celle du formulaire). */
const fromTemplate = (t, startDate) => ({
  ...EMPTY, label: t.label, category: t.category, kind: t.kind, amount: String(t.amount), currency: t.currency, frequency: t.frequency || '',
  status: t.status || 'planned', amortize: Boolean(t.amortizationMonths), amortizationMonths: t.amortizationMonths ? String(t.amortizationMonths) : '', note: t.note || '', startDate,
});

function templatePayload(form) {
  const payload = { label: form.label, category: form.category, kind: form.kind, amount: form.amount, currency: form.currency, note: form.note };
  if (form.kind === 'recurring') payload.frequency = form.frequency;
  else payload.status = form.status;
  if (form.kind === 'one_off' && form.amortize) payload.amortizationMonths = Number(form.amortizationMonths);
  return payload;
}

function toPayload(form) {
  const payload = { label: form.label, category: form.category, kind: form.kind, amount: form.amount, currency: form.currency, startDate: form.startDate, note: form.note };
  if (form.kind === 'recurring') Object.assign(payload, { frequency: form.frequency, endDate: form.endDate || null });
  else payload.status = form.status;
  if (form.kind === 'one_off') payload.amortizationMonths = form.amortize ? Number(form.amortizationMonths) : null;
  return payload;
}

function ExpenseForm({ initial, editing, templates, limits, onTemplatesChanged, onClose, onSaved }) {
  const [form, setForm] = useState(initial);
  const [templateNote, setTemplateNote] = useState(null); // { ok, text }
  const [reason, setReason] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState(today());
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const amountChanged = editing && (form.amount !== String(editing.amount) || form.currency !== editing.currency || form.frequency !== (editing.frequency || 'monthly'));

  const saveTemplate = async () => {
    setTemplateNote(null);
    try {
      await adminService.createExpenseTemplate(templatePayload(form));
      setTemplateNote({ ok: true, text: 'Modèle enregistré.' });
      onTemplatesChanged();
    } catch (err) {
      setTemplateNote({ ok: false, text: err.message || 'Modèle non enregistré.' });
    }
  };
  const removeTemplate = async (t) => {
    if (!window.confirm(`Retirer le modèle « ${t.label} » ? Il reste dans l'historique.`)) return;
    try {
      await adminService.deactivateExpenseTemplate(t._id);
      onTemplatesChanged();
    } catch (err) {
      setTemplateNote({ ok: false, text: err.message || 'Action impossible.' });
    }
  };

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      if (editing) await adminService.updateExpense(editing.id || editing._id, { ...toPayload(form), reason, ...(editing.kind === 'recurring' && amountChanged ? { effectiveFrom } : {}) });
      else await adminService.createExpense(toPayload(form));
      onSaved();
    } catch (err) {
      setError(err.message || 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={editing ? 'Modifier la charge' : 'Ajouter une charge'} onClose={onClose}
      footer={<>
        {!editing && <button className={`${ghostButton} mr-auto`} onClick={saveTemplate} disabled={!form.label || !form.amount || !form.category || !form.currency}><BookmarkPlus className="w-4 h-4" />Enregistrer comme modèle</button>}
        <button className={ghostButton} onClick={onClose}>Annuler</button>
        <button className={primaryButton} onClick={submit} disabled={saving || !form.label || !form.amount || !form.category || !form.currency || (form.kind === 'recurring' && !form.frequency)}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button>
      </>}>
      {!editing && templates.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Modèles de charges">
          {templates.map((t) => (
            <span key={t._id} className="inline-flex items-center rounded-lg border border-white/10 bg-white/5 text-xs">
              <button type="button" className="px-2.5 py-1.5 text-slate-200 hover:text-white" onClick={() => setForm(fromTemplate(t, form.startDate))}>{t.label}</button>
              <button type="button" aria-label={`Retirer le modèle ${t.label}`} className="px-1.5 py-1.5 text-slate-500 hover:text-red-400 border-l border-white/10" onClick={() => removeTemplate(t)}><X className="w-3 h-3" /></button>
            </span>
          ))}
        </div>
      )}
      {templateNote && <p role="status" className={`text-xs ${templateNote.ok ? 'text-emerald-400' : 'text-red-400'}`}>{templateNote.text}</p>}
      <Field label="Libellé"><input className={inputClass} value={form.label} onChange={set('label')} maxLength={120} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Type">
          <select className={inputClass} value={form.kind} onChange={set('kind')} disabled={Boolean(editing)}>
            {Object.entries(KIND_LABELS).map(([k, v]) => <option key={k} value={k} className="bg-slate-900">{v}</option>)}
          </select>
        </Field>
        <Field label="Catégorie">
          <select className={inputClass} value={form.category} onChange={set('category')}>
            <option value="" className="bg-slate-900">Choisir…</option>
            {Object.entries(CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k} className="bg-slate-900">{v}</option>)}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className="col-span-2"><Field label="Montant"><input className={inputClass} type="number" min="0" step="any" inputMode="decimal" value={form.amount} onChange={set('amount')} /></Field></div>
        <Field label="Devise">
          <select className={inputClass} value={form.currency} onChange={set('currency')}>
            <option value="" className="bg-slate-900">Choisir…</option>
            {['GNF', 'USD', 'USDT'].map((c) => <option key={c} value={c} className="bg-slate-900">{c}</option>)}
          </select>
        </Field>
      </div>
      {form.currency && form.currency !== 'GNF' && <p className="text-xs text-slate-500">Converti en GNF au taux du jour, puis figé : un changement de taux ne modifie pas les rapports passés.</p>}
      {form.kind === 'recurring' ? (
        <div className="grid grid-cols-3 gap-3">
          <Field label="Fréquence">
            <select className={inputClass} value={form.frequency} onChange={set('frequency')}>
              <option value="" className="bg-slate-900">Choisir…</option>
              {Object.entries(FREQUENCY_LABELS).map(([k, v]) => <option key={k} value={k} className="bg-slate-900">{v}</option>)}
            </select>
          </Field>
          <Field label="Début"><input className={inputClass} type="date" value={form.startDate} onChange={set('startDate')} disabled={Boolean(editing)} /></Field>
          <Field label="Fin (facultatif)"><input className={inputClass} type="date" value={form.endDate} onChange={set('endDate')} /></Field>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field label={form.status === 'paid' ? 'Date de paiement' : 'Date prévue'}><input className={inputClass} type="date" value={form.startDate} onChange={set('startDate')} /></Field>
          <Field label="Statut">
            <select className={inputClass} value={form.status} onChange={set('status')}>
              <option value="planned" className="bg-slate-900">Prévue</option>
              <option value="paid" className="bg-slate-900">Payée</option>
            </select>
          </Field>
        </div>
      )}
      {form.kind === 'one_off' && (
        <div className="rounded-lg border border-white/10 p-3 space-y-2">
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={form.amortize} onChange={set('amortize')} className="accent-cyan-500" />
            Répartir sur plusieurs mois (récupération progressive)
          </label>
          {form.amortize && (
            <Field label="Nombre de mois"
              hint={[
                limits ? `Entre ${limits.amortizationMinMonths} et ${limits.amortizationMaxMonths} mois.` : 'Paramètres financiers non configurés : amortissement impossible.',
                form.amount && Number(form.amortizationMonths) > 0 ? `≈ ${formatGnf(Math.round(Number(form.amount) / Number(form.amortizationMonths)))} par mois${form.currency && form.currency !== 'GNF' ? ` (en ${form.currency})` : ''}. Le montant entier n'est alors jamais compté en plus.` : '',
              ].filter(Boolean).join(' ')}>
              <input className={inputClass} type="number" min={limits?.amortizationMinMonths} max={limits?.amortizationMaxMonths} step="1" value={form.amortizationMonths} onChange={set('amortizationMonths')} />
            </Field>
          )}
        </div>
      )}
      <Field label="Note (facultatif)"><input className={inputClass} value={form.note} onChange={set('note')} maxLength={500} /></Field>
      {editing && editing.kind === 'recurring' && amountChanged && (
        <Field label="Nouveau montant applicable à partir du" hint="Les périodes précédentes gardent l'ancien montant (nouvelle version de la charge).">
          <input className={inputClass} type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
        </Field>
      )}
      {editing && <Field label="Motif de la modification" hint="Conservé dans l'historique avec la valeur avant / après."><input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></Field>}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    </Modal>
  );
}

function DeactivateDialog({ expense, onClose, onSaved }) {
  const recurring = expense.kind === 'recurring';
  const [endDate, setEndDate] = useState(today());
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const submit = async () => {
    try {
      await adminService.deactivateExpense(expense.id || expense._id, { reason, ...(recurring ? { endDate } : {}) });
      onSaved();
    } catch (err) {
      setError(err.message || 'Action impossible.');
    }
  };
  return (
    <Modal title={recurring ? 'Désactiver la charge' : 'Annuler la charge'} onClose={onClose}
      footer={<><button className={ghostButton} onClick={onClose}>Retour</button><button className={`${primaryButton} !bg-red-600 hover:!bg-red-500`} onClick={submit}>{recurring ? 'Désactiver' : 'Annuler la charge'}</button></>}>
      <p className="text-sm text-slate-300">« {expense.label} »</p>
      {recurring
        ? <Field label="Ne plus compter à partir du" hint="Les périodes passées restent inchangées."><input className={inputClass} type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></Field>
        : <p className="text-xs text-slate-500">La charge reste visible dans l'historique mais n'est plus comptée.</p>}
      <Field label={recurring ? 'Motif (facultatif)' : 'Motif'}><input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></Field>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    </Modal>
  );
}

export default function ExpensesSection({ rows, onChanged, limits }) {
  const [form, setForm] = useState(null);           // { initial, editing }
  const [templates, setTemplates] = useState([]);
  const loadTemplates = async () => {
    try {
      const { data } = await adminService.getExpenseTemplates();
      setTemplates(data.data);
    } catch {
      setTemplates([]);
    }
  };
  useEffect(() => { loadTemplates(); }, []);
  const [closing, setClosing] = useState(null);
  const [all, setAll] = useState(null);             // historique complet (toutes périodes)
  const shown = all || rows;
  const done = () => { setForm(null); setClosing(null); setAll(null); onChanged(); };

  const toggleAll = async () => {
    if (all) { setAll(null); return; }
    const { data } = await adminService.getExpenses();
    setAll(data.data.map((e) => ({ ...e, id: e._id, allocatedGnf: null, active: e.status !== 'cancelled' && (!e.endDate || new Date(e.endDate) > new Date()) })));
  };

  return (
    <Panel id="recap-charges" title="Charges"
      actions={(
        <div className="flex gap-2">
          <button className={ghostButton} onClick={toggleAll}><History className="w-4 h-4" />{all ? 'Charges de la période' : 'Historique complet'}</button>
          <button className={primaryButton} onClick={() => setForm({ initial: EMPTY, editing: null })}><Plus className="w-4 h-4" />Ajouter</button>
        </div>
      )}>
      {shown.length === 0 ? (
        <p className="text-sm text-slate-400">Aucune charge enregistrée. Ajoutez vos charges (hébergement, abonnements, activations) pour calculer l'objectif de couverture.</p>
      ) : (
        <div className="overflow-x-auto -mx-5 px-5">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-white/10">
                <th className="py-2 pr-3 font-medium">Charge</th><th className="py-2 pr-3 font-medium">Montant</th><th className="py-2 pr-3 font-medium">Fréquence</th>
                <th className="py-2 pr-3 font-medium">Période</th>{!all && <th className="py-2 pr-3 font-medium text-right">Imputé</th>}<th className="py-2 pr-3 font-medium">Statut</th><th className="py-2 font-medium sr-only">Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => (
                <tr key={e.id} className="border-b border-white/5 align-top">
                  <td className="py-2 pr-3"><p className="text-slate-200">{e.label}</p><p className="text-xs text-slate-500">{KIND_LABELS[e.kind]} · {CATEGORY_LABELS[e.category]}</p></td>
                  <td className="py-2 pr-3 tabular-nums text-slate-300">{formatGnf(e.amountGnf)}{e.currency !== 'GNF' && <span className="block text-xs text-slate-500">{e.amount} {e.currency}</span>}</td>
                  <td className="py-2 pr-3 text-slate-400">{e.kind === 'recurring' ? FREQUENCY_LABELS[e.frequency] : e.amortizationMonths ? `Sur ${e.amortizationMonths} mois` : 'Unique'}</td>
                  <td className="py-2 pr-3 text-slate-400 whitespace-nowrap">{formatDay(e.startDate)}{e.kind === 'recurring' && <> → {e.endDate ? formatDay(e.endDate) : 'en cours'}</>}</td>
                  {!all && <td className="py-2 pr-3 text-right tabular-nums text-white">{formatGnf(e.allocatedGnf)}</td>}
                  <td className="py-2 pr-3"><span className={`text-xs px-2 py-0.5 rounded-full ${!e.active ? 'bg-white/5 text-slate-500' : e.status === 'paid' ? 'bg-emerald-500/10 text-emerald-400' : 'bg-cyan-500/10 text-cyan-300'}`}>
                    {e.status === 'cancelled' ? 'Annulée' : e.kind === 'recurring' ? (e.active ? 'Active' : 'Terminée') : STATUS_LABELS[e.status]}
                  </span></td>
                  <td className="py-2 whitespace-nowrap text-right">
                    {e.active && (
                      <>
                        <button aria-label={`Modifier ${e.label}`} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10" onClick={() => setForm({ initial: fromExpense(e), editing: e })}><Pencil className="w-4 h-4" /></button>
                        <button aria-label={`Désactiver ${e.label}`} className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-white/10" onClick={() => setClosing(e)}><Power className="w-4 h-4" /></button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {form && <ExpenseForm initial={form.initial} editing={form.editing} templates={templates} limits={limits} onTemplatesChanged={loadTemplates} onClose={() => setForm(null)} onSaved={done} />}
      {closing && <DeactivateDialog expense={closing} onClose={() => setClosing(null)} onSaved={done} />}
    </Panel>
  );
}
