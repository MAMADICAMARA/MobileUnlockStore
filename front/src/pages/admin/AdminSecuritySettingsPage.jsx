// src/pages/admin/AdminSecuritySettingsPage.jsx
// Seuils de sécurité des comptes : échecs avant blocage, durée du blocage, tolérance d'horloge des codes de
// l'application. Communs à la connexion et aux confirmations par code. Aucune valeur ni borne ici : valeurs,
// libellés, unités et bornes (normes) viennent du serveur, qui valide tout.
import { useEffect, useMemo, useState } from 'react';
import { Lock, Eye, ShieldCheck, History, AlertTriangle } from 'lucide-react';
import adminService from '../../services/adminService';
import { isSecondFactorRefusal } from '../../utils/pricing';
import { Panel, Modal, Field } from './recap/ui';
import { inputClass, primaryButton, ghostButton } from './recap/format';

/** Présentation seulement (ordre et aide des champs). */
const FIELDS = [
  { key: 'maxFailedAttempts', help: 'Mots de passe ou codes faux d\'affilée, à la connexion comme aux confirmations, avant le blocage du compte.' },
  { key: 'lockMinutes', help: 'Pendant ce temps, ni connexion ni confirmation par code ; ensuite, un nouveau jeu d\'essais.' },
  { key: 'totpToleranceSeconds', help: 'Décalage accepté entre l\'horloge du serveur et celle du téléphone. Avec 0, seul le code affiché à l\'instant passe.' },
];

const formOf = (values) => Object.fromEntries(FIELDS.map(({ key }) => [key, values && Number.isSafeInteger(values[key]) ? String(values[key]) : '']));
const dateTime = (value) => (value ? new Date(value).toLocaleString('fr-FR') : '—');
const tones = {
  good: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30', bad: 'text-red-300 bg-red-500/10 border-red-500/30',
  neutral: 'text-slate-300 bg-white/5 border-white/10',
};

/** Texte saisi → entier attendu par le serveur, sans arrondi ni correction silencieuse. */
function parseInteger(text) {
  const raw = String(text ?? '').trim();
  if (raw === '') return { error: 'Valeur obligatoire.' };
  if (!/^\d+$/.test(raw)) return { error: 'Nombre entier positif attendu.' };
  const value = Number(raw);
  return Number.isSafeInteger(value) ? { value } : { error: 'Nombre trop grand.' };
}

/** 1 500 minutes → « 1 j 1 h » : relire une durée avant de l'enregistrer. */
function readableMinutes(total) {
  const days = Math.floor(total / (24 * 60));
  const hours = Math.floor((total % (24 * 60)) / 60);
  const minutes = total % 60;
  return [days && `${days.toLocaleString('fr-FR')} j`, hours && `${hours} h`, minutes && `${minutes} min`].filter(Boolean).join(' ');
}

function formatValue(key, value, units) {
  if (!Number.isSafeInteger(value)) return '—';
  const text = `${value.toLocaleString('fr-FR')} ${units[key] || ''}`.trim();
  return key === 'lockMinutes' && value >= 60 ? `${text} (${readableMinutes(value)})` : text;
}

/** Bornes renvoyées par le serveur (logique et normes) → aide du champ. */
function limitHint(limit, unit) {
  if (!limit) return null;
  const range = limit.max !== undefined ? `De ${limit.min} à ${limit.max} ${unit}` : `Au moins ${limit.min} ${unit}`;
  return limit.norm ? `${range} (norme ${limit.norm}).` : `${range}.`;
}

