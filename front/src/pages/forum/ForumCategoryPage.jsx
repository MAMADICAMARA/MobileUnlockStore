// src/pages/forum/ForumCategoryPage.jsx
import { useState, useEffect, useCallback } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { MessageSquare, PlusCircle, Pin, Lock, ChevronLeft, ChevronRight as ChevronRightIcon, ArrowLeft } from 'lucide-react';
import forumService from '../../services/forumService';
import useAuth from '../../hooks/useAuth';

const formatDate = (d) => d
  ? new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })
  : '';

const BADGE = {
  question:   { label: '❓ Question',   bg: 'rgba(59,130,246,0.15)',  color: '#60a5fa',  border: 'rgba(59,130,246,0.3)'  },
  tutorial:   { label: '📖 Tutoriel',   bg: 'rgba(139,92,246,0.15)', color: '#a78bfa',  border: 'rgba(139,92,246,0.3)'  },
  discussion: { label: '💬 Discussion', bg: 'rgba(249,115,22,0.15)', color: '#fb923c',  border: 'rgba(249,115,22,0.3)'  },
  solved:     { label: '✅ Résolu',     bg: 'rgba(16,185,129,0.15)', color: '#34d399',  border: 'rgba(16,185,129,0.3)'  },
};

const TypeBadge = ({ type }) => {
  const b = BADGE[type];
  if (!b) return null;
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium"
      style={{ background: b.bg, color: b.color, border: `1px solid ${b.border}` }}
    >
      {b.label}
    </span>
  );
};

const ForumCategoryPage = () => {
  const { slug }     = useParams();
  const navigate     = useNavigate();
  const { user }     = useAuth();

  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState('');
  const [page, setPage]       = useState(1);

  const load = useCallback((p = 1) => {
    setLoading(true);
    forumService.getCategoryThreads(slug, { page: p, limit: 20 })
      .then(res => { setData(res.data?.data || null); setPage(p); })
      .catch(() => setError('Impossible de charger les discussions.'))
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(() => { load(1); }, [load]);

  const { category, threads = [], pagination = {} } = data || {};

  return (
    <div style={{ background: '#070b1a', minHeight: '100vh' }}>

      {/* ── Category sub-header ── */}
      <div
        className="relative"
        style={{
          background: 'linear-gradient(135deg,#0d1526,#111827,#0d1526)',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: 'radial-gradient(ellipse 50% 40% at 50% -10%, rgba(139,92,246,0.12), transparent)',
          }}
        />
        <div className="relative max-w-5xl mx-auto px-4 py-8">
          {/* breadcrumb */}
          <div className="flex items-center gap-2 text-xs text-gray-500 mb-4">
            <button
              onClick={() => navigate('/forum')}
              className="hover:text-blue-400 flex items-center gap-1 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Forum
            </button>
            {category && (
              <>
                <span>/</span>
                <span style={{ color: '#e5e7eb' }}>{category.name}</span>
              </>
            )}
          </div>

          {category && (
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold text-white mb-1">{category.name}</h1>
                {category.description && (
                  <p className="text-gray-400 text-sm">{category.description}</p>
                )}
              </div>
              {user && (
                <Link
                  to={`/forum/${slug}/new`}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm text-white flex-shrink-0 transition-opacity hover:opacity-90"
                  style={{ background: 'linear-gradient(135deg,#2563eb,#7c3aed)' }}
                >
                  <PlusCircle className="w-4 h-4" /> Nouveau sujet
                </Link>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Content ── */}
      <div className="max-w-5xl mx-auto px-4 py-8 space-y-4">

        {error && (
          <div
            className="p-4 rounded-xl border text-sm"
            style={{
              background: 'rgba(239,68,68,0.1)',
              borderColor: 'rgba(239,68,68,0.3)',
              color: '#f87171',
            }}
          >
            {error}
          </div>
        )}

        {/* Thread list */}
        <div
          className="rounded-xl border overflow-hidden"
          style={{
            background: 'rgba(255,255,255,0.02)',
            borderColor: 'rgba(255,255,255,0.08)',
          }}
        >
          {loading ? (
            [1,2,3,4].map(i => (
              <div
                key={i}
                className="h-20 animate-pulse"
                style={{ background: 'rgba(255,255,255,0.03)', borderBottom: '1px solid rgba(255,255,255,0.05)' }}
              />
            ))
          ) : threads.length === 0 ? (
            <div className="text-center py-16 text-gray-500">
              <MessageSquare className="w-10 h-10 mx-auto mb-3 opacity-30" />
              <p>Aucune discussion pour l'instant. Soyez le premier !</p>
            </div>
          ) : (
            threads.map((thread, idx) => (
              <Link
                key={thread._id}
                to={`/forum/thread/${thread._id}`}
                className="group flex items-start gap-4 px-5 py-4 transition-colors"
                style={{
                  borderBottom: idx < threads.length - 1 ? '1px solid rgba(255,255,255,0.05)' : 'none',
                }}
                onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.04)'; }}
                onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
              >
                {/* vote column (mockup pattern) */}
                <div
                  className="flex-shrink-0 flex flex-col items-center justify-center w-12 h-12 rounded-lg"
                  style={{ background: 'rgba(255,255,255,0.04)' }}
                >
                  <span className="text-sm font-bold" style={{ color: '#3b82f6' }}>
                    {thread.replyCount ?? 0}
                  </span>
                  <span className="text-[9px] text-gray-500 uppercase tracking-wide">rép.</span>
                </div>

                {/* main */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    {thread.isPinned && <Pin className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />}
                    {thread.isClosed && <Lock className="w-3.5 h-3.5 text-gray-500 flex-shrink-0" />}
                    {thread.type && <TypeBadge type={thread.type} />}
                    <span className="font-semibold text-white group-hover:text-blue-400 transition-colors truncate">
                      {thread.title}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500">
                    par <span className="text-gray-400 font-medium">{thread.author?.name || 'Anonyme'}</span>
                    {' · '}{formatDate(thread.createdAt)}
                  </p>
                </div>
              </Link>
            ))
          )}
        </div>

        {/* Pagination */}
        {!loading && pagination.pages > 1 && (
          <div className="flex items-center justify-between">
            <button
              onClick={() => load(page - 1)}
              disabled={page <= 1}
              className="inline-flex items-center gap-1 px-3 py-2 text-sm rounded-lg border transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                borderColor: 'rgba(255,255,255,0.15)',
                color: '#d1d5db',
                background: 'rgba(255,255,255,0.03)',
              }}
            >
              <ChevronLeft className="w-4 h-4" /> Précédent
            </button>
            <span className="text-sm text-gray-500">Page {page} / {pagination.pages}</span>
            <button
              onClick={() => load(page + 1)}
              disabled={page >= pagination.pages}
              className="inline-flex items-center gap-1 px-3 py-2 text-sm rounded-lg border transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                borderColor: 'rgba(255,255,255,0.15)',
                color: '#d1d5db',
                background: 'rgba(255,255,255,0.03)',
              }}
            >
              Suivant <ChevronRightIcon className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default ForumCategoryPage;
