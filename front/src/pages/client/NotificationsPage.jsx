import { useEffect, useState, useCallback } from 'react';
import { BellIcon, CheckIcon, TrashIcon } from '@heroicons/react/24/outline';
import notificationService from '../../services/notificationService';

const TYPE_STYLES = {
  success: { dot: 'bg-green-500',  text: 'text-green-700 dark:text-green-400',  badge: 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300' },
  error:   { dot: 'bg-red-500',    text: 'text-red-700 dark:text-red-400',      badge: 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300' },
  warning: { dot: 'bg-yellow-500', text: 'text-yellow-700 dark:text-yellow-400', badge: 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300' },
  info:    { dot: 'bg-blue-500',   text: 'text-blue-700 dark:text-blue-400',    badge: 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300' },
};

const TYPE_LABELS = { success: 'Succès', error: 'Erreur', warning: 'Avertissement', info: 'Information' };

const LIMIT = 20;

export default function NotificationsPage({ isAdmin = false }) {
  const [notifications, setNotifications] = useState([]);
  const [total, setTotal]                 = useState(0);
  const [page, setPage]                   = useState(1);
  const [pages, setPages]                 = useState(1);
  const [loading, setLoading]             = useState(false);
  const [filter, setFilter]               = useState('all'); // all | unread
  const [deleting, setDeleting]           = useState(null);

  const fetchPage = useCallback(async (p = 1) => {
    setLoading(true);
    try {
      const res     = isAdmin
        ? await notificationService.getAll(p, LIMIT)
        : await notificationService.getMine(p, LIMIT);
      const payload = res?.data;
      setNotifications(Array.isArray(payload?.data) ? payload.data : []);
      setTotal(payload?.total ?? 0);
      setPages(payload?.pages ?? 1);
      setPage(p);
    } catch {
      setNotifications([]);
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => { fetchPage(1); }, [fetchPage]);

  const handleMarkAsRead = async (id) => {
    try {
      await notificationService.markAsRead(id);
      setNotifications(prev => prev.map(n => n._id === id ? { ...n, isRead: true } : n));
    } catch {}
  };

  const handleMarkAll = async () => {
    try {
      await notificationService.markAllAsRead();
      setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
    } catch {}
  };

  const handleDelete = async (id) => {
    setDeleting(id);
    try {
      await notificationService.delete(id);
      setNotifications(prev => prev.filter(n => n._id !== id));
      setTotal(prev => prev - 1);
    } catch {} finally {
      setDeleting(null);
    }
  };

  const displayed = filter === 'unread'
    ? notifications.filter(n => !n.isRead)
    : notifications;

  const unreadCount = notifications.filter(n => !n.isRead).length;

  return (
    <div className="max-w-2xl mx-auto px-4 py-6">
      {/* Header */}
      <div className="flex items-center gap-3 mb-6">
        <BellIcon className="h-7 w-7 text-blue-600" />
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Notifications</h1>
        {total > 0 && (
          <span className="ml-auto text-sm text-gray-400">{total} au total</span>
        )}
      </div>

      {/* Controls */}
      <div className="flex items-center gap-3 mb-4">
        <div className="flex gap-1 p-1 bg-gray-100 dark:bg-gray-800 rounded-lg">
          {['all', 'unread'].map(f => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-1.5 text-sm rounded-md font-medium transition-colors ${
                filter === f
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
              }`}
            >
              {f === 'all' ? 'Toutes' : `Non lues${unreadCount > 0 ? ` (${unreadCount})` : ''}`}
            </button>
          ))}
        </div>

        {unreadCount > 0 && (
          <button
            onClick={handleMarkAll}
            className="ml-auto flex items-center gap-1.5 text-sm text-blue-600 dark:text-blue-400 hover:underline"
          >
            <CheckIcon className="h-4 w-4" />
            Tout marquer lu
          </button>
        )}
      </div>

      {/* List */}
      {loading ? (
        <div className="flex justify-center py-16">
          <div className="animate-spin h-8 w-8 border-4 border-blue-500 border-t-transparent rounded-full" />
        </div>
      ) : displayed.length === 0 ? (
        <div className="text-center py-16">
          <BellIcon className="h-12 w-12 text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500 dark:text-gray-400">
            {filter === 'unread' ? 'Aucune notification non lue' : 'Aucune notification'}
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {displayed.map(n => {
            const styles = TYPE_STYLES[n.type] ?? TYPE_STYLES.info;
            return (
              <li
                key={n._id}
                className={`flex gap-3 p-4 rounded-xl border transition-colors ${
                  n.isRead
                    ? 'bg-white dark:bg-gray-800/50 border-gray-100 dark:border-gray-700/50'
                    : 'bg-blue-50 dark:bg-blue-900/20 border-blue-100 dark:border-blue-700/40'
                }`}
              >
                {/* Dot */}
                <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${styles.dot} ${n.isRead ? 'opacity-30' : ''}`} />

                {/* Content */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2 mb-0.5">
                    <span className={`text-sm font-semibold ${n.isRead ? 'text-gray-700 dark:text-gray-300' : styles.text}`}>
                      {n.title || 'Notification'}
                    </span>
                    <span className={`shrink-0 text-[10px] font-medium px-2 py-0.5 rounded-full ${styles.badge}`}>
                      {TYPE_LABELS[n.type] ?? 'Info'}
                    </span>
                  </div>
                  <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                    {n.message}
                  </p>
                  <span className="text-xs text-gray-400 mt-1 block">
                    {n.createdAt
                      ? new Date(n.createdAt).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' })
                      : ''}
                  </span>
                </div>

                {/* Actions */}
                <div className="flex flex-col gap-1 shrink-0">
                  {!n.isRead && (
                    <button
                      onClick={() => handleMarkAsRead(n._id)}
                      title="Marquer comme lu"
                      className="p-1.5 rounded-lg text-blue-500 hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors"
                    >
                      <CheckIcon className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    onClick={() => handleDelete(n._id)}
                    disabled={deleting === n._id}
                    title="Supprimer"
                    className="p-1.5 rounded-lg text-gray-400 hover:bg-red-100 hover:text-red-500 dark:hover:bg-red-900/30 transition-colors"
                  >
                    <TrashIcon className="h-4 w-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Pagination */}
      {pages > 1 && (
        <div className="flex items-center justify-center gap-2 mt-6">
          <button
            onClick={() => fetchPage(page - 1)}
            disabled={page <= 1 || loading}
            className="px-4 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-700 disabled:opacity-40 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
          >
            ← Précédent
          </button>
          <span className="text-sm text-gray-500">
            Page {page} / {pages}
          </span>
          <button
            onClick={() => fetchPage(page + 1)}
            disabled={page >= pages || loading}
            className="px-4 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-700 disabled:opacity-40 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
          >
            Suivant →
          </button>
        </div>
      )}
    </div>
  );
}
