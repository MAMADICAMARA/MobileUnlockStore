// Publication du forum façon Facebook : auteur, titre, texte, image ou vidéo,
// puis J'aime / Répondre / Noter / Plus. Les réponses s'ouvrent sous la carte.
// `full` : page de la publication (texte entier, réponses ouvertes, pas de bouton Plus).
import { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock, Maximize2, MessageCircle, Pin, Play, Send, ShoppingCart, Star, ThumbsUp } from 'lucide-react';
import forumService from '../../services/forumService';
import useAuth from '../../hooks/useAuth';
import ForumProduct from './ForumProduct';
import ProductPicker from './ProductPicker';
import { youtubeEmbedUrl, youtubeThumbnail } from '../../utils/youtube';

const REPLIES_IN_FEED = 4;
const REPLIES_IN_PAGE = 20;
const LONG_TEXT = 400;

const formatDate = (d) => d
  ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : '';

const TYPES = {
  question:   { label: '❓ Question',   className: 'bg-blue-500/15 text-blue-400 border-blue-500/30' },
  tutorial:   { label: '📖 Tutoriel',   className: 'bg-violet-500/15 text-violet-400 border-violet-500/30' },
  discussion: { label: '💬 Discussion', className: 'bg-orange-500/15 text-orange-400 border-orange-500/30' },
};

const ROLES = {
  admin:                  { label: 'Admin',   className: 'bg-red-500/15 text-red-400 border-red-500/30' },
  'utilisateur-employer': { label: 'Employé', className: 'bg-violet-500/15 text-violet-400 border-violet-500/30' },
};

const Badge = ({ item }) => item
  ? <span className={`px-1.5 py-0.5 rounded border text-[11px] font-semibold ${item.className}`}>{item.label}</span>
  : null;

const Avatar = ({ name, small }) => (
  <div className={`${small ? 'w-8 h-8 text-xs' : 'w-10 h-10 text-sm'} rounded-full flex items-center justify-center flex-shrink-0 font-bold text-white bg-gradient-to-br from-blue-600 to-violet-600`}>
    {name?.charAt(0)?.toUpperCase() || '?'}
  </div>
);

const Video = ({ id, title }) => {
  const [playing, setPlaying] = useState(false);
  return (
    <div className="relative aspect-video bg-black">
      {playing ? (
        <iframe
          src={youtubeEmbedUrl(id)}
          title={title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
          className="block w-full h-full"
        />
      ) : (
        <button type="button" onClick={() => setPlaying(true)} aria-label={`Lire la vidéo : ${title}`} className="group block w-full h-full">
          <img src={youtubeThumbnail(id)} alt="" loading="lazy" className="w-full h-full object-cover" />
          <span className="absolute inset-0 m-auto w-16 h-16 rounded-full bg-black/70 group-hover:bg-red-600 flex items-center justify-center transition-colors">
            <Play className="w-7 h-7 text-white fill-white ml-1" />
          </span>
        </button>
      )}
    </div>
  );
};

const Replies = ({ thread, user, pageSize, autoFocus, onSent }) => {
  const [replies, setReplies] = useState([]);
  const [page, setPage]       = useState(0);
  const [total, setTotal]     = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [text, setText]       = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError]     = useState('');
  const fieldRef = useRef(null);

  // Une réponse envoyée avant d'avoir tout chargé peut revenir dans une page suivante.
  const merge = (list, added) => {
    const known = new Set(added.map(r => r._id));
    return [...list.filter(r => !known.has(r._id)), ...added]
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  };

  const load = useCallback((p) => {
    setLoading(true);
    forumService.getThread(thread._id, { page: p, limit: pageSize })
      .then(res => {
        const { replies: list, pagination } = res.data.data;
        setReplies(current => merge(current, list));
        setPage(p);
        setTotal(pagination.total);
        setHasMore(p < pagination.pages);
      })
      .catch(err => setError(err?.message || 'Impossible de charger les réponses.'))
      .finally(() => setLoading(false));
  }, [thread._id, pageSize]);

  useEffect(() => { load(1); }, [load]);
  useEffect(() => { if (autoFocus) fieldRef.current?.focus(); }, [autoFocus]);

  const send = async (e) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    setError('');
    try {
      const res = await forumService.createReply(thread._id, { body: text.trim() });
      setReplies(current => merge(current, [res.data.data]));
      setTotal(n => n + 1);
      setText('');
      onSent();
    } catch (err) {
      setError(err?.message || 'Impossible d\'envoyer la réponse.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="border-t border-white/10 px-4 py-4 space-y-3">
      {replies.map(reply => (
        <div key={reply._id} className="flex items-start gap-2.5">
          <Avatar name={reply.author?.name} small />
          <div className="min-w-0">
            <div className="rounded-2xl bg-white/[0.07] px-3.5 py-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-sm font-semibold text-gray-100 break-words min-w-0">{reply.author?.name || 'Anonyme'}</span>
                <Badge item={ROLES[reply.author?.role]} />
              </div>
              <p className="text-sm text-gray-300 whitespace-pre-wrap break-words">{reply.body}</p>
            </div>
            <span className="text-xs text-gray-500 pl-3.5">{formatDate(reply.createdAt)}</span>
          </div>
        </div>
      ))}

      {loading && <p className="text-sm text-gray-500">Chargement des réponses…</p>}
      {!loading && hasMore && (
        <button type="button" onClick={() => load(page + 1)} className="min-h-[44px] text-sm font-semibold text-blue-400 hover:underline">
          Voir plus de réponses ({Math.max(1, total - replies.length)})
        </button>
      )}

      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}

      {thread.isClosed ? (
        <p className="flex items-center gap-2 text-sm text-gray-400"><Lock className="w-4 h-4" /> Cette discussion est fermée.</p>
      ) : user ? (
        <form onSubmit={send} className="flex items-end gap-2">
          <textarea
            ref={fieldRef}
            value={text}
            onChange={e => { setText(e.target.value); setError(''); }}
            rows={2}
            maxLength={5000}
            aria-label="Votre réponse"
            placeholder="Écrivez une réponse…"
            className="flex-1 min-w-0 px-3.5 py-2.5 rounded-2xl bg-white/[0.07] border border-white/10 text-sm text-gray-100 placeholder:text-gray-500 resize-y focus:outline-none focus:ring-2 focus:ring-blue-500/50"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
            aria-label="Envoyer la réponse"
            className="w-11 h-11 rounded-full flex-shrink-0 flex items-center justify-center text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      ) : (
        <p className="text-sm text-gray-400">
          <Link to="/login" className="font-semibold text-blue-400 hover:underline">Connectez-vous</Link> pour participer à la discussion.
        </p>
      )}
    </div>
  );
};

