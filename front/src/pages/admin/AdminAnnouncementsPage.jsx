// src/pages/admin/AdminAnnouncementsPage.jsx
// Annonces affichées aux clients connectés dans un modal, jusqu'à ce qu'ils le ferment.
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { Eye, EyeOff, ImagePlus, Megaphone, Pencil, PlusCircle, Trash2, X } from 'lucide-react';
import Dialog from '../../components/ui/Dialog';
import AnnouncementCard from '../../components/announcements/AnnouncementCard';
import { STYLE_THEMES } from '../../components/announcements/announcementTheme';
import announcementService from '../../services/announcementService';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const touchTarget = '[@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11';
const inputClass =
  `${touchTarget} w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-white/20 dark:bg-white/5 dark:text-gray-100`;
const secondaryButton =
  `${touchTarget} inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-300 px-2.5 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 disabled:opacity-50 dark:border-white/20 dark:text-gray-200 dark:hover:bg-white/10 sm:px-3`;
const primaryButton =
  `${touchTarget} inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50`;

const STATES = {
  draft:     { label: 'Désactivée', className: 'bg-gray-500/20 text-gray-300' },
  scheduled: { label: 'Programmée', className: 'bg-sky-500/20 text-sky-300' },
  live:      { label: 'En cours',   className: 'bg-emerald-500/20 text-emerald-300' },
  ended:     { label: 'Terminée',   className: 'bg-amber-500/20 text-amber-300' },
};

const Field = ({ label, hint, children }) => (
  <label className="block space-y-1.5">
    <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{label}</span>
    {children}
    {hint && <span className="block text-xs text-gray-500 dark:text-gray-400">{hint}</span>}
  </label>
);

