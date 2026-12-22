// Paramètres financiers : formulaire complet, aperçu obligatoire (changements + effet sur le catalogue),
// enregistrement avec motif et double authentification, historique des versions (ADR-002).
import { useEffect, useMemo, useState } from 'react';
import { Eye, ShieldCheck, History, AlertTriangle } from 'lucide-react';
import adminService from '../../../services/adminService';
import { notifyFinanceChanged } from '../../../hooks/useFinanceStatus';
import { Panel, Modal, Field } from '../recap/ui';
import { inputClass, primaryButton, ghostButton, formatGnf } from '../recap/format';
import { BLOCK_LABELS, isSecondFactorRefusal } from '../../../utils/pricing';
import { GROUPS, FIELDS, UNIT_SUFFIX, toInput, fromInput, formatValue, unitOf } from './fields';

const formOf = (values) => Object.fromEntries(FIELDS.map((f) => [f.key, values ? toInput(f.unit, values[f.key]) : '']));
const dateTime = (value) => (value ? new Date(value).toLocaleString('fr-FR') : '—');

function ReviewDialog({ review, current, onClose, onSaved }) {
  const [reason, setReason] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { changes, impact, values } = review;

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      const { data } = await adminService.saveFinanceSettings({
        values, reason, code, confirm: true, expectedVersion: current ? current.version : null,
      });
      notifyFinanceChanged();
      onSaved(data.success === false ? data.message : null);
    } catch (err) {
      setError(err.message || 'Enregistrement impossible.');
      if (isSecondFactorRefusal(err)) setCode(''); // un code ne sert qu'une fois : saisir le suivant
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={`Enregistrer la version ${current ? current.version + 1 : 1}`} onClose={onClose}
      footer={<>
        <button className={ghostButton} onClick={onClose}>Revenir au formulaire</button>
        <button className={primaryButton} onClick={submit} disabled={saving || reason.trim().length < 3 || !/^\d{6}$/.test(code)}>
          <ShieldCheck className="w-4 h-4" />{saving ? 'Enregistrement…' : 'Confirmer et enregistrer'}
        </button>
      </>}>
      <div>
        <p className="text-xs font-medium text-slate-300 mb-1">{changes.length} valeur(s) modifiée(s)</p>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-slate-500 border-b border-white/10"><th className="py-1.5 pr-2 font-medium">Paramètre</th><th className="py-1.5 pr-2 font-medium text-right">Avant</th><th className="py-1.5 font-medium text-right">Après</th></tr></thead>
          <tbody>
            {changes.map((c) => (
              <tr key={c.key} className="border-b border-white/5">
                <td className="py-1.5 pr-2 text-slate-300">{c.label}</td>
                <td className="py-1.5 pr-2 text-right tabular-nums text-slate-500">{formatValue(unitOf(c.key), c.before)}</td>
                <td className="py-1.5 text-right tabular-nums text-white font-medium">{formatValue(unitOf(c.key), c.after)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {impact ? (
        <div className={`rounded-lg border p-3 text-sm ${impact.blocked ? 'border-red-500/30 bg-red-500/10 text-red-300' : 'border-cyan-500/30 bg-cyan-500/10 text-cyan-200'}`}>
          <p className="font-medium">Effet sur le catalogue (recalcul automatique après l'enregistrement)</p>
          <p>{impact.repriced} prix de vente modifié(s) · {impact.blocked} produit(s) dépublié(s) par sécurité · {impact.unchanged} inchangé(s)</p>
          {impact.samples?.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-xs">
              {impact.samples.map((s) => (
                <li key={s.id}>« {s.name} » : {s.outcome === 'blocked' ? `dépublié (${BLOCK_LABELS[s.reason] || s.reason})` : `${formatGnf(s.before)} → ${formatGnf(s.after)}`}</li>
              ))}
            </ul>
          )}
        </div>
      ) : <p className="text-xs text-slate-500">Aucun paramètre de prix modifié : les prix de vente ne changent pas.</p>}
      <Field label="Motif de la modification" hint="Obligatoire, conservé dans l'historique et le journal admin.">
        <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
      </Field>
      <Field label="Code de double authentification" hint="Code à 6 chiffres de votre application d'authentification.">
        <input className={inputClass} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" />
      </Field>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    </Modal>
  );
}

export default function SettingsPanel() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(formOf(null));
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null); // { tone, text }
  const [review, setReview] = useState(null);
  const [checking, setChecking] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const load = async () => {
    try {
      const { data: body } = await adminService.getFinanceSettings();
      setData(body.data);
      setForm(formOf(body.data.current && body.data.current.values));
      setErrors({});
    } catch (err) {
      setMessage({ tone: 'bad', text: err.message || 'Paramètres indisponibles.' });
    }
  };
  useEffect(() => { load(); }, []);

  const current = data?.current || null;
  const labels = data?.labels || {};
  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(formOf(current && current.values)), [form, current]);

  const check = async () => {
    setMessage(null);
    const parsed = {};
    const local = {};
    for (const f of FIELDS) {
      const r = fromInput(f.unit, form[f.key]);
      if (r.error) local[f.key] = r.error; else parsed[f.key] = r.value;
    }
    setErrors(local);
    if (Object.keys(local).length) { setMessage({ tone: 'bad', text: `${Object.keys(local).length} champ(s) à corriger : rien n'a été envoyé.` }); return; }
    setChecking(true);
    try {
      const { data: body } = await adminService.previewFinanceSettings(parsed);
      if (!body.data.changes.length) { setMessage({ tone: 'neutral', text: 'Aucune valeur modifiée.' }); return; }
      setReview({ ...body.data, values: parsed });
    } catch (err) {
      setErrors(err.errors || {});
      setMessage({ tone: 'bad', text: err.message || 'Vérification impossible.' });
    } finally {
      setChecking(false);
    }
  };

  const saved = async (warning) => {
    setReview(null);
    await load();
    setMessage(warning ? { tone: 'warn', text: warning } : { tone: 'good', text: 'Nouvelle version enregistrée et appliquée.' });
  };

  const tones = { good: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30', bad: 'text-red-300 bg-red-500/10 border-red-500/30', warn: 'text-amber-300 bg-amber-500/10 border-amber-500/30', neutral: 'text-slate-300 bg-white/5 border-white/10' };

  return (
    <Panel id="finance-settings" title={current ? `Paramètres en vigueur — version ${current.version} du ${dateTime(current.createdAt)}` : 'Paramètres financiers — aucune version enregistrée'}
      actions={<button className={ghostButton} onClick={() => setShowHistory((v) => !v)}><History className="w-4 h-4" />{showHistory ? 'Masquer l\'historique' : 'Historique'}</button>}>
      {!current && data && (
        <p className="mb-4 flex items-start gap-2 text-sm text-red-300 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          Aucune valeur n'est fournie par l'application : saisissez chaque paramètre. Tant qu'ils ne sont pas enregistrés, les ventes des produits fournisseur restent suspendues.
        </p>
      )}

      <div className="space-y-5">
        {GROUPS.map((group) => (
          <fieldset key={group.id} className="rounded-xl border border-white/10 p-4">
            <legend className="px-1 text-sm font-semibold text-white">{group.title}</legend>
            <p className="text-xs text-slate-500 mb-3">{group.help}</p>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {FIELDS.filter((f) => f.group === group.id).map((f) => (
                <Field key={f.key} label={labels[f.key] || f.key} hint={errors[f.key] ? <span className="text-red-400">{errors[f.key]}</span> : f.help}>
                  <div className="flex items-center gap-2">
                    <input className={`${inputClass} ${errors[f.key] ? '!border-red-500' : ''}`} inputMode={f.unit === 'bps' ? 'decimal' : 'numeric'}
                      value={form[f.key]} aria-invalid={Boolean(errors[f.key])}
                      onChange={(e) => setForm((v) => ({ ...v, [f.key]: e.target.value }))} />
                    <span className="text-xs text-slate-500 w-14 shrink-0">{UNIT_SUFFIX[f.unit]}</span>
                  </div>
                </Field>
              ))}
            </div>
          </fieldset>
        ))}
      </div>

      {message && <p role={message.tone === 'bad' ? 'alert' : 'status'} className={`mt-4 text-sm border rounded-xl p-3 ${tones[message.tone]}`}>{message.text}</p>}

      <div className="mt-4 flex flex-wrap gap-2 justify-end">
        <button className={ghostButton} onClick={() => { setForm(formOf(current && current.values)); setErrors({}); setMessage(null); }} disabled={!dirty}>Annuler les modifications</button>
        <button className={primaryButton} onClick={check} disabled={checking || !dirty}><Eye className="w-4 h-4" />{checking ? 'Vérification…' : 'Vérifier les changements'}</button>
      </div>

      {showHistory && (
        <div className="mt-5 space-y-2">
          {(data?.history || []).length === 0 && <p className="text-sm text-slate-400">Aucune version enregistrée.</p>}
          {(data?.history || []).map((h, i, all) => {
            const older = all[i + 1];
            const changed = FIELDS.filter((f) => !older || older.values[f.key] !== h.values[f.key]);
            return (
              <details key={h.version} className="rounded-xl border border-white/10 p-3 text-sm">
                <summary className="cursor-pointer text-slate-300">
                  Version {h.version} · {dateTime(h.createdAt)} · {h.createdBy?.name || h.createdBy?.email || 'admin'} — « {h.reason} »
                </summary>
                <ul className="mt-2 grid sm:grid-cols-2 gap-x-6 gap-y-1 text-xs">
                  {changed.map((f) => (
                    <li key={f.key} className="flex justify-between gap-2">
                      <span className="text-slate-400">{labels[f.key] || f.key}</span>
                      <span className="tabular-nums text-slate-200">{older ? `${formatValue(f.unit, older.values[f.key])} → ` : ''}{formatValue(f.unit, h.values[f.key])}</span>
                    </li>
                  ))}
                </ul>
              </details>
            );
          })}
        </div>
      )}

      {review && <ReviewDialog review={review} current={current} onClose={() => setReview(null)} onSaved={saved} />}
    </Panel>
  );
}
