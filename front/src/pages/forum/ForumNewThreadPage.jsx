// src/pages/forum/ForumNewThreadPage.jsx
import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Crop, ImagePlus, Send, X } from 'lucide-react';
import forumService from '../../services/forumService';
import useAuth from '../../hooks/useAuth';
import ProductPicker from '../../components/forum/ProductPicker';
import ImageCropper from '../../components/forum/ImageCropper';
import { CROP_SIZE, mustCrop, readSize } from '../../utils/cropImage';
import { extractYoutubeId, youtubeThumbnail } from '../../utils/youtube';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const IMAGE_MAX   = 25 * 1024 * 1024; // image d'origine ; une fois recadrée, elle pèse bien moins que les 5 Mo du serveur

const TYPE_OPTIONS = [
  { value: 'question',   label: '❓ Question',    desc: 'Posez une question à la communauté' },
  { value: 'discussion', label: '💬 Discussion',  desc: 'Lancez une discussion ouverte' },
  { value: 'tutorial',   label: '📖 Tutoriel',    desc: 'Partagez un guide ou astuce' },
];

const ForumNewThreadPage = () => {
  const { slug }   = useParams();
  const navigate   = useNavigate();
  const { user }   = useAuth();

  const [categories, setCategories] = useState([]);
  const [category, setCategory] = useState(null);
  const [title, setTitle]       = useState('');
  const [body, setBody]         = useState('');
  const [type, setType]         = useState('question');
  const [videoUrl, setVideoUrl] = useState('');
  const [image, setImage]       = useState(null); // { source, file, preview, view } : file = ce qui sera envoyé
  const [cropping, setCropping] = useState(null); // { source, view } : recadrage en cours
  const [opening, setOpening]   = useState(false);
  const [imageError, setImageError] = useState('');
  const [product, setProduct]   = useState(null); // service à commander, facultatif
  const [error, setError]       = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!user) navigate('/login');
  }, [user, navigate]);

  useEffect(() => {
    forumService.getCategories()
      .then(res => {
        const cats = res.data?.data || [];
        const found = cats.find(c => c.slug === slug);
        if (!found) navigate('/forum');
        else { setCategories(cats); setCategory(found); }
      })
      .catch(() => navigate('/forum'));
  }, [slug, navigate]);

  // Libère l'aperçu quand l'image change ou quand on quitte la page.
  useEffect(() => () => { if (image) URL.revokeObjectURL(image.preview); }, [image]);

  const videoId = extractYoutubeId(videoUrl);

  const pickImage = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // permet de rechoisir le même fichier
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) return setImageError('Format d\'image non accepté (JPG, PNG ou WebP).');
    if (file.size > IMAGE_MAX) return setImageError('Image trop lourde (25 Mo maximum).');
    setImageError('');
    setOpening(true);
    try {
      const source = { file, ...(await readSize(file)) };
      if (mustCrop(source)) setCropping({ source });
      else setImage({ source, file, preview: URL.createObjectURL(file) });
    } catch (err) {
      setImageError(err.message);
    } finally {
      setOpening(false);
    }
  };

  const keepCrop = (file, view) => {
    setImage({ source: cropping.source, file, view, preview: URL.createObjectURL(file) });
    setCropping(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) {
      setError('Le titre et le contenu sont requis.');
      return;
    }
    if (type === 'tutorial' && !videoId) {
      setError('Collez un lien YouTube valide pour le tutoriel.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await forumService.createThread({
        title:      title.trim(),
        body:       body.trim(),
        type,
        categoryId: category._id,
        ...(type === 'tutorial' && { videoUrl: videoUrl.trim() }),
        ...(type === 'question' && image && { image: image.file }),
        ...(product && { productId: product._id }),
      });
      navigate(`/forum/${category.slug}`);
    } catch (err) {
      setError(err?.message || 'Impossible de créer la discussion.');
      setSubmitting(false);
    }
  };

  if (!category) return null;

  return (
    <div style={{ background: '#070b1a', minHeight: '100vh' }}>

      {/* breadcrumb bar */}
      <div
        className="border-b"
        style={{
          background: 'rgba(255,255,255,0.02)',
          borderColor: 'rgba(255,255,255,0.08)',
        }}
      >
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-2 text-xs text-gray-500">
          <Link to="/forum" className="hover:text-blue-400 transition-colors">Forum</Link>
          <span>/</span>
          <Link to={`/forum/${slug}`} className="hover:text-blue-400 transition-colors">{category.name}</Link>
          <span>/</span>
          <span className="text-gray-300">Nouveau sujet</span>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">
        <h1 className="text-2xl font-bold text-white">Nouveau sujet</h1>

        <form
          onSubmit={handleSubmit}
          className="rounded-xl border p-6 space-y-5"
          style={{
            background: 'rgba(255,255,255,0.03)',
            borderColor: 'rgba(255,255,255,0.08)',
          }}
        >
          {/* Type selector */}
          <div className="space-y-2">
            <label className="text-sm font-semibold text-gray-300">
              Type de sujet
            </label>
            <div className="grid grid-cols-3 gap-2">
              {TYPE_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setType(opt.value)}
                  className="flex flex-col items-start gap-1 p-3 rounded-lg border text-left transition-all"
                  style={{
                    background: type === opt.value ? 'rgba(59,130,246,0.12)' : 'rgba(255,255,255,0.03)',
                    borderColor: type === opt.value ? 'rgba(59,130,246,0.5)' : 'rgba(255,255,255,0.08)',
                  }}
                >
                  <span className="text-sm font-semibold text-white">{opt.label}</span>
                  <span className="text-xs text-gray-500 leading-tight hidden sm:block">{opt.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Catégorie : présélectionnée selon l'onglet d'où l'on vient */}
          <div className="space-y-1.5">
            <label htmlFor="forum-category" className="text-sm font-semibold text-gray-300">Catégorie</label>
            <select
              id="forum-category"
              value={category._id}
              onChange={e => setCategory(categories.find(c => c._id === e.target.value))}
              className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#141a2b] border border-white/10 text-gray-200 focus:outline-none focus:ring-2 focus:ring-blue-500/50"
            >
              {categories.map(c => <option key={c._id} value={c._id}>{c.name}</option>)}
            </select>
          </div>

          {/* Titre */}
          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-gray-300">
              Titre <span style={{ color: '#f87171' }}>*</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={e => setTitle(e.target.value)}
              maxLength={200}
              placeholder="Titre de votre sujet..."
              className="w-full px-3 py-2.5 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/50"
              style={{
                background: 'rgba(255,255,255,0.05)',
                border: '1px solid rgba(255,255,255,0.1)',
                color: '#e5e7eb',
              }}
            />
            <p className="text-xs text-gray-600 text-right">{title.length}/200</p>
          </div>

          {/* Contenu */}
          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-gray-300">
              Contenu <span style={{ color: '#f87171' }}>*</span>
            </label>
            <textarea
              value={body}
              onChange={e => setBody(e.target.value)}
              maxLength={10000}
              rows={8}
              placeholder="Décrivez votre question ou sujet en détail..."
              className="w-full px-3 py-2.5 rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500/50"
              style={{
                background: 'rgba(255,255,255,0.05)',
                border: '1px solid rgba(255,255,255,0.1)',
                color: '#e5e7eb',
              }}
            />
            <p className="text-xs text-gray-600 text-right">{body.length}/10 000</p>
          </div>

          {/* Vidéo du tutoriel */}
          {type === 'tutorial' && (
            <div className="space-y-1.5">
              <label htmlFor="forum-video" className="text-sm font-semibold text-gray-300">
                Lien de la vidéo YouTube <span className="text-red-400">*</span>
              </label>
              <input
                id="forum-video"
                type="url"
                value={videoUrl}
                onChange={e => { setVideoUrl(e.target.value); setError(''); }}
                placeholder="https://www.youtube.com/watch?v=..."
                className="w-full px-3 py-2.5 rounded-lg text-sm bg-white/5 border border-white/10 text-gray-200 focus:outline-none focus:ring-2 focus:ring-blue-500/50"
              />
              {videoUrl.trim() && !videoId && <p className="text-xs text-amber-400">Lien YouTube non reconnu.</p>}
              {videoId && <img src={youtubeThumbnail(videoId)} alt="Aperçu de la vidéo" className="w-full max-w-xs aspect-video object-cover rounded-lg" />}
            </div>
          )}

          {/* Image de la question */}
          {type === 'question' && (
            <div className="space-y-1.5">
              <p className="text-sm font-semibold text-gray-300">Image <span className="font-normal text-gray-500">(facultatif)</span></p>
              {image ? (
                <div className="relative rounded-lg overflow-hidden bg-black/40">
                  <img src={image.preview} alt="Aperçu" className="block w-full max-h-80 object-contain" />
                  <button
                    type="button"
                    onClick={() => setCropping(image)}
                    disabled={submitting}
                    className="absolute top-2 left-2 h-11 px-4 rounded-full bg-black/70 hover:bg-black text-sm font-semibold text-white inline-flex items-center gap-2"
                  >
                    <Crop className="w-4 h-4" /> Recadrer
                  </button>
                  <button
                    type="button"
                    onClick={() => setImage(null)}
                    disabled={submitting}
                    aria-label="Retirer l'image"
                    className="absolute top-2 right-2 w-11 h-11 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              ) : (
                <label className="flex flex-col items-center gap-1.5 px-4 py-6 rounded-lg border border-dashed border-white/20 text-sm text-gray-400 hover:border-blue-500/50 hover:text-gray-200 cursor-pointer focus-within:ring-2 focus-within:ring-blue-500/50">
                  <ImagePlus className="w-6 h-6" />
                  {opening ? 'Ouverture de l\'image…' : 'Ajouter une image'}
                  <span className="text-xs text-gray-500 text-center">JPG, PNG ou WebP. Une grande image se recadre en {CROP_SIZE} × {CROP_SIZE}.</span>
                  <input type="file" accept={IMAGE_TYPES.join(',')} onChange={pickImage} disabled={opening} className="sr-only" />
                </label>
              )}
              {imageError && <p role="alert" className="text-sm text-red-400">{imageError}</p>}
            </div>
          )}

          {/* Service à commander */}
          <div className="space-y-1.5">
            <label htmlFor="forum-product" className="text-sm font-semibold text-gray-300">
              Service à commander <span className="font-normal text-gray-500">(facultatif)</span>
            </label>
            <p className="text-xs text-gray-500">Un bouton « Commander » s'affichera sous la publication.</p>
            <ProductPicker id="forum-product" value={product} onChange={setProduct} disabled={submitting} />
          </div>

          {error && (
            <p className="text-sm" style={{ color: '#f87171' }}>{error}</p>
          )}

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => navigate(`/forum/${slug}`)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm rounded-lg border transition-colors"
              style={{
                borderColor: 'rgba(255,255,255,0.15)',
                color: '#d1d5db',
                background: 'rgba(255,255,255,0.03)',
              }}
            >
              <ArrowLeft className="w-4 h-4" /> Annuler
            </button>
            <button
              type="submit"
              disabled={submitting || !title.trim() || !body.trim()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold text-white transition-opacity disabled:opacity-50 disabled:cursor-not-allowed hover:opacity-90"
              style={{ background: 'linear-gradient(135deg,#2563eb,#7c3aed)' }}
            >
              <Send className="w-4 h-4" />
              {submitting ? 'Publication…' : 'Publier le sujet'}
            </button>
          </div>
        </form>

        {/* Hors du formulaire : Entrée dans le recadrage ne doit pas publier. */}
        {cropping && (
          <ImageCropper image={cropping.source} initialView={cropping.view} onCancel={() => setCropping(null)} onDone={keepCrop} />
        )}
      </div>
    </div>
  );
};

export default ForumNewThreadPage;