// <input type="datetime-local"> travaille en heure locale, sans fuseau ; le serveur reçoit une date ISO.
const toLocalInput = (iso) => {
  if (!iso) return '';
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const fromLocalInput = (value) => (value ? new Date(value).toISOString() : null);
const formatDate = (iso) => (iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '');

const formFrom = (a) => ({
  titleFr: a?.title?.fr ?? '',
  titleEn: a?.title?.en ?? '',
  bodyFr: a?.body?.fr ?? '',
  bodyEn: a?.body?.en ?? '',
  style: a?.style ?? 'info',
  imageUrl: a?.imageUrl ?? '',
  buttonLabelFr: a?.button?.label?.fr ?? '',
  buttonLabelEn: a?.button?.label?.en ?? '',
  buttonUrl: a?.button?.url ?? '',
  startsAt: toLocalInput(a?.startsAt ?? new Date().toISOString()),
  endsAt: toLocalInput(a?.endsAt),
  priority: a?.priority ?? 0,
  isActive: a?.isActive ?? false,
});

/** Ce que l'API attend. Les contrôles (longueurs, lien sûr, dates) sont refaits par le serveur. */
const payloadFrom = (form) => ({
  title: { fr: form.titleFr, en: form.titleEn },
  body: { fr: form.bodyFr, en: form.bodyEn },
  style: form.style,
  imageUrl: form.imageUrl,
  button: { label: { fr: form.buttonLabelFr, en: form.buttonLabelEn }, url: form.buttonUrl.trim() },
  startsAt: fromLocalInput(form.startsAt),
  endsAt: fromLocalInput(form.endsAt),
  priority: Number(form.priority),
  isActive: form.isActive,
});

// ─── Formulaire de création / modification ──────────────────────────────────
const AnnouncementForm = ({ announcement, meta, onClose, onSaved }) => {
  const [form, setForm] = useState(() => formFrom(announcement));
  const [image, setImage] = useState(null); // { file, url } : image choisie, pas encore envoyée
  const [imageError, setImageError] = useState('');
  const [previewLang, setPreviewLang] = useState('fr');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef(null);
  const limits = meta.limits || {};
  const styles = meta.styles || Object.keys(STYLE_THEMES);

  useEffect(() => () => { if (image) URL.revokeObjectURL(image.url); }, [image]);

  const bind = (name, maxLength) => ({
    value: form[name],
    onChange: (e) => setForm((f) => ({ ...f, [name]: e.target.value })),
    className: inputClass,
    ...(maxLength ? { maxLength } : {}),
  });

  const pickImage = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) return setImageError('Format accepté : JPG, PNG ou WebP.');
    if (file.size > MAX_IMAGE_BYTES) return setImageError('Image trop lourde : 5 Mo maximum.');
    setImageError('');
    setImage({ file, url: URL.createObjectURL(file) });
  };

  const removeImage = () => {
    setImage(null);
    setImageError('');
    setForm((f) => ({ ...f, imageUrl: '' }));
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.startsAt && form.endsAt && new Date(form.endsAt) <= new Date(form.startsAt)) {
      setError('La date de fin doit être après la date de début.');
      return;
    }
    setSaving(true);
    try {
      const data = payloadFrom(form);
      // L'image n'est envoyée qu'à l'enregistrement : fermer sans enregistrer ne laisse rien sur Cloudinary.
      if (image) {
        const res = await announcementService.adminUploadImage(image.file);
        data.imageUrl = res.data.url;
        setForm((f) => ({ ...f, imageUrl: res.data.url }));
        setImage(null);
      }
      if (announcement) {
        const res = await announcementService.adminUpdate(announcement._id, data);
        onSaved(res.data?.meta?.contentChanged
          ? 'Annonce modifiée : elle sera de nouveau affichée aux clients qui l\'avaient fermée.'
          : 'Annonce modifiée.');
      } else {
        await announcementService.adminCreate(data);
        onSaved(data.isActive ? 'Annonce créée et activée.' : 'Annonce enregistrée (désactivée).');
      }
    } catch (err) {
      setError(err?.message || 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  const preview = {
    title: { fr: form.titleFr || 'Titre de l\'annonce', en: form.titleEn },
    body: { fr: form.bodyFr || 'Le message apparaîtra ici.', en: form.bodyEn },
    style: form.style,
    imageUrl: image?.url || form.imageUrl,
    button: form.buttonUrl.trim() ? { label: { fr: form.buttonLabelFr, en: form.buttonLabelEn }, url: form.buttonUrl.trim() } : null,
  };

  return (
    <Dialog
      title={announcement ? 'Modifier l\'annonce' : 'Nouvelle annonce'}
      onClose={onClose}
      closeOnBackdrop={false}
      className="max-h-[92dvh] w-[min(64rem,calc(100vw-1.5rem))] overflow-y-auto"
    >
      <form onSubmit={submit} className="grid gap-6 p-5 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Titre (français) *"><input {...bind('titleFr', limits.title)} required /></Field>
            <Field label="Titre (anglais)" hint="Vide : le français est affiché."><input {...bind('titleEn', limits.title)} /></Field>
          </div>
          <Field label="Message (français) *">
            <textarea {...bind('bodyFr', limits.body)} rows={4} required />
          </Field>
          <Field label="Message (anglais)" hint="Vide : le français est affiché.">
            <textarea {...bind('bodyEn', limits.body)} rows={4} />
          </Field>

          <Field label="Style">
            <select {...bind('style')}>
              {styles.map((style) => (
                <option key={style} value={style}>{STYLE_THEMES[style]?.label || style}</option>
              ))}
            </select>
          </Field>

          <div className="space-y-1.5">
            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Image (facultative)</span>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={secondaryButton} onClick={() => fileInput.current?.click()}>
                <ImagePlus className="h-4 w-4" /> {preview.imageUrl ? 'Changer l\'image' : 'Choisir une image'}
              </button>
              {preview.imageUrl && (
                <button type="button" className={secondaryButton} onClick={removeImage}>
                  <X className="h-4 w-4" /> Retirer
                </button>
              )}
              <input ref={fileInput} type="file" accept={IMAGE_TYPES.join(',')} onChange={pickImage} className="hidden" />
            </div>
            <span className="block text-xs text-gray-500 dark:text-gray-400">JPG, PNG ou WebP, 5 Mo maximum. Envoyée à l'enregistrement.</span>
            {imageError && <span className="block text-sm text-red-500">{imageError}</span>}
          </div>

          <fieldset className="space-y-3 rounded-lg border border-gray-200 p-3 dark:border-white/10">
            <legend className="px-1 text-sm font-medium text-gray-700 dark:text-gray-300">Bouton (facultatif)</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Texte (français)"><input {...bind('buttonLabelFr', limits.buttonLabel)} /></Field>
              <Field label="Texte (anglais)"><input {...bind('buttonLabelEn', limits.buttonLabel)} /></Field>
            </div>
            <Field label="Lien" hint="Une page du site (ex. /services) ou une adresse https://…">
              <input {...bind('buttonUrl', limits.buttonUrl)} placeholder="/services" inputMode="url" />
            </Field>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Début *"><input type="datetime-local" {...bind('startsAt')} required /></Field>
            <Field label="Fin" hint="Vide : sans fin."><input type="datetime-local" {...bind('endsAt')} /></Field>
            <Field label="Priorité" hint="La plus haute passe en premier.">
              <input type="number" min={0} max={limits.priority} step={1} {...bind('priority')} required />
            </Field>
          </div>

          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
              className="h-4 w-4"
            />
            Activée (affichée aux clients entre le début et la fin)
          </label>

          {error && <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-500">{error}</p>}

          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={secondaryButton} onClick={onClose} disabled={saving}>Annuler</button>
            <button type="submit" className={primaryButton} disabled={saving}>
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </div>
        </div>

        <aside className="space-y-2 lg:sticky lg:top-16 lg:self-start">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Aperçu</span>
            <div className="flex gap-1">
              {['fr', 'en'].map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setPreviewLang(lang)}
                  aria-pressed={previewLang === lang}
                  className={`rounded px-2 py-1 text-xs font-semibold uppercase ${previewLang === lang ? 'bg-blue-600 text-white' : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10'}`}
                >
                  {lang}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg dark:border-white/10 dark:bg-slate-900">
            <AnnouncementCard announcement={preview} lang={previewLang} />
          </div>
        </aside>
      </form>
    </Dialog>
  );
};

// ─── Page principale ────────────────────────────────────────────────────────
const AdminAnnouncementsPage = () => {
  const [announcements, setAnnouncements] = useState([]);
  const [meta, setMeta] = useState({});
  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'error'
  const [editing, setEditing] = useState(null);    // null | 'new' | annonce
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await announcementService.adminList();
      setAnnouncements(res.data?.data || []);
      setMeta(res.data?.meta || {});
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const runAction = async (announcement, action, successMessage) => {
    setBusyId(announcement._id);
    try {
      await action();
      toast.success(successMessage);
      await load();
    } catch (err) {
      toast.error(err?.message || 'Action impossible.');
    } finally {
      setBusyId(null);
    }
  };

  const toggleActive = (a) =>
    runAction(a, () => announcementService.adminUpdate(a._id, { isActive: !a.isActive }),
      a.isActive ? 'Annonce désactivée.' : 'Annonce activée.');

  const remove = (a) => {
    if (!window.confirm(`Supprimer l'annonce « ${a.title?.fr} » ?`)) return;
    runAction(a, () => announcementService.adminDelete(a._id), 'Annonce supprimée.');
  };

  const liveCount = announcements.filter((a) => a.state === 'live').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Annonces</h1>
          <p className="text-sm text-gray-400">
            Affichées aux clients connectés jusqu'à ce qu'ils les ferment · {liveCount} en cours
          </p>
        </div>
        <button type="button" className={primaryButton} onClick={() => setEditing('new')} disabled={status !== 'ready'}>
          <PlusCircle className="h-4 w-4" /> Nouvelle annonce
        </button>
      </div>

      <p className="text-xs text-gray-400">
        Une seule annonce s'affiche à la fois : celle en cours de plus haute priorité. Quand le client la ferme, la suivante
        apparaît à sa prochaine visite. Modifier le titre, le message, l'image, le bouton ou le style la réaffiche à tous.
      </p>

      {status === 'loading' && <p className="text-gray-400">Chargement…</p>}
      {status === 'error' && (
        <div className="space-y-2">
          <p className="text-red-400">Impossible de charger les annonces.</p>
          <button type="button" className={secondaryButton} onClick={load}>Réessayer</button>
        </div>
      )}
      {status === 'ready' && announcements.length === 0 && (
        <div className="rounded-xl border border-dashed border-white/20 p-8 text-center text-gray-400">
          <Megaphone className="mx-auto mb-2 h-8 w-8" />
          Aucune annonce pour le moment.
        </div>
      )}

      {status === 'ready' && announcements.length > 0 && (
        <ul className="space-y-3">
          {announcements.map((a) => {
            const state = STATES[a.state] || STATES.draft;
            const theme = STYLE_THEMES[a.style] || STYLE_THEMES.info;
            const Icon = theme.icon;
            const busy = busyId === a._id;
            return (
              <li key={a._id} className="flex flex-wrap items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-4">
                <span className={`grid h-10 w-10 flex-shrink-0 place-items-center rounded-lg bg-gradient-to-br ${theme.band} text-white`}>
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="break-words font-semibold text-white">{a.title?.fr}</h2>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${state.className}`}>{state.label}</span>
                    <span className="text-xs text-gray-400">Priorité {a.priority}</span>
                  </div>
                  <p className="line-clamp-2 break-words text-sm text-gray-300">{a.body?.fr}</p>
                  <p className="text-xs text-gray-400">
                    Du {formatDate(a.startsAt)} {a.endsAt ? `au ${formatDate(a.endsAt)}` : '· sans fin'}
                    {' · '}fermée par {a.dismissedCount} client{a.dismissedCount > 1 ? 's' : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={secondaryButton} onClick={() => toggleActive(a)} disabled={busy}
                    title={a.isActive ? 'Désactiver' : 'Activer'}>
                    {a.isActive ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    <span className="hidden sm:inline">{a.isActive ? 'Désactiver' : 'Activer'}</span>
                  </button>
                  <button type="button" className={secondaryButton} onClick={() => setEditing(a)} disabled={busy} title="Modifier">
                    <Pencil className="h-4 w-4" /><span className="hidden sm:inline">Modifier</span>
                  </button>
                  <button type="button" className={`${secondaryButton} text-red-500`} onClick={() => remove(a)} disabled={busy}
                    title="Supprimer" aria-label="Supprimer">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {editing && (
        <AnnouncementForm
          announcement={editing === 'new' ? null : editing}
          meta={meta}
          onClose={() => setEditing(null)}
          onSaved={(message) => { setEditing(null); toast.success(message); load(); }}
        />
      )}
    </div>
  );
};

export default AdminAnnouncementsPage;
