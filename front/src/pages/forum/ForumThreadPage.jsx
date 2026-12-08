// src/pages/forum/ForumThreadPage.jsx
import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Lock, Pin, Send, ChevronLeft, ChevronRight as ChevronRightIcon } from 'lucide-react';
import forumService from '../../services/forumService';
import useAuth from '../../hooks/useAuth';

const formatDate = (d) => d
  ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : '';

const Avatar = ({ name }) => (
  <div
    className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0"
    style={{ background: 'linear-gradient(135deg,#2563eb,#7c3aed)' }}
  >
    <span className="text-white text-sm font-bold">{name?.charAt(0)?.toUpperCase() || '?'}</span>
  </div>
);

const RoleBadge = ({ role }) => {
  if (role === 'admin')
    return (
      <span
        className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
        style={{ background: 'rgba(239,68,68,0.15)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' }}
      >
        Admin
      </span>
    );
  if (role === 'utilisateur-employer')
    return (
      <span
        className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
        style={{ background: 'rgba(139,92,246,0.15)', color: '#a78bfa', border: '1px solid rgba(139,92,246,0.3)' }}
      >
        Employé
      </span>
    );
  return null;
};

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

const ForumThreadPage = () => {
  const { id }   = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [data, setData]           = useState(null);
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
    <div style={{ background: '#070b1a', minHeight: '100vh' }}>
      <div className="max-w-3xl mx-auto px-4 py-10">
        <div
          className="p-4 rounded-xl border text-sm"
          style={{ background: 'rgba(239,68,68,0.1)', borderColor: 'rgba(239,68,68,0.3)', color: '#f87171' }}
        >
          {error}
        </div>
      </div>
    </div>
  );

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
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-2 text-xs text-gray-500">
          <button
            onClick={() => navigate('/forum')}
            className="hover:text-blue-400 flex items-center gap-1 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Forum
          </button>
          {thread?.category && (
            <>
              <span>/</span>
              <Link
                to={`/forum/${thread.category.slug}`}
                className="hover:text-blue-400 transition-colors"
              >
                {thread.category.name}
              </Link>
            </>
          )}
          {thread && (
            <>
              <span>/</span>
              <span className="text-gray-300 truncate max-w-[200px]">{thread.title}</span>
            </>
          )}
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 py-8 space-y-5">

        {loading && !data ? (
          <div className="space-y-4">
            {[1,2,3].map(i => (
              <div
                key={i}
                className="rounded-xl animate-pulse"
                style={{ height: i === 1 ? 140 : 80, background: 'rgba(255,255,255,0.04)' }}
              />
            ))}
          </div>
        ) : (
          <>
            {/* Post principal */}
            {thread && (
              <div
                className="rounded-xl border p-6 space-y-4"
                style={{
                  background: 'rgba(255,255,255,0.03)',
                  borderColor: 'rgba(255,255,255,0.08)',
                }}
              >
                {/* badges + title */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    {thread.isPinned && <Pin className="w-4 h-4 text-amber-500" />}
                    {thread.isClosed && <Lock className="w-4 h-4 text-gray-500" />}
                    {thread.type && <TypeBadge type={thread.type} />}
                  </div>
                  <h1 className="text-xl font-bold text-white leading-snug">{thread.title}</h1>
                </div>

                {/* author */}
                <div className="flex items-center gap-2.5">
                  <Avatar name={thread.author?.name} />
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-semibold text-gray-200">{thread.author?.name}</span>
                    <RoleBadge role={thread.author?.role} />
                    <span className="text-xs text-gray-500">{formatDate(thread.createdAt)}</span>
                  </div>
                </div>

                {/* body */}
                <p className="text-gray-300 leading-relaxed whitespace-pre-wrap text-sm">
                  {thread.body}
                </p>
              </div>
            )}

            {/* Réponses */}
            {replies.length > 0 && (
              <div className="space-y-3">
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  {pagination.total ?? replies.length} réponse{(pagination.total ?? replies.length) !== 1 ? 's' : ''}
                </p>
                {replies.map(reply => (
                  <div
                    key={reply._id}
                    className="rounded-xl border p-4 space-y-3"
                    style={{
                      background: 'rgba(255,255,255,0.03)',
                      borderColor: 'rgba(255,255,255,0.07)',
                    }}
                  >
                    <div className="flex items-center gap-2.5">
                      <Avatar name={reply.author?.name} />
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-semibold text-gray-200">{reply.author?.name}</span>
                        <RoleBadge role={reply.author?.role} />
                        <span className="text-xs text-gray-500">{formatDate(reply.createdAt)}</span>
                      </div>
                    </div>
                    <p className="text-gray-300 leading-relaxed whitespace-pre-wrap text-sm pl-11">
                      {reply.body}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Pagination réponses */}
            {pagination.pages > 1 && (
              <div className="flex items-center justify-between">
                <button
                  onClick={() => load(page - 1)}
                  disabled={page <= 1}
                  className="inline-flex items-center gap-1 px-3 py-2 text-sm rounded-lg border transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{ borderColor: 'rgba(255,255,255,0.15)', color: '#d1d5db', background: 'rgba(255,255,255,0.03)' }}
                >
                  <ChevronLeft className="w-4 h-4" /> Précédent
                </button>
                <span className="text-sm text-gray-500">Page {page} / {pagination.pages}</span>
                <button
                  onClick={() => load(page + 1)}
                  disabled={page >= pagination.pages}
                  className="inline-flex items-center gap-1 px-3 py-2 text-sm rounded-lg border transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{ borderColor: 'rgba(255,255,255,0.15)', color: '#d1d5db', background: 'rgba(255,255,255,0.03)' }}
                >
                  Suivant <ChevronRightIcon className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Formulaire réponse */}
            {user && thread && !thread.isClosed && (
              <form
                onSubmit={handleReply}
                className="rounded-xl border p-5 space-y-3"
                style={{
                  background: 'rgba(255,255,255,0.03)',
                  borderColor: 'rgba(255,255,255,0.08)',
                }}
              >
                <p className="text-sm font-semibold text-gray-300">Votre réponse</p>
                <textarea
                  ref={textareaRef}
                  value={replyBody}
                  onChange={e => setReplyBody(e.target.value)}
                  rows={4}
                  placeholder="Rédigez votre réponse..."
                  className="w-full px-3 py-2.5 rounded-lg text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                  style={{
                    background: 'rgba(255,255,255,0.05)',
                    border: '1px solid rgba(255,255,255,0.1)',
                    color: '#e5e7eb',
                  }}
                />
                {replyError && (
                  <p className="text-sm" style={{ color: '#f87171' }}>{replyError}</p>
                )}
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={sending || !replyBody.trim()}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-semibold text-white transition-opacity disabled:opacity-50 disabled:cursor-not-allowed hover:opacity-90"
                    style={{ background: 'linear-gradient(135deg,#2563eb,#7c3aed)' }}
                  >
                    <Send className="w-4 h-4" />
                    {sending ? 'Envoi…' : 'Répondre'}
                  </button>
                </div>
              </form>
            )}

            {thread?.isClosed && (
              <div
                className="flex items-center gap-2 p-4 rounded-xl border text-sm text-gray-400"
                style={{
                  background: 'rgba(255,255,255,0.03)',
                  borderColor: 'rgba(255,255,255,0.08)',
                }}
              >
                <Lock className="w-4 h-4 flex-shrink-0" /> Cette discussion est fermée.
              </div>
            )}

            {!user && (
              <div
                className="p-4 rounded-xl border text-sm text-center"
                style={{
                  background: 'rgba(59,130,246,0.08)',
                  borderColor: 'rgba(59,130,246,0.25)',
                  color: '#93c5fd',
                }}
              >
                <Link to="/login" className="font-semibold hover:underline">
                  Connectez-vous
                </Link>{' '}
                pour participer à la discussion.
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default ForumThreadPage;
