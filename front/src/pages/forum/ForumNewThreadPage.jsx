// src/pages/forum/ForumNewThreadPage.jsx
import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Send } from 'lucide-react';
import forumService from '../../services/forumService';
import useAuth from '../../hooks/useAuth';

const ForumNewThreadPage = () => {
  const { slug }   = useParams();
  const navigate   = useNavigate();
  const { user }   = useAuth();

  const [category, setCategory] = useState(null);
  const [title, setTitle]       = useState('');
  const [body, setBody]         = useState('');
  const [error, setError]       = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Redirige si non connecté
  useEffect(() => {
    if (!user) navigate('/login');
  }, [user, navigate]);

  // Charge la catégorie pour récupérer son _id
  useEffect(() => {
    forumService.getCategories()
      .then(res => {
        const cats = res.data?.data || [];
        const found = cats.find(c => c.slug === slug);
        if (!found) navigate('/forum');
        else setCategory(found);
      })
      .catch(() => navigate('/forum'));
  }, [slug, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) {
      setError('Le titre et le contenu sont requis.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const res = await forumService.createThread({
        title:      title.trim(),
        body:       body.trim(),
        categoryId: category._id,
      });
      navigate(`/forum/thread/${res.data.data._id}`);
    } catch (err) {
      setError(err?.message || 'Impossible de créer la discussion.');
      setSubmitting(false);
    }
  };

  if (!category) return null;

  return (
    <div className="max-w-2xl mx-auto px-4 py-10 space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
        <Link to="/forum" className="hover:text-blue-600 dark:hover:text-blue-400">Forum</Link>
        <span>/</span>
        <Link to={`/forum/${slug}`} className="hover:text-blue-600 dark:hover:text-blue-400">{category.name}</Link>
        <span>/</span>
        <span className="text-gray-700 dark:text-gray-200">Nouveau sujet</span>
      </div>

      <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Nouveau sujet</h1>

      <form onSubmit={handleSubmit} className="space-y-5 bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 rounded-xl p-6">
        {/* Titre */}
        <div className="space-y-1.5">
          <label className="text-sm font-semibold text-gray-700 dark:text-gray-300">Titre <span className="text-red-500">*</span></label>
          <input
            type="text"
            value={title}
            onChange={e => setTitle(e.target.value)}
            maxLength={200}
            placeholder="Titre de votre sujet..."
            className="w-full px-3 py-2.5 rounded-lg border border-gray-300 dark:border-white/20 bg-white dark:bg-white/5 text-gray-800 dark:text-gray-200 placeholder-gray-400 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <p className="text-xs text-gray-400 text-right">{title.length}/200</p>
        </div>

        {/* Contenu */}
        <div className="space-y-1.5">
          <label className="text-sm font-semibold text-gray-700 dark:text-gray-300">Contenu <span className="text-red-500">*</span></label>
          <textarea
            value={body}
            onChange={e => setBody(e.target.value)}
            maxLength={10000}
            rows={8}
            placeholder="Décrivez votre question ou sujet en détail..."
            className="w-full px-3 py-2.5 rounded-lg border border-gray-300 dark:border-white/20 bg-white dark:bg-white/5 text-gray-800 dark:text-gray-200 placeholder-gray-400 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <p className="text-xs text-gray-400 text-right">{body.length}/10 000</p>
        </div>

        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

        <div className="flex items-center justify-between pt-2">
          <button type="button" onClick={() => navigate(`/forum/${slug}`)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm text-gray-600 dark:text-gray-300 border border-gray-300 dark:border-white/20 rounded-lg hover:bg-gray-50 dark:hover:bg-white/10 transition-colors">
            <ArrowLeft className="w-4 h-4" /> Annuler
          </button>
          <button type="submit" disabled={submitting || !title.trim() || !body.trim()}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
            <Send className="w-4 h-4" />
            {submitting ? 'Publication…' : 'Publier le sujet'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default ForumNewThreadPage;
