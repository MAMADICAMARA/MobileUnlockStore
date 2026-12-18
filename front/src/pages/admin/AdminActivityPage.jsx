import { useState, useEffect, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Activity, Shield, ShoppingCart, CreditCard, User, Settings, ChevronLeft, ChevronRight, RefreshCw, Filter } from 'lucide-react';
import { getAllActivity } from '../../services/activityService';
import DeviceIp from '../../components/admin/DeviceIp';

const CATEGORY_CONFIG = {
  auth:    { icon: Shield,       color: 'text-cyan-400',   bg: 'bg-cyan-500/10',   label: 'Auth' },
  order:   { icon: ShoppingCart, color: 'text-violet-400', bg: 'bg-violet-500/10', label: 'Commande' },
  payment: { icon: CreditCard,   color: 'text-green-400',  bg: 'bg-green-500/10',  label: 'Paiement' },
  account: { icon: User,         color: 'text-blue-400',   bg: 'bg-blue-500/10',   label: 'Compte' },
  admin:   { icon: Settings,     color: 'text-orange-400', bg: 'bg-orange-500/10', label: 'Admin' },
};

const ACTION_LABELS = {
  LOGIN:            'Connexion',
  REGISTER:         'Inscription',
  ORDER_PLACED:     'Commande',
  PAYMENT_SUCCESS:  'Paiement OK',
  PAYMENT_FAILED:   'Paiement KO',
  PROFILE_UPDATE:   'Profil MAJ',
  PASSWORD_CHANGE:  'MDP changé',
  TWO_FA_ENABLED:   '2FA activé',
  TWO_FA_DISABLED:  '2FA désactivé',
};

const STATUS_STYLES = {
  success: 'bg-green-500/10 text-green-400 border-green-500/20',
  failure: 'bg-red-500/10 text-red-400 border-red-500/20',
  info:    'bg-blue-500/10 text-blue-400 border-blue-500/20',
};

