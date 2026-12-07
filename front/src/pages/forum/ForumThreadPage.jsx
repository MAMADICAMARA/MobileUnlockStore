// src/pages/forum/ForumThreadPage.jsx
import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Lock, Pin, Send, ChevronLeft, ChevronRight as ChevronRightIcon, User } from 'lucide-react';
import forumService from '../../services/forumService';
import useAuth from '../../hooks/useAuth';

const formatDate = (d) => d
  ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : '';

const Avatar = ({ name }) => (
  <div className="w-9 h-9 rounded-full bg-gradient-to-br from-blue-500 to-purple-500 flex items-center justify-center flex-shrink-0">
    <span className="text-white text-sm font-bold">{name?.charAt(0)?.toUpperCase() || '?'}</span>
  </div>
);

const RoleBadge = ({ role }) => {
  if (role === 'admin') return (
    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400">Admin</span>
  );
  if (role === 'utilisateur-employer') return (
    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-400">Employé</span>
  );
  return null;
};

const ForumThreadPage = () => {
  const { id }   = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [data, setData]           = useState(null); // { thread, replies, pagination }
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState('');
  const [page, setPage]           = useState(1);
  const [replyBody, setReplyBody] = useState('');
  const [sending, setSending]     = useState(false);
  const [replyError, setReplyError] = useState('');
  const textareaRef = useRef(null);

  const load = useCallback((p = 1) => {
    setLoading(true);
    forumService.getThread(id, { page: p, limit: 20 })
      .then(res => { setData(res.data?.data || null); setPage(p); })
      .catch(() => setError('Impossible de charger la discussion.'))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => { load(1); }, [load]);

  const handleReply = async (e) => {
    e.preventDefault();
    if (!replyBody.trim()) return;
    setSending(true);
    setReplyError('');
    try {
      await forumService.createReply(id, { body: replyBody.trim() });
      setReplyBody('');
      // Recharger la dernière page pour afficher la nouvelle réponse
      const lastPage = data?.pagination?.pages || 1;
      load(lastPage);
    } catch (err) {
      setReplyError(err?.message || 'Impossible d\'envoyer la réponse.');
    } finally {
      setSending(false);
    }
  };

  const { thread, replies = [], pagination = {} } = data || {};

  if (error) return (
    <div className="max-w-3xl mx-auto px-4 py-10">
      <div className="p-4 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 rounded-xl">{error}</div>
    </div>
  );

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
        <button onClick={() => navigate('/forum')} className="hover:text-blue-600 dark:hover:text-blue-400">Forum</button>
        {thread?.category && (
          <>
            <span>/</span>
            <Link to={`/forum/${thread.category.slug}`} className="hover:text-blue-600 dark:hover:text-blue-400">
              {thread.category.name}
            </Link>
          </>
        )}
      </div>

      {loading && !data ? (
        <div className="space-y-4">
          <div className="h-32 rounded-xl bg-gray-100 dark:bg-white/5 animate-pulse" />
          {[1,2].map(i => <div key={i} className="h-20 rounded-xl bg-gray-100 dark:bg-white/5 animate-pulse" />)}
        </div>
      ) : (
        <>
          {/* Post principal */}
          {thread && (
            <div className="bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 rounded-xl p-5 space-y-3">
              <div className="flex items-start gap-2 flex-wrap">
                {thread.isPinned && <Pin className="w-4 h-4 text-amber-500 mt-0.5" />}
                {thread.isClosed && <Lock className="w-4 h-4 text-gray-400 mt-0.5" />}
                <h1 className="text-xl font-bold text-gray-900 dark:text-white leading-tight">{thread.title}</h1>
              </div>
              <div className="flex items-center gap-2">
                <Avatar name={thread.author?.name} />
                <div>
                  <span className="text-sm font-medium text-gray-800 dark:text-gray-200">{thread.author?.name}</span>
                  <RoleBadge role={thread.author?.role} />
                  <span className="text-xs text-gray-400 ml-1">{formatDate(thread.createdAt)}</span>
                </div>
              </div>
              <p className="text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-wrap">{thread.body}</p>
            </div>
          )}

          {/* Réponses */}
          {replies.length > 0 && (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                {pagination.total ?? replies.length} réponse{(pagination.total ?? replies.length) !== 1 ? 's' : ''}
              </p>
              {replies.map(reply => (
                <div key={reply._id} className="bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 rounded-xl p-4 space-y-2">
                  <div className="flex items-center gap-2">
                    <Avatar name={reply.author?.name} />
                    <div>
                      <span className="text-sm font-medium text-gray-800 dark:text-gray-200">{reply.author?.name}</span>
                      <RoleBadge role={reply.author?.role} />
                      <span className="text-xs text-gray-400 ml-1">{formatDate(reply.createdAt)}</span>
                    </div>
                  </div>
                  <p className="text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-wrap pl-11">{reply.body}</p>
                </div>
              ))}
            </div>
          )}

          {/* Pagination réponses */}
          {pagination.pages > 1 && (
            <div className="flex items-center justify-between">
              <button onClick={() => load(page - 1)} disabled={page <= 1}
                className="inline-flex items-center gap-1 px-3 py-2 text-sm border border-gray-300 dark:border-white/20 rounded-lg hover:bg-gray-50 dark:hover:bg-white/10 disabled:opacity-40 transition-colors">
                <ChevronLeft className="w-4 h-4" /> Précédent
              </button>
              <span className="text-sm text-gray-500 dark:text-gray-400">Page {page} / {pagination.pages}</span>
              <button onClick={() => load(page + 1)} disabled={page >= pagination.pages}
                className="inline-flex items-center gap-1 px-3 py-2 text-sm border border-gray-300 dark:border-white/20 rounded-lg hover:bg-gray-50 dark:hover:bg-white/10 disabled:opacity-40 transition-colors">
                Suivant <ChevronRightIcon className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Formulaire réponse */}
          {user && thread && !thread.isClosed && (
            <form onSubmit={handleReply} className="space-y-3 bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 rounded-xl p-4">
              <p className="text-sm font-semibold text-gray-700 dark:text-gray-300">Votre réponse</p>
              <textarea
                ref={textareaRef}
                value={replyBody}
                onChange={e => setReplyBody(e.target.value)}
                rows={4}
                placeholder="Rédigez votre réponse..."
                className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-white/20 bg-white dark:bg-white/5 text-gray-800 dark:text-gray-200 placeholder-gray-400 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {replyError && <p className="text-sm text-red-600 dark:text-red-400">{replyError}</p>}
              <div className="flex justify-end">
                <button type="submit" disabled={sending || !replyBody.trim()}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
                  <Send className="w-4 h-4" />
                  {sending ? 'Envoi…' : 'Répondre'}
                </button>
              </div>
            </form>
          )}

          {thread?.isClosed && (
            <div className="flex items-center gap-2 p-3 bg-gray-50 dark:bg-white/5 rounded-xl text-sm text-gray-500 dark:text-gray-400 border border-gray-200 dark:border-white/10">
              <Lock className="w-4 h-4" /> Cette discussion est fermée.
            </div>
          )}

          {!user && (
            <div className="p-4 bg-blue-50 dark:bg-blue-900/20 rounded-xl border border-blue-200 dark:border-blue-800 text-sm text-center text-blue-700 dark:text-blue-300">
              <Link to="/login" className="font-semibold hover:underline">Connectez-vous</Link> pour participer à la discussion.
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default ForumThreadPage;