function ReviewDialog({ review, current, units, onClose, onSaved }) {
  const [reason, setReason] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const weakened = review.changes.filter((c) => c.weakens);

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      await adminService.saveSecuritySettings({ values: review.values, reason, code, confirm: true, expectedVersion: current.version });
      onSaved();
    } catch (err) {
      setError(err.message || 'Enregistrement impossible.');
      if (isSecondFactorRefusal(err)) setCode(''); // un code ne sert qu'une fois : saisir le suivant
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={`Enregistrer la version ${current.version + 1}`} onClose={onClose}
      footer={<>
        <button className={ghostButton} onClick={onClose}>Revenir au formulaire</button>
        <button className={primaryButton} onClick={submit} disabled={saving || reason.trim().length < 3 || !/^\d{6}$/.test(code)}>
          <ShieldCheck className="w-4 h-4" />{saving ? 'Enregistrement…' : 'Confirmer et enregistrer'}
        </button>
      </>}>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-slate-500 border-b border-white/10"><th className="py-1.5 pr-2 font-medium">Seuil</th><th className="py-1.5 pr-2 font-medium text-right">Avant</th><th className="py-1.5 font-medium text-right">Après</th></tr></thead>
        <tbody>
          {review.changes.map((c) => (
            <tr key={c.key} className="border-b border-white/5">
              <td className="py-1.5 pr-2 text-slate-300">{c.label}{c.weakens && <span className="ml-2 text-xs text-red-300">protection en baisse</span>}</td>
              <td className="py-1.5 pr-2 text-right tabular-nums text-slate-500">{formatValue(c.key, c.before, units)}</td>
              <td className={`py-1.5 text-right tabular-nums font-medium ${c.weakens ? 'text-red-300' : 'text-white'}`}>{formatValue(c.key, c.after, units)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {weakened.length > 0 ? (
        <p className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          Ce changement affaiblit la protection des comptes contre les essais de mots de passe et de codes. Tous les administrateurs en seront alertés.
        </p>
      ) : <p className="text-xs text-slate-500">Tous les administrateurs seront prévenus du changement. Il s'applique dès la prochaine connexion.</p>}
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

export default function AdminSecuritySettingsPage() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(formOf(null));
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null); // { tone, text }
  const [review, setReview] = useState(null);
  const [checking, setChecking] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const load = async () => {
    try {
      const { data: body } = await adminService.getSecuritySettings();
      setData(body.data);
      setForm(formOf(body.data.current && body.data.current.values));
      setErrors({});
    } catch (err) {
      setMessage({ tone: 'bad', text: err.message || 'Seuils indisponibles.' });
    }
  };
  useEffect(() => { load(); }, []);

  const current = data?.current || null;
  const labels = data?.labels || {};
  const units = data?.units || {};
  const limits = data?.limits || {};
  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(formOf(current && current.values)), [form, current]);

  const check = async () => {
    setMessage(null);
    const parsed = {};
    const local = {};
    for (const { key } of FIELDS) {
      const r = parseInteger(form[key]);
      if (r.error) local[key] = r.error; else parsed[key] = r.value;
    }
    setErrors(local);
    if (Object.keys(local).length) { setMessage({ tone: 'bad', text: `${Object.keys(local).length} champ(s) à corriger : rien n'a été envoyé.` }); return; }
    setChecking(true);
    try {
      const { data: body } = await adminService.previewSecuritySettings(parsed);
      if (!body.data.changes.length) { setMessage({ tone: 'neutral', text: 'Aucune valeur modifiée.' }); return; }
      setReview({ changes: body.data.changes, values: parsed });
    } catch (err) {
      setErrors(err.errors || {});
      setMessage({ tone: 'bad', text: err.message || 'Vérification impossible.' });
    } finally {
      setChecking(false);
    }
  };

  const saved = async () => {
    setReview(null);
    await load();
    setMessage({ tone: 'good', text: 'Nouvelle version enregistrée : elle s\'applique dès la prochaine connexion ou confirmation.' });
  };

  return (
    <div className="min-h-screen bg-slate-950 p-4 sm:p-6">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-rose-500/20 to-red-600/20 border border-white/10">
            <Lock className="h-5 w-5 text-rose-300" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Sécurité des comptes</h1>
            <p className="text-sm text-slate-400">Seuils communs à la connexion et aux confirmations par code : chaque valeur est en base, versionnée et tracée.</p>
          </div>
        </div>

        <Panel id="security-settings" title={current ? `Seuils en vigueur — version ${current.version} du ${dateTime(current.createdAt)}` : 'Seuils de sécurité des comptes'}
          actions={<button className={ghostButton} onClick={() => setShowHistory((v) => !v)}><History className="w-4 h-4" />{showHistory ? 'Masquer l\'historique' : 'Historique'}</button>}>
          {current && current.origin === 'environment' && (
            <p className="mb-4 text-xs text-slate-500">Version lue dans les variables du serveur au démarrage. Les modifications se font ici ; les variables ne servent plus.</p>
          )}
          {data && !current && (
            <p role="alert" className="mb-4 flex items-start gap-2 text-sm text-red-300 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              Aucune version en base : connexions et confirmations sont refusées. Un administrateur technique doit renseigner les variables SECURITY_* du serveur puis le redémarrer.
            </p>
          )}

          <div className="grid sm:grid-cols-3 gap-3">
            {FIELDS.map(({ key, help }) => (
              <Field key={key} label={labels[key] || key}
                hint={errors[key] ? <span className="text-red-400">{errors[key]}</span> : <>{help} {limitHint(limits[key], units[key])}</>}>
                <div className="flex items-center gap-2">
                  <input className={`${inputClass} ${errors[key] ? '!border-red-500' : ''}`} inputMode="numeric" disabled={!current}
                    value={form[key]} aria-invalid={Boolean(errors[key])}
                    onChange={(e) => setForm((v) => ({ ...v, [key]: e.target.value }))} />
                  <span className="text-xs text-slate-500 w-16 shrink-0">{units[key]}</span>
                </div>
              </Field>
            ))}
          </div>

          {message && <p role={message.tone === 'bad' ? 'alert' : 'status'} className={`mt-4 text-sm border rounded-xl p-3 ${tones[message.tone]}`}>{message.text}</p>}

          <div className="mt-4 flex flex-wrap gap-2 justify-end">
            <button className={ghostButton} onClick={() => { setForm(formOf(current && current.values)); setErrors({}); setMessage(null); }} disabled={!dirty}>Annuler les modifications</button>
            <button className={primaryButton} onClick={check} disabled={checking || !dirty || !current}><Eye className="w-4 h-4" />{checking ? 'Vérification…' : 'Vérifier les changements'}</button>
          </div>

          {showHistory && (
            <div className="mt-5 space-y-2">
              {(data?.history || []).length === 0 && <p className="text-sm text-slate-400">Aucune version enregistrée.</p>}
              {(data?.history || []).map((h, i, all) => {
                const older = all[i + 1];
                const changed = FIELDS.filter(({ key }) => !older || older.values[key] !== h.values[key]);
                const author = h.origin === 'environment' ? 'variables du serveur' : (h.createdBy?.name || h.createdBy?.email || 'admin');
                return (
                  <details key={h.version} className="rounded-xl border border-white/10 p-3 text-sm">
                    <summary className="cursor-pointer text-slate-300">Version {h.version} · {dateTime(h.createdAt)} · {author} — « {h.reason} »</summary>
                    <ul className="mt-2 space-y-1 text-xs">
                      {changed.map(({ key }) => (
                        <li key={key} className="flex justify-between gap-2">
                          <span className="text-slate-400">{labels[key] || key}</span>
                          <span className="tabular-nums text-slate-200">{older ? `${formatValue(key, older.values[key], units)} → ` : ''}{formatValue(key, h.values[key], units)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                );
              })}
            </div>
          )}
        </Panel>

        {review && current && <ReviewDialog review={review} current={current} units={units} onClose={() => setReview(null)} onSaved={saved} />}
      </div>
    </div>
  );
}
