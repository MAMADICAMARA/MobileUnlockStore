// src/pages/admin/AdminTutorialsPage.jsx
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import { CirclePlay, Eye, EyeOff, Pencil, PlusCircle, SquareArrowOutUpRight, Trash2 } from 'lucide-react';
import Dialog from '../../components/ui/Dialog';
import TutorialCard from '../../components/TutorialCard';
import TutorialsToggle from '../../components/admin/TutorialsToggle';
import { useSystem } from '../../context/SystemContext';
import tutorialService from '../../services/tutorialService';
import { extractYoutubeId, tutorialThumbnail, youtubeWatchUrl } from '../../utils/youtube';

const SUGGESTED_CATEGORIES = ['Commandes', 'Paiements'];
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

// Au doigt, 44 px au minimum ; à la souris, les boutons restent compacts.
const touchTarget = '[@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11';
const inputClass =
  `${touchTarget} w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-white/20 dark:bg-white/5 dark:text-gray-100`;
const secondaryButton =
  `${touchTarget} inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-300 px-2.5 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 disabled:opacity-50 dark:border-white/20 dark:text-gray-200 dark:hover:bg-white/10 sm:px-3`;
const primaryButton =
  `${touchTarget} inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50`;

const Field = ({ label, hint, children }) => (
  <label className="block space-y-1.5">
    <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{label}</span>
    {children}
    {hint && <span className="block text-xs text-gray-500 dark:text-gray-400">{hint}</span>}
  </label>
);

