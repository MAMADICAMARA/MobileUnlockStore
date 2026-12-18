// src/pages/admin/AdminForumPage.jsx
import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  MessageSquare, Pin, PinOff, Lock, Unlock, Trash2,
  PlusCircle, ChevronLeft, ChevronRight, RefreshCw, X, Check
} from 'lucide-react';
import forumService from '../../services/forumService';
import ForumToggle from '../../components/admin/ForumToggle';

const formatDate = (d) => d
  ? new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })
  : '';

// ─── Modal création catégorie ───────────────────────────────────────────────
const CreateCategoryModal = ({ onClose, onCreated }) => {
  const [form, setForm] = useState({ name: '', description: '', icon: 'MessageSquare', order: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) { setError('Le nom est requis.'); return; }
    setLoading(true);
    try {
      const res = await forumService.adminCreateCategory(form);
      onCreated(res.data.data);
      onClose();
    } catch (err) {
      setError(err?.message || 'Erreur lors de la création.');
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-md border border-gray-200 dark:border-white/10">
        <div className="flex items-center justify-between p-5 border-b border-gray-200 dark:border-white/10">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">Nouvelle catégorie</h2>
          <button onClick={onClose} className="p-1.5 hover:bg-gray-100 dark:hover:bg-white/10 rounded-lg transition-colors">
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Nom *</label>
            <input type="text" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-white/20 bg-white dark:bg-white/5 text-gray-800 dark:text-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Description</label>
            <textarea rows={2} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-white/20 bg-white dark:bg-white/5 text-gray-800 dark:text-gray-200 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Icône (lucide)</label>
              <input type="text" value={form.icon} onChange={e => setForm(f => ({ ...f, icon: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-white/20 bg-white dark:bg-white/5 text-gray-800 dark:text-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">Ordre</label>
              <input type="number" min={0} value={form.order} onChange={e => setForm(f => ({ ...f, order: parseInt(e.target.value) || 0 }))}
                className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-white/20 bg-white dark:bg-white/5 text-gray-800 dark:text-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
            </div>
          </div>
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={onClose}
              className="px-4 py-2 text-sm text-gray-600 dark:text-gray-300 border border-gray-300 dark:border-white/20 rounded-lg hover:bg-gray-50 dark:hover:bg-white/10 transition-colors">
              Annuler
            </button>
            <button type="submit" disabled={loading}
              className="px-4 py-2 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium disabled:opacity-50 transition-colors">
              {loading ? 'Création…' : 'Créer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ─── Page principale modération ─────────────────────────────────────────────
const AdminForumPage = () => {
  const [threads, setThreads]       = useState([]);
  const [pagination, setPagination] = useState({ total: 0, pages: 1 });
  const [page, setPage]             = useState(1);
  const [loading, setLoading]       = useState(true);
  const [showDeleted, setShowDeleted] = useState(false);
  const [showModal, setShowModal]   = useState(false);
  const [actionLoading, setActionLoading] = useState({});

  const load = useCallback((p = 1, deleted = false) => {
    setLoading(true);
    forumService.adminGetThreads({ page: p, limit: 20, deleted })
      .then(res => {
        const d = res.data?.data || {};
        setThreads(d.threads || []);
        setPagination(d.pagination || { total: 0, pages: 1 });
        setPage(p);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(1, showDeleted); }, [load, showDeleted]);

  const withAction = async (id, fn) => {
    setActionLoading(prev => ({ ...prev, [id]: true }));
    try { await fn(); load(page, showDeleted); }
    catch {}
    finally { setActionLoading(prev => ({ ...prev, [id]: false })); }
  };

  const handlePin   = (id) => withAction(id, () => forumService.adminPinThread(id));
  const handleClose = (id) => withAction(id, () => forumService.adminCloseThread(id));
  const handleDelete = (id, title) => {
    if (!window.confirm(`Supprimer "${title}" ?`)) return;
    withAction(id, () => forumService.adminDeleteThread(id));
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Modération du Forum</h1>
          <p className="text-sm text-gray-400">{pagination.total} discussion{pagination.total !== 1 ? 's' : ''}</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button onClick={() => setShowDeleted(v => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg border transition-colors ${
              showDeleted
                ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-700 dark:bg-red-900/20 dark:text-red-400'
                : 'border-white/20 text-gray-300 hover:bg-white/10'
            }`}>
            <Trash2 className="w-4 h-4" /> {showDeleted ? 'Supprimés' : 'Afficher supprimés'}
          </button>
          <button onClick={() => setShowModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors">
            <PlusCircle className="w-4 h-4" /> Nouvelle catégorie
          </button>
        </div>
      </div>

      {/* Interrupteur d'affichage du forum public */}
      <ForumToggle />

      {/* Tableau */}
      <div className="bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-gray-400">Chargement…</div>
        ) : threads.length === 0 ? (
          <div className="p-12 text-center text-gray-400">
            <MessageSquare className="w-10 h-10 mx-auto mb-3 opacity-30" />
            Aucune discussion.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 dark:divide-white/10">
              <thead className="bg-gray-50 dark:bg-white/5">
                <tr>
                  {['Sujet', 'Auteur', 'Catégorie', 'Réponses', 'Date', 'Actions'].map(h => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-white/10">
                {threads.map(t => (
                  <tr key={t._id} className={`hover:bg-gray-50 dark:hover:bg-white/5 transition-colors ${t.isDeleted ? 'opacity-50' : ''}`}>
                    <td className="px-4 py-3 max-w-xs">
                      <div className="flex items-center gap-1.5">
                        {t.isPinned && <Pin className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />}
                        {t.isClosed && <Lock className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />}
                        <Link to={`/forum/thread/${t._id}`} target="_blank"
                          className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                          {t.title}
                        </Link>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 whitespace-nowrap">
                      {t.author?.name || '—'}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 whitespace-nowrap">
                      {t.category?.name || '—'}
                    </td>
                    <td className="px-4 py-3 text-sm text-center text-gray-600 dark:text-gray-300">
                      {t.replyCount ?? 0}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400 whitespace-nowrap">
                      {formatDate(t.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      {!t.isDeleted && (
                        <div className="flex gap-1 flex-wrap">
                          <button
                            onClick={() => handlePin(t._id)}
                            disabled={!!actionLoading[t._id]}
                            title={t.isPinned ? 'Désépingler' : 'Épingler'}
                            className={`p-1.5 rounded-lg transition-colors disabled:opacity-50 ${t.isPinned ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400' : 'bg-gray-100 dark:bg-white/10 text-gray-600 dark:text-gray-300 hover:bg-amber-50 dark:hover:bg-amber-900/20'}`}>
                            {t.isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            onClick={() => handleClose(t._id)}
                            disabled={!!actionLoading[t._id]}
                            title={t.isClosed ? 'Rouvrir' : 'Fermer'}
                            className={`p-1.5 rounded-lg transition-colors disabled:opacity-50 ${t.isClosed ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-gray-100 dark:bg-white/10 text-gray-600 dark:text-gray-300 hover:bg-orange-50 dark:hover:bg-orange-900/20'}`}>
                            {t.isClosed ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            onClick={() => handleDelete(t._id, t.title)}
                            disabled={!!actionLoading[t._id]}
                            title="Supprimer"
                            className="p-1.5 rounded-lg bg-gray-100 dark:bg-white/10 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors disabled:opacity-50">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination */}
      {!loading && pagination.pages > 1 && (
        <div className="flex items-center justify-between">
          <button onClick={() => load(page - 1, showDeleted)} disabled={page <= 1}
            className="inline-flex items-center gap-1 px-3 py-2 text-sm border border-gray-300 dark:border-white/20 rounded-lg hover:bg-gray-50 dark:hover:bg-white/10 disabled:opacity-40 transition-colors">
            <ChevronLeft className="w-4 h-4" /> Précédent
          </button>
          <span className="text-sm text-gray-400">Page {page} / {pagination.pages}</span>
          <button onClick={() => load(page + 1, showDeleted)} disabled={page >= pagination.pages}
            className="inline-flex items-center gap-1 px-3 py-2 text-sm border border-gray-300 dark:border-white/20 rounded-lg hover:bg-gray-50 dark:hover:bg-white/10 disabled:opacity-40 transition-colors">
            Suivant <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {showModal && (
        <CreateCategoryModal
          onClose={() => setShowModal(false)}
          onCreated={() => {}}
        />
      )}
    </div>
  );
};

export default AdminForumPage;