const formatDate = (d) =>
  new Date(d).toLocaleString('fr-FR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });

const EMPTY_FILTERS = { category: '', status: '', startDate: '', endDate: '' };

const AdminActivityPage = () => {
  const [searchParams] = useSearchParams();
  const userId = searchParams.get('userId'); // bouton « Activité » d'un client
  const [logs, setLogs]               = useState([]);
  const [total, setTotal]             = useState(0);
  const [page, setPage]               = useState(1);
  const [pages, setPages]             = useState(1);
  const [loading, setLoading]         = useState(true);
  const [error, setError]             = useState('');
  const [filters, setFilters]         = useState(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(false);

  const fetchLogs = useCallback(async (p = 1, f = filters) => {
    setLoading(true);
    setError('');
    try {
      const params = {
        page: p,
        limit: 30,
        ...(userId ? { userId } : {}),
        ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)),
      };
      const { data } = await getAllActivity(params);
      if (data.success) {
        setLogs(data.logs);
        setTotal(data.total);
        setPages(data.pages);
        setPage(p);
      }
    } catch {
      setError('Impossible de charger les logs.');
    } finally {
      setLoading(false);
    }
  }, [filters, userId]);

  useEffect(() => { fetchLogs(1, EMPTY_FILTERS); }, [userId]); // eslint-disable-line

  const applyFilters = () => fetchLogs(1, filters);
  const resetFilters = () => {
    setFilters(EMPTY_FILTERS);
    fetchLogs(1, EMPTY_FILTERS);
  };

  const inputCls =
    'bg-slate-900 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 w-full';

  return (
    <div className="min-h-screen bg-slate-950 p-4 sm:p-6">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-cyan-500/20 to-violet-600/20 border border-white/10">
              <Activity className="h-5 w-5 text-cyan-400" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">Journal d'activité</h1>
              <p className="text-sm text-slate-400">
                {total} événement{total !== 1 ? 's' : ''}
                {userId && <> de ce client · <Link to="/admin/activity" className="text-cyan-400 hover:underline">voir tous les comptes</Link></>}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowFilters((f) => !f)}
              className={`flex items-center gap-2 px-3 py-2 border rounded-lg text-sm transition-colors ${
                showFilters
                  ? 'bg-cyan-500/10 border-cyan-500/30 text-cyan-400'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:border-cyan-500/50'
              }`}
            >
              <Filter className="h-4 w-4" /> Filtres
            </button>
            <button
              onClick={() => fetchLogs(page)}
              className="flex items-center gap-2 px-3 py-2 bg-white/5 border border-white/10 rounded-lg text-sm text-slate-300 hover:border-cyan-500/50 transition-colors"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Filters panel */}
        {showFilters && (
          <div className="mb-4 p-4 bg-white/5 border border-white/10 rounded-xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <select
                value={filters.category}
                onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))}
                className={inputCls}
              >
                <option value="">Toutes catégories</option>
                <option value="auth">Authentification</option>
                <option value="order">Commande</option>
                <option value="payment">Paiement</option>
                <option value="account">Compte</option>
                <option value="admin">Administration</option>
              </select>
              <select
                value={filters.status}
                onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
                className={inputCls}
              >
                <option value="">Tous statuts</option>
                <option value="success">Succès</option>
                <option value="failure">Échec</option>
                <option value="info">Info</option>
              </select>
              <input
                type="date"
                value={filters.startDate}
                onChange={(e) => setFilters((f) => ({ ...f, startDate: e.target.value }))}
                className={inputCls}
                style={{ colorScheme: 'dark' }}
                placeholder="Début"
              />
              <input
                type="date"
                value={filters.endDate}
                onChange={(e) => setFilters((f) => ({ ...f, endDate: e.target.value }))}
                className={inputCls}
                style={{ colorScheme: 'dark' }}
                placeholder="Fin"
              />
            </div>
            <div className="flex gap-2 mt-3">
              <button
                onClick={applyFilters}
                className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-white rounded-lg text-sm font-medium transition-colors"
              >
                Appliquer
              </button>
              <button
                onClick={resetFilters}
                className="px-4 py-2 bg-white/5 border border-white/10 hover:border-white/20 text-slate-300 rounded-lg text-sm transition-colors"
              >
                Réinitialiser
              </button>
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="mb-4 p-4 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm">
            {error}
          </div>
        )}

        {/* Table — desktop */}
        <div className="hidden sm:block bg-white/5 border border-white/10 rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-white/10">
                {['Utilisateur', "IP de l'appareil", 'Action', 'Catégorie', 'Statut', 'Date'].map((h) => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-slate-400 uppercase tracking-wider">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [...Array(5)].map((_, i) => (
                  <tr key={i} className="border-b border-white/5">
                    {[...Array(6)].map((_, j) => (
                      <td key={j} className="px-4 py-3">
                        <div className="h-4 bg-white/5 rounded animate-pulse" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    Aucun log trouvé
                  </td>
                </tr>
              ) : (
                logs.map((log) => {
                  const cfg = CATEGORY_CONFIG[log.category] || CATEGORY_CONFIG.account;
                  const Icon = cfg.icon;
                  return (
                    <tr key={log._id} className="border-b border-white/5 hover:bg-white/5 transition-colors">
                      <td className="px-4 py-3">
                        <p className="text-white font-medium">{log.userName || '—'}</p>
                        <p className="text-xs text-slate-500">{log.userEmail}</p>
                      </td>
                      <td className="px-4 py-3"><DeviceIp log={log} /></td>
                      <td className="px-4 py-3 text-slate-300">
                        {ACTION_LABELS[log.action] || log.action}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs ${cfg.bg} ${cfg.color}`}>
                          <Icon className="h-3 w-3" />
                          {cfg.label}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium border ${STATUS_STYLES[log.status] || STATUS_STYLES.info}`}>
                          {log.status === 'success' ? 'Succès' : log.status === 'failure' ? 'Échec' : 'Info'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-400">{formatDate(log.createdAt)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile cards */}
        <div className="sm:hidden space-y-2">
          {loading ? (
            [...Array(3)].map((_, i) => (
              <div key={i} className="h-20 bg-white/5 rounded-xl animate-pulse" />
            ))
          ) : logs.length === 0 ? (
            <div className="text-center py-10 text-slate-500">Aucun log trouvé</div>
          ) : (
            logs.map((log) => {
              const cfg = CATEGORY_CONFIG[log.category] || CATEGORY_CONFIG.account;
              const Icon = cfg.icon;
              return (
                <div key={log._id} className="bg-white/5 border border-white/10 rounded-xl p-4">
                  <div className="flex items-start gap-3">
                    <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${cfg.bg}`}>
                      <Icon className={`h-4 w-4 ${cfg.color}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium text-white">
                          {ACTION_LABELS[log.action] || log.action}
                        </p>
                        <span className={`px-2 py-0.5 rounded-full text-xs border shrink-0 ${STATUS_STYLES[log.status] || STATUS_STYLES.info}`}>
                          {log.status === 'success' ? 'OK' : log.status === 'failure' ? 'KO' : 'Info'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">{log.userEmail}</p>
                      <p className="text-xs text-slate-500 mt-0.5">{formatDate(log.createdAt)}</p>
                      <DeviceIp log={log} className="mt-2" />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Pagination */}
        {pages > 1 && (
          <div className="mt-6 flex items-center justify-between">
            <button
              onClick={() => fetchLogs(page - 1)}
              disabled={page === 1 || loading}
              className="flex items-center gap-2 px-4 py-2 bg-white/5 border border-white/10 rounded-lg text-sm text-slate-300 hover:border-cyan-500/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft className="h-4 w-4" /> Précédent
            </button>
            <span className="text-sm text-slate-400">Page {page} sur {pages}</span>
            <button
              onClick={() => fetchLogs(page + 1)}
              disabled={page === pages || loading}
              className="flex items-center gap-2 px-4 py-2 bg-white/5 border border-white/10 rounded-lg text-sm text-slate-300 hover:border-cyan-500/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Suivant <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminActivityPage;