const ForumPost = ({ thread, full = false, showCategory = false }) => {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [stats, setStats] = useState({
    likeCount:   thread.likeCount   || 0,
    ratingCount: thread.ratingCount || 0,
    ratingSum:   thread.ratingSum   || 0,
    replyCount:  thread.replyCount  || 0,
    myLike:      !!thread.myLike,
    myRating:    thread.myRating    || 0,
  });
  const [showReplies, setShowReplies] = useState(full);
  const [showStars, setShowStars]     = useState(false);
  const [expanded, setExpanded]       = useState(full);
  const [product, setProduct]         = useState(thread.product || null);
  const [showPicker, setShowPicker]   = useState(false);
  const [busy, setBusy]               = useState(false);
  const [error, setError]             = useState('');

  const body   = thread.body || '';
  const isLong = body.length > LONG_TEXT;
  const isMine = Boolean(thread.isMine); // décidé par le serveur, qui n'envoie plus l'identifiant des membres

  const react = async (request) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await request();
      setStats(s => ({ ...s, ...res.data.data }));
    } catch (err) {
      setError(err?.message || 'Action impossible. Réessayez.');
    } finally {
      setBusy(false);
    }
  };

  const toggleLike = () => user
    ? react(() => forumService.likeThread(thread._id, !stats.myLike))
    : navigate('/login');

  const changeProduct = async (next) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await forumService.setThreadProduct(thread._id, next?._id || null);
      setProduct(res.data.data.product);
      if (next) setShowPicker(false);
    } catch (err) {
      setError(err?.message || 'Action impossible. Réessayez.');
    } finally {
      setBusy(false);
    }
  };

  const average = stats.ratingCount
    ? (stats.ratingSum / stats.ratingCount).toLocaleString('fr-FR', { maximumFractionDigits: 1 })
    : null;

  const action = 'flex-auto min-h-[44px] px-1 flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg text-xs sm:text-sm font-semibold hover:bg-white/[0.06] transition-colors disabled:opacity-60';

  return (
    <article className="rounded-xl border border-white/10 bg-white/[0.03] overflow-hidden">
      <div className="p-4 space-y-3">
        <div className="flex items-start gap-3">
          <Avatar name={thread.author?.name} />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-sm font-semibold text-gray-100 break-words min-w-0">{thread.author?.name || 'Anonyme'}</span>
              <Badge item={ROLES[thread.author?.role]} />
            </div>
            <span className="text-xs text-gray-500 break-words">
              {formatDate(thread.createdAt)}
              {showCategory && thread.category?.slug && (
                <> · <Link to={`/forum/${thread.category.slug}`} className="text-blue-400 hover:underline">{thread.category.name}</Link></>
              )}
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            {thread.isPinned && <Pin className="w-4 h-4 text-amber-500" aria-label="Épinglé" />}
            {thread.isClosed && <Lock className="w-4 h-4 text-gray-500" aria-label="Fermé" />}
            <Badge item={TYPES[thread.type]} />
          </div>
        </div>

        <h2 className="text-lg font-bold text-white leading-snug break-words">{thread.title}</h2>
        <p className="text-sm text-gray-300 leading-relaxed whitespace-pre-wrap break-words">
          {isLong && !expanded ? `${body.slice(0, LONG_TEXT).trimEnd()}… ` : body}
          {isLong && !expanded && (
            <button type="button" onClick={() => setExpanded(true)} className="font-semibold text-blue-400 hover:underline">Voir plus</button>
          )}
        </p>
      </div>

      {thread.imageUrl && (
        <a href={thread.imageUrl} target="_blank" rel="noopener noreferrer" aria-label="Ouvrir l'image en grand" className="block bg-black/40">
          <img src={thread.imageUrl} alt={thread.title} loading="lazy" className="block w-full max-h-[46rem] object-contain" />
        </a>
      )}
      {thread.youtubeId && <Video id={thread.youtubeId} title={thread.title} />}

      {product && <ForumProduct key={product._id} product={product} />}
      {(isMine || user?.role === 'admin') && (
        <div className="px-4">
          <button type="button" onClick={() => setShowPicker(v => !v)} aria-expanded={showPicker} className="min-h-[44px] inline-flex items-center gap-2 text-sm font-semibold text-emerald-400 hover:underline">
            <ShoppingCart className="w-4 h-4" /> {product ? 'Changer ou retirer le service' : 'Ajouter un service à commander'}
          </button>
          {showPicker && <ProductPicker value={product} onChange={changeProduct} disabled={busy} />}
        </div>
      )}

      <div className="flex items-center gap-x-4 gap-y-1 flex-wrap px-4 py-2.5 text-xs text-gray-400">
        <span className="inline-flex items-center gap-1"><ThumbsUp className="w-3.5 h-3.5 text-blue-400" /> {stats.likeCount}</span>
        <span className="inline-flex items-center gap-1">
          <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
          {average ? `${average} (${stats.ratingCount} note${stats.ratingCount > 1 ? 's' : ''})` : 'Pas encore noté'}
        </span>
        <button type="button" onClick={() => setShowReplies(true)} className="ml-auto py-1 hover:underline">
          {stats.replyCount} réponse{stats.replyCount > 1 ? 's' : ''}
        </button>
      </div>

      <div className="flex flex-wrap gap-1 mx-2 py-1 border-t border-white/10">
        <button type="button" onClick={toggleLike} disabled={busy} aria-pressed={stats.myLike} className={`${action} ${stats.myLike ? 'text-blue-400' : 'text-gray-400'}`}>
          <ThumbsUp className={`w-4 h-4 ${stats.myLike ? 'fill-blue-400' : ''}`} /> J'aime
        </button>
        <button type="button" onClick={() => setShowReplies(v => !v)} aria-expanded={showReplies} className={`${action} ${showReplies ? 'text-white' : 'text-gray-400'}`}>
          <MessageCircle className="w-4 h-4" /> Répondre
        </button>
        <button type="button" onClick={() => (user ? setShowStars(v => !v) : navigate('/login'))} aria-expanded={showStars} className={`${action} ${stats.myRating ? 'text-amber-400' : 'text-gray-400'}`}>
          <Star className={`w-4 h-4 ${stats.myRating ? 'fill-amber-400' : ''}`} /> Noter
        </button>
        {!full && (
          <Link to={`/forum/thread/${thread._id}`} aria-label={`Voir toute la publication : ${thread.title}`} className={`${action} text-gray-400`}>
            <Maximize2 className="w-4 h-4" /> Plus
          </Link>
        )}
      </div>

      {showStars && (
        <div className="flex items-center justify-center flex-wrap gap-1 px-4 py-2 border-t border-white/10">
          {isMine ? (
            <p className="text-sm text-gray-400">Vous ne pouvez pas noter votre propre publication.</p>
          ) : [1, 2, 3, 4, 5].map(n => (
            <button
              key={n}
              type="button"
              disabled={busy}
              onClick={() => react(() => forumService.rateThread(thread._id, n))}
              aria-label={`Donner ${n} étoile${n > 1 ? 's' : ''}`}
              aria-pressed={stats.myRating === n}
              className="w-11 h-11 flex items-center justify-center rounded-lg hover:bg-white/[0.06]"
            >
              <Star className={`w-6 h-6 ${n <= stats.myRating ? 'text-amber-400 fill-amber-400' : 'text-gray-500'}`} />
            </button>
          ))}
        </div>
      )}

      {error && <p role="alert" className="px-4 pb-3 text-sm text-red-400">{error}</p>}

      {showReplies && (
        <Replies
          thread={thread}
          user={user}
          pageSize={full ? REPLIES_IN_PAGE : REPLIES_IN_FEED}
          autoFocus={!full}
          onSent={() => setStats(s => ({ ...s, replyCount: s.replyCount + 1 }))}
        />
      )}
    </article>
  );
};

export default ForumPost;
