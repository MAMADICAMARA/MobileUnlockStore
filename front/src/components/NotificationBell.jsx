import { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { BellIcon } from '@heroicons/react/24/outline';
import notificationService from '../services/notificationService';
import useAuth from '../hooks/useAuth';

const TYPE_COLORS = {
  error:   'text-red-500',
  success: 'text-green-500',
  warning: 'text-yellow-500',
  info:    'text-blue-500',
};

const NotificationBell = ({ isAdmin = false }) => {
  const [notifications, setNotifications] = useState([]);
  const [unread, setUnread]               = useState(0);
  const [open, setOpen]                   = useState(false);
  const [loading, setLoading]             = useState(false);
  const { user }                          = useAuth();
  const navigate                          = useNavigate();
  const dropdownRef                       = useRef(null);

  const basePath = isAdmin ? '/admin' : '/client';

  const fetchPreview = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await notificationService.getPreview();
      const payload = res?.data;
      setNotifications(Array.isArray(payload?.data) ? payload.data : []);
      setUnread(typeof payload?.unread === 'number' ? payload.unread : 0);
    } catch {
      setNotifications([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPreview();
    // Poll unread count every 60s
    const timer = setInterval(fetchPreview, 60_000);
    return () => clearInterval(timer);
  }, [user]);

  // Close on outside click
  useEffect(() => {
    const handler = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const handleMarkAsRead = async (id, e) => {
    e.stopPropagation();
    try {
      await notificationService.markAsRead(id);
      setNotifications(prev => prev.map(n => n._id === id ? { ...n, isRead: true } : n));
      setUnread(prev => Math.max(0, prev - 1));
    } catch {}
  };

  const handleMarkAll = async () => {
    try {
      await notificationService.markAllAsRead();
      setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
      setUnread(0);
    } catch {}
  };

  const handleSeeAll = () => {
    setOpen(false);
    navigate(`${basePath}/notifications`);
  };

  const toggleOpen = () => {
    if (!open) fetchPreview();
    setOpen(v => !v);
  };

  if (!user) return null;

  return (
    <div className="relative inline-block" ref={dropdownRef}>
      {/* Bell button */}
      <button
        onClick={toggleOpen}
        className="relative p-2 rounded-full hover:bg-gray-100 dark:hover:bg-white/10 transition-colors"
        aria-label="Notifications"
      >
        <BellIcon className="h-6 w-6 text-blue-600 dark:text-blue-400" />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 bg-red-500 text-white text-[10px] font-bold rounded-full min-w-[18px] h-[18px] flex items-center justify-center px-1">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {/* Dropdown */}
      {open && (
        <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-gray-900 rounded-xl shadow-2xl z-50 border border-gray-200 dark:border-gray-700 overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-700">
            <span className="font-semibold text-gray-800 dark:text-gray-100">Notifications</span>
            {unread > 0 && (
              <button
                onClick={handleMarkAll}
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
              >
                Tout marquer lu
              </button>
            )}
          </div>

          {/* List */}
          <ul className="divide-y divide-gray-100 dark:divide-gray-700/50 max-h-80 overflow-y-auto">
            {loading ? (
              <li className="px-4 py-6 text-center text-sm text-gray-400">Chargement…</li>
            ) : notifications.length === 0 ? (
              <li className="px-4 py-6 text-center text-sm text-gray-400">Aucune notification</li>
            ) : (
              notifications.map(n => (
                <li
                  key={n._id}
                  className={`px-4 py-3 flex flex-col gap-0.5 transition-colors cursor-default ${
                    n.isRead
                      ? 'bg-white dark:bg-transparent hover:bg-gray-50 dark:hover:bg-white/5'
                      : 'bg-blue-50 dark:bg-blue-900/20 hover:bg-blue-100 dark:hover:bg-blue-900/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className={`text-sm font-semibold truncate ${TYPE_COLORS[n.type] ?? TYPE_COLORS.info}`}>
                      {n.title || 'Notification'}
                    </span>
                    {!n.isRead && (
                      <button
                        onClick={(e) => handleMarkAsRead(n._id, e)}
                        className="shrink-0 text-[10px] text-blue-500 hover:underline mt-0.5"
                      >
                        Lu
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-gray-600 dark:text-gray-300 leading-snug line-clamp-2">
                    {n.message}
                  </p>
                  <span className="text-[10px] text-gray-400 mt-0.5">
                    {n.createdAt ? new Date(n.createdAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : ''}
                  </span>
                </li>
              ))
            )}
          </ul>

          {/* Footer */}
          <div className="px-4 py-3 border-t border-gray-100 dark:border-gray-700 text-center">
            <button
              onClick={handleSeeAll}
              className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Voir toutes les notifications →
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
