// Fil de publications : charge la suite quand on approche du bas.
// À monter avec une `key` par onglet, pour repartir de zéro à chaque changement.
import { useState, useEffect, useRef, useCallback } from 'react';
import { MessageSquare } from 'lucide-react';
import forumService from '../../services/forumService';
import ForumPost from './ForumPost';

const PAGE_SIZE = 10;

const ForumFeed = ({ slug }) => {
  const [threads, setThreads] = useState([]);
  const [page, setPage]       = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState('');
  const busyRef = useRef(false);
  const endRef  = useRef(null);

  const loadNext = useCallback(() => {
    if (busyRef.current) return;
    busyRef.current = true;
    setLoading(true);
    setError('');
    const params = { page: page + 1, limit: PAGE_SIZE };
    (slug ? forumService.getCategoryThreads(slug, params) : forumService.getAllThreads(params))
      .then(res => {
        const { threads: next, pagination } = res.data.data;
        // Un sujet publié ou commenté entre-temps décale les pages : on écarte les doublons.
        setThreads(list => {
          const known = new Set(list.map(t => t._id));
          return [...list, ...next.filter(t => !known.has(t._id))];
        });
        setPage(page + 1);
        setHasMore(page + 1 < pagination.pages);
      })
      .catch(err => setError(err?.message || 'Impossible de charger les publications.'))
      .finally(() => { busyRef.current = false; setLoading(false); });
  }, [slug, page]);

  // Recréé après chaque page : si le bas est encore visible, la suite se charge aussitôt.
  useEffect(() => {
    if (!hasMore || error) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) loadNext(); },
      { rootMargin: '600px' },
    );
    observer.observe(endRef.current);
    return () => observer.disconnect();
  }, [hasMore, error, loadNext]);

  return (
    // overflow-anchor : sinon le navigateur suit le bas du fil et décale la page quand les publications arrivent au-dessus.
    <div className="space-y-4 [overflow-anchor:none]">
      {threads.map(thread => <ForumPost key={thread._id} thread={thread} showCategory={!slug} />)}

      {loading && <div role="status" aria-label="Chargement" className="h-48 rounded-xl animate-pulse bg-white/[0.04]" />}

      {error && (
        <div role="alert" className="p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-sm text-red-400 flex items-center justify-between gap-3 flex-wrap">
          {error}
          <button type="button" onClick={loadNext} className="min-h-[44px] px-3 font-semibold hover:underline">Réessayer</button>
        </div>
      )}

      {!hasMore && (threads.length === 0 ? (
        <div className="text-center py-16 text-gray-500">
          <MessageSquare className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <p>Aucune discussion pour l'instant. Soyez le premier !</p>
        </div>
      ) : (
        <p className="py-6 text-center text-sm text-gray-500">Vous avez tout vu.</p>
      ))}

      <div ref={endRef} aria-hidden="true" />
    </div>
  );
};

export default ForumFeed;
