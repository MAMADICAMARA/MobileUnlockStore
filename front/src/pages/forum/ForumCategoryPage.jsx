// src/pages/forum/ForumCategoryPage.jsx
import { useState, useEffect, useCallback } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { MessageSquare, PlusCircle, Pin, Lock, ChevronLeft, ChevronRight as ChevronRightIcon, ArrowLeft } from 'lucide-react';
import forumService from '../../services/forumService';
import useAuth from '../../hooks/useAuth';

const formatDate = (d) => d
  ? new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })
  : '';

const ForumCategoryPage = () => {
  const { slug }     = useParams();
  const navigate     = useNavigate();
  const { user }     = useAuth();

  const [data, setData]       = useState(null); // { category, threads, pagination }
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
    <div className="max-w-4xl mx-auto px-4 py-10 space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
        <button onClick={() => navigate('/forum')} className="hover:text-blue-600 dark:hover:text-blue-400 flex items-center gap-1">
          <ArrowLeft className="w-3.5 h-3.5" /> Forum
        </button>
        {category && <><span>/</span><span className="text-gray-700 dark:text-gray-200 font-medium">{category.name}</span></>}
      </div>

      {/* Header catégorie */}
      {category && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{category.name}</h1>
            {category.description && <p className="text-gray-500 dark:text-gray-400 mt-1">{category.description}</p>}
          </div>
          {user && (
            <Link
              to={`/forum/${slug}/new`}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-medium text-sm transition-colors flex-shrink-0"
            >
              <PlusCircle className="w-4 h-4" /> Nouveau sujet
            </Link>
          )}
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 rounded-xl border border-red-200 dark:border-red-800">
          {error}
        </div>
      )}

      {/* Liste fils */}
      <div className="divide-y divide-gray-100 dark:divide-white/10 rounded-xl border border-gray-200 dark:border-white/10 overflow-hidden bg-white dark:bg-white/5">
        {loading ? (
          [1,2,3,4].map(i => <div key={i} className="h-16 bg-gray-50 dark:bg-white/5 animate-pulse" />)
        ) : threads.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <MessageSquare className="w-10 h-10 mx-auto mb-3 opacity-30" />
            <p>Aucune discussion pour l'instant. Soyez le premier !</p>
          </div>
        ) : (
          threads.map(thread => (
            <Link
              key={thread._id}
              to={`/forum/thread/${thread._id}`}
              className="flex items-start gap-3 px-5 py-4 hover:bg-gray-50 dark:hover:bg-white/8 transition-colors group"
            >
              <div className={`mt-0.5 w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${
                thread.isClosed ? 'bg-gray-100 dark:bg-gray-700' : 'bg-blue-50 dark:bg-blue-500/20'
              }`}>
                <MessageSquare className={`w-4 h-4 ${thread.isClosed ? 'text-gray-400' : 'text-blue-500 dark:text-blue-400'}`} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  {thread.isPinned && <Pin className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />}
                  {thread.isClosed && <Lock className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />}
                  <span className="font-semibold text-gray-900 dark:text-white truncate group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                    {thread.title}
                  </span>
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  par <span className="font-medium">{thread.author?.name || 'Anonyme'}</span>
                  {' · '}{formatDate(thread.createdAt)}
                </p>
              </div>
              <div className="text-right flex-shrink-0">
                <p className="text-sm font-semibold text-gray-700 dark:text-gray-300">{thread.replyCount ?? 0}</p>
                <p className="text-xs text-gray-400">réponse{thread.replyCount !== 1 ? 's' : ''}</p>
              </div>
            </Link>
          ))
        )}
      </div>

      {/* Pagination */}
      {!loading && pagination.pages > 1 && (
        <div className="flex items-center justify-between">
          <button onClick={() => load(page - 1)} disabled={page <= 1}
            className="inline-flex items-center gap-1 px-3 py-2 text-sm text-gray-600 dark:text-gray-300 border border-gray-300 dark:border-white/20 rounded-lg hover:bg-gray-50 dark:hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
            <ChevronLeft className="w-4 h-4" /> Précédent
          </button>
          <span className="text-sm text-gray-500 dark:text-gray-400">Page {page} / {pagination.pages}</span>
          <button onClick={() => load(page + 1)} disabled={page >= pagination.pages}
            className="inline-flex items-center gap-1 px-3 py-2 text-sm text-gray-600 dark:text-gray-300 border border-gray-300 dark:border-white/20 rounded-lg hover:bg-gray-50 dark:hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
            Suivant <ChevronRightIcon className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};

export default ForumCategoryPage;