// ─── Formulaire de création / modification ──────────────────────────────────
const TutorialForm = ({ tutorial, categories, onClose, onSaved }) => {
  const [form, setForm] = useState({
    youtubeUrl:   tutorial ? youtubeWatchUrl(tutorial.youtubeId) : '',
    title:        tutorial?.title ?? '',
    category:     tutorial?.category ?? '',
    topic:        tutorial?.topic ?? '',
    description:  tutorial?.description ?? '',
    order:        tutorial?.order ?? 0,
    thumbnailUrl: tutorial?.thumbnailUrl ?? '',
  });
  const [image, setImage] = useState(null); // { file, url } : image choisie, pas encore envoyée
  const [imageError, setImageError] = useState('');
  const fileInput = useRef(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Libère l'aperçu local quand l'image change ou que le formulaire se ferme
  useEffect(() => () => { if (image) URL.revokeObjectURL(image.url); }, [image]);

  const youtubeId = extractYoutubeId(form.youtubeUrl);
  const linkRejected = form.youtubeUrl.trim() !== '' && !youtubeId;
  const thumbnailUrl = image?.url || form.thumbnailUrl;
  const bind = (name) => ({
    value: form[name],
    onChange: (e) => setForm((f) => ({ ...f, [name]: e.target.value })),
    className: inputClass,
  });

  const chooseImage = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES) {
      setImageError(file.size > MAX_IMAGE_BYTES ? 'Image trop grande (5 Mo maximum).' : 'Choisissez une image JPG, PNG ou WebP.');
      e.target.value = '';
      return;
    }
    setImageError('');
    setImage({ file, url: URL.createObjectURL(file) });
  };

  const removeImage = () => {
    setImage(null);
    setImageError('');
    setForm((f) => ({ ...f, thumbnailUrl: '' }));
    fileInput.current.value = '';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!youtubeId) return;
    const data = { ...form, order: Number(form.order) || 0 };
    // La touche Entrée active le premier bouton du formulaire, donc « brouillon » : pas de publication par accident.
    if (!tutorial) data.isPublished = e.nativeEvent.submitter?.value === 'publish';

    setSaving(true);
    setError('');
    try {
      // L'image n'est envoyée qu'ici : fermer le formulaire sans enregistrer ne laisse rien sur Cloudinary.
      if (image) {
        const res = await tutorialService.adminUploadThumbnail(image.file);
        data.thumbnailUrl = res.data.url;
        // Déjà envoyée : si l'enregistrement échoue, un nouvel essai ne la renverra pas.
        setForm((f) => ({ ...f, thumbnailUrl: res.data.url }));
        setImage(null);
      }
      if (tutorial) await tutorialService.adminUpdate(tutorial._id, data);
      else await tutorialService.adminCreate(data);
      onSaved(tutorial ? 'Tutoriel modifié.' : data.isPublished ? 'Tutoriel publié.' : 'Brouillon enregistré.');
    } catch (err) {
      setError(err?.message || 'Enregistrement impossible.');
      setSaving(false);
    }
  };

  return (
    <Dialog
      title={tutorial ? 'Modifier le tutoriel' : 'Nouveau tutoriel'}
      onClose={onClose}
      closeOnBackdrop={false}
      className="w-[min(920px,94vw)]"
    >
      {/* minmax(0,…) et grid-cols-1 : un mot très long (un lien, par exemple) ne peut pas élargir le formulaire */}
      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-6 p-5 md:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4">
          <Field label="Lien YouTube *">
            <input type="text" inputMode="url" required maxLength={2048} placeholder="https://youtu.be/…" {...bind('youtubeUrl')} />
          </Field>
          {linkRejected && (
            <p className="!mt-1.5 text-sm text-red-600 dark:text-red-400">Ce lien ne correspond pas à une vidéo YouTube.</p>
          )}
          <Field label="Titre *">
            <input type="text" required maxLength={150} {...bind('title')} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Catégorie *" hint="Ex. Commandes, Paiements">
              <input type="text" required maxLength={40} list="tutorial-categories" {...bind('category')} />
            </Field>
            <Field label="Sujet" hint="Ex. UnlockTool, USDT BEP-20">
              <input type="text" maxLength={40} {...bind('topic')} />
            </Field>
          </div>
          <datalist id="tutorial-categories">
            {categories.map((c) => <option key={c} value={c} />)}
          </datalist>
          <Field label="Description">
            <textarea rows={3} maxLength={400} {...bind('description')} />
          </Field>
          <Field label="Ordre d'affichage" hint="Le plus petit s'affiche en premier ; à égalité, le plus récent.">
            <input type="number" min={0} max={9999} {...bind('order')} />
          </Field>
        </div>

        <div className="space-y-4">
          <div>
            <p className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">Aperçu côté client</p>
            {youtubeId || thumbnailUrl ? (
              // inert : l'aperçu ne doit ni recevoir le focus ni réagir aux clics
              <div inert>
                <TutorialCard
                  tutorial={{ ...form, youtubeId, thumbnailUrl, title: form.title || 'Titre du tutoriel', category: form.category || 'Catégorie' }}
                />
              </div>
            ) : (
              <div className="grid aspect-[4/3] place-items-center rounded-[20px] border border-dashed border-gray-300 px-6 text-center text-sm text-gray-500 dark:border-white/20 dark:text-gray-400">
                Collez un lien YouTube pour voir l'aperçu.
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Field label="Image de miniature" hint="Facultatif : sans image, celle de YouTube est affichée. JPG, PNG ou WebP, 5 Mo maximum. Format conseillé : 1200 × 900.">
              <input
                ref={fileInput}
                type="file"
                accept={IMAGE_TYPES.join(',')}
                onChange={chooseImage}
                disabled={saving}
                className="block w-full text-sm text-gray-600 file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-blue-700 hover:file:bg-blue-100 [@media(pointer:coarse)]:file:py-3 dark:text-gray-300 dark:file:bg-white/10 dark:file:text-gray-100"
              />
            </Field>
            {imageError && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{imageError}</p>}
            {thumbnailUrl && (
              <button type="button" onClick={removeImage} disabled={saving} className={secondaryButton}>
                <Trash2 className="h-4 w-4" /> Retirer l'image
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 md:col-span-2">
          {error && <p role="alert" className="mr-auto text-sm text-red-600 dark:text-red-400">{error}</p>}
          {saving && (
            <p role="status" className="mr-auto text-sm text-gray-500 dark:text-gray-400">
              {image ? "Envoi de l'image…" : 'Enregistrement…'}
            </p>
          )}
          <button type="button" onClick={onClose} className={secondaryButton}>Annuler</button>
          {tutorial ? (
            <button type="submit" disabled={saving || !youtubeId} className={primaryButton}>Enregistrer</button>
          ) : (
            <>
              <button type="submit" value="draft" disabled={saving || !youtubeId} className={secondaryButton}>Enregistrer en brouillon</button>
              <button type="submit" value="publish" disabled={saving || !youtubeId} className={primaryButton}>Publier</button>
            </>
          )}
        </div>
      </form>
    </Dialog>
  );
};

// ─── Page principale ────────────────────────────────────────────────────────
const AdminTutorialsPage = () => {
  const { tutorialsEnabled } = useSystem();
  const [tutorials, setTutorials] = useState([]);
  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'error'
  const [editing, setEditing] = useState(null);    // null | 'new' | tutoriel
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await tutorialService.adminGetAll();
      setTutorials(res.data?.data || []);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const runAction = async (tutorial, action, successMessage) => {
    setBusyId(tutorial._id);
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

  const togglePublished = (tutorial) =>
    runAction(
      tutorial,
      () => tutorialService.adminUpdate(tutorial._id, { isPublished: !tutorial.isPublished }),
      tutorial.isPublished ? 'Tutoriel retiré du site.' : 'Tutoriel publié.'
    );

  const remove = (tutorial) => {
    if (!window.confirm(`Supprimer « ${tutorial.title} » ? La vidéo reste sur YouTube.`)) return;
    runAction(tutorial, () => tutorialService.adminDelete(tutorial._id), 'Tutoriel supprimé.');
  };

  const publishedCount = tutorials.filter((tutorial) => tutorial.isPublished).length;
  const categories = [...new Set([...SUGGESTED_CATEGORIES, ...tutorials.map((tutorial) => tutorial.category)])];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Tutoriels</h1>
          <p className="text-sm text-gray-400">
            {publishedCount} en ligne · {tutorials.length - publishedCount} en brouillon
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {tutorialsEnabled && (
            <Link to="/tutorials" className={`${touchTarget} inline-flex items-center gap-1.5 rounded-lg border border-white/20 px-3 py-2 text-sm text-gray-200 transition-colors hover:bg-white/10`}>
              <SquareArrowOutUpRight className="h-4 w-4" /> Voir la page
            </Link>
          )}
          <button type="button" onClick={() => setEditing('new')} className={primaryButton}>
            <PlusCircle className="h-4 w-4" /> Nouveau tutoriel
          </button>
        </div>
      </div>

      <TutorialsToggle />

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-white/10 dark:bg-white/5">
        {status === 'loading' && <p className="px-6 py-12 text-center text-gray-400">Chargement…</p>}

        {status === 'error' && (
          <div className="px-6 py-12 text-center text-gray-500 dark:text-gray-400">
            <p>Impossible de charger les tutoriels.</p>
            <button type="button" onClick={load} className={`${secondaryButton} mt-4`}>Réessayer</button>
          </div>
        )}

        {status === 'ready' && tutorials.length === 0 && (
          <div className="px-6 py-12 text-center text-gray-500 dark:text-gray-400">
            <CirclePlay className="mx-auto mb-3 h-10 w-10" />
            <p>Aucun tutoriel. Publiez votre vidéo sur YouTube, puis collez son lien ici.</p>
          </div>
        )}

        {status === 'ready' && tutorials.length > 0 && (
          <ul className="divide-y divide-gray-200 dark:divide-white/10">
            {tutorials.map((tutorial) => (
              // Le menu latéral réduit la place disponible : les boutons passent dessous dès que le titre ne tient plus à côté.
              <li key={tutorial._id} className="flex flex-wrap items-center gap-x-4 gap-y-3 p-3 sm:p-4">
                <div className="flex min-w-0 flex-1 basis-[22rem] items-center gap-3 sm:gap-4">
                  <img
                    src={tutorialThumbnail(tutorial)}
                    alt=""
                    loading="lazy"
                    className="h-[60px] w-[80px] flex-shrink-0 rounded-lg bg-black object-cover sm:h-[84px] sm:w-[112px]"
                  />
                  <div className="min-w-0 flex-1 break-words">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      {tutorial.topic ? `${tutorial.category} · ${tutorial.topic}` : tutorial.category}
                    </p>
                    <p className="font-semibold text-gray-900 dark:text-white">{tutorial.title}</p>
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
                      <span className={`whitespace-nowrap rounded-full px-2 py-0.5 font-semibold ${
                        tutorial.isPublished
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                          : 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300'
                      }`}>
                        {tutorial.isPublished ? 'En ligne' : 'Brouillon'}
                      </span>
                      Ordre : {tutorial.order}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busyId === tutorial._id} onClick={() => togglePublished(tutorial)} className={secondaryButton}>
                    {tutorial.isPublished ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    {tutorial.isPublished ? 'Dépublier' : 'Publier'}
                  </button>
                  <button type="button" disabled={busyId === tutorial._id} onClick={() => setEditing(tutorial)} className={secondaryButton}>
                    <Pencil className="h-4 w-4" /> Modifier
                  </button>
                  <button
                    type="button"
                    disabled={busyId === tutorial._id}
                    onClick={() => remove(tutorial)}
                    aria-label={`Supprimer ${tutorial.title}`}
                    className={`${secondaryButton} !text-red-600 dark:!text-red-400`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {editing && (
        <TutorialForm
          tutorial={editing === 'new' ? null : editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            toast.success(message);
            load();
          }}
        />
      )}
    </div>
  );
};

export default AdminTutorialsPage;
