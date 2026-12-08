// src/pages/forum/ForumNewThreadPage.jsx
import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Send } from 'lucide-react';
import forumService from '../../services/forumService';
import useAuth from '../../hooks/useAuth';

const TYPE_OPTIONS = [
  { value: 'question',   label: '❓ Question',    desc: 'Posez une question à la communauté' },
  { value: 'discussion', label: '💬 Discussion',  desc: 'Lancez une discussion ouverte' },
  { value: 'tutorial',   label: '📖 Tutoriel',    desc: 'Partagez un guide ou astuce' },
];

const ForumNewThreadPage = () => {
  const { slug }   = useParams();
  const navigate   = useNavigate();
  const { user }   = useAuth();

  const [category, setCategory] = useState(null);
  const [title, setTitle]       = useState('');
  const [body, setBody]         = useState('');
  const [type, setType]         = useState('question');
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
        type,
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
      </div>
    </div>
  );
};

export default ForumNewThreadPage;
