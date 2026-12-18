import { useState, useEffect, useCallback } from 'react';
import {
  Server, AlertTriangle, Zap, RefreshCw, Filter, ChevronLeft, ChevronRight,
  CheckCircle, XCircle, Info, Globe, Clock, Activity, Users, ShoppingCart,
  CreditCard, Shield, Settings,
} from 'lucide-react';
import { getSystemLogs, getProviderLogs, getAllActivity } from '../../services/activityService';
import DeviceIp from '../../components/admin/DeviceIp';

// ─── Constantes ──────────────────────────────────────────────────────────────

const CATEGORY_META = {
  auth:    { label: 'Auth',      icon: Shield,       color: 'text-blue-400',   bg: 'bg-blue-500/10' },
  order:   { label: 'Commande',  icon: ShoppingCart, color: 'text-violet-400', bg: 'bg-violet-500/10' },
  payment: { label: 'Paiement',  icon: CreditCard,   color: 'text-green-400',  bg: 'bg-green-500/10' },
  account: { label: 'Compte',    icon: Users,        color: 'text-cyan-400',   bg: 'bg-cyan-500/10' },
  admin:   { label: 'Admin',     icon: Settings,     color: 'text-orange-400', bg: 'bg-orange-500/10' },
  system:  { label: 'Système',   icon: Server,       color: 'text-red-400',    bg: 'bg-red-500/10' },
};

const ALL_ACTION_META = {
  LOGIN:               { label: 'Connexion',              color: 'text-blue-400' },
  LOGOUT:              { label: 'Déconnexion',            color: 'text-slate-400' },
  REGISTER:            { label: 'Inscription',            color: 'text-green-400' },
  VERIFY_EMAIL:        { label: 'Vérif. email',           color: 'text-cyan-400' },
  REGISTER_CONFIRMED:  { label: 'Compte confirmé',        color: 'text-green-500' },
  PASSWORD_RESET:      { label: 'Réinit. mot de passe',   color: 'text-yellow-400' },
  PASSWORD_CHANGED:    { label: 'Mdp changé',             color: 'text-orange-400' },
  ORDER_PLACED:        { label: 'Commande passée',        color: 'text-violet-400' },
  ORDER_STATUS:        { label: 'Statut commande',        color: 'text-purple-400' },
  REFUND:              { label: 'Remboursement',          color: 'text-pink-400' },
  RECHARGE:            { label: 'Recharge solde',         color: 'text-emerald-400' },
  PROFILE_UPDATE:      { label: 'Profil modifié',         color: 'text-teal-400' },
  SERVER_START:        { label: 'Démarrage serveur',      color: 'text-green-400' },
  SERVER_ERROR:        { label: 'Erreur serveur',         color: 'text-red-400' },
  MAINTENANCE_ON:      { label: 'Maintenance ON',         color: 'text-orange-400' },
  MAINTENANCE_OFF:     { label: 'Maintenance OFF',        color: 'text-blue-400' },
};

const ACTION_META = {
  SERVER_START:      { label: 'Démarrage',       icon: Zap,           color: 'text-green-400',  bg: 'bg-green-500/10' },
  SERVER_ERROR:      { label: 'Erreur serveur',  icon: AlertTriangle, color: 'text-red-400',    bg: 'bg-red-500/10' },
  MAINTENANCE_ON:    { label: 'Maintenance ON',  icon: Server,        color: 'text-orange-400', bg: 'bg-orange-500/10' },
  MAINTENANCE_OFF:   { label: 'Maintenance OFF', icon: Server,        color: 'text-blue-400',   bg: 'bg-blue-500/10' },
  PROVIDER_ERROR:    { label: 'Erreur provider', icon: Globe,         color: 'text-yellow-400', bg: 'bg-yellow-500/10' },
  DB_SLOW_QUERY:     { label: 'Requête lente',   icon: Clock,         color: 'text-purple-400', bg: 'bg-purple-500/10' },
};

const STATUS_STYLES = {
  success: { cls: 'bg-green-500/10 text-green-400 border-green-500/20', label: 'Succès', Icon: CheckCircle },
  failure: { cls: 'bg-red-500/10 text-red-400 border-red-500/20',       label: 'Erreur', Icon: XCircle },
  info:    { cls: 'bg-blue-500/10 text-blue-400 border-blue-500/20',    label: 'Info',   Icon: Info },
};

const IP_COLUMN = "IP de l'appareil"; // sur téléphone, affichée sous la première colonne : visible sans défiler

const httpColor = (s) => {
  if (!s) return 'text-slate-500';
  if (s < 300) return 'text-green-400';
  if (s < 400) return 'text-blue-400';
  if (s < 500) return 'text-yellow-400';
  return 'text-red-400';
};

const fmt = (d) =>
  new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

// ─── Sous-composants ─────────────────────────────────────────────────────────

const StatCard = ({ icon: Icon, label, value, color }) => (
  <div className="flex items-center gap-3 bg-white/5 border border-white/10 rounded-xl p-4">
    <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${color.replace('text-', 'bg-').replace('400', '500/10')}`}>
      <Icon className={`h-5 w-5 ${color}`} />
    </div>
    <div>
      <p className="text-2xl font-bold text-white">{value ?? '—'}</p>
      <p className="text-xs text-slate-400">{label}</p>
    </div>
  </div>
);

const Pagination = ({ page, pages, loading, onPage }) =>
  pages > 1 ? (
    <div className="mt-6 flex items-center justify-between">
      <button onClick={() => onPage(page - 1)} disabled={page === 1 || loading}
        className="flex items-center gap-2 px-4 py-2 bg-white/5 border border-white/10 rounded-lg text-sm text-slate-300 hover:border-cyan-500/50 disabled:opacity-40 transition-colors">
        <ChevronLeft className="h-4 w-4" /> Précédent
      </button>
      <span className="text-sm text-slate-400">Page {page} / {pages}</span>
      <button onClick={() => onPage(page + 1)} disabled={page === pages || loading}
        className="flex items-center gap-2 px-4 py-2 bg-white/5 border border-white/10 rounded-lg text-sm text-slate-300 hover:border-cyan-500/50 disabled:opacity-40 transition-colors">
        Suivant <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  ) : null;

// ─── Onglet 1 : Événements système ───────────────────────────────────────────

const EMPTY_SYS = { status: '', action: '', startDate: '', endDate: '' };

const SystemEventsTab = () => {
  const [logs, setLogs]       = useState([]);
  const [total, setTotal]     = useState(0);
  const [page, setPage]       = useState(1);
  const [pages, setPages]     = useState(1);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState(EMPTY_SYS);
  const [showF, setShowF]     = useState(false);
  const [expanded, setExpanded] = useState(null);

  const fetch = useCallback(async (p = 1, f = filters) => {
    setLoading(true);
    try {
      const { data } = await getSystemLogs({ page: p, limit: 30, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) });
      if (data.success) {
        setLogs(data.logs);
        setTotal(data.total);
        setPages(data.pages);
        setPage(p);
        setSummary(data.summary);
      }
    } catch { setLogs([]); } finally { setLoading(false); }
  }, [filters]);

  useEffect(() => { fetch(1, EMPTY_SYS); }, []); // eslint-disable-line

  const inp = 'bg-slate-900 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 w-full';

  return (
    <div>
      {/* KPI */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-5">
          <StatCard icon={Zap}           label="Démarrages"    value={summary.starts}       color="text-green-400" />
          <StatCard icon={AlertTriangle} label="Erreurs 5xx"   value={summary.errors}       color="text-red-400" />
          <StatCard icon={Server}        label="Maintenances"  value={summary.maintenances} color="text-orange-400" />
        </div>
      )}

      {/* Controls */}
      <div className="flex items-center gap-2 mb-4">
        <button onClick={() => setShowF(v => !v)}
          className={`flex items-center gap-2 px-3 py-2 border rounded-lg text-sm transition-colors ${showF ? 'bg-cyan-500/10 border-cyan-500/30 text-cyan-400' : 'bg-white/5 border-white/10 text-slate-300 hover:border-cyan-500/50'}`}>
          <Filter className="h-4 w-4" /> Filtres
        </button>
        <button onClick={() => fetch(page)}
          className="flex items-center gap-2 px-3 py-2 bg-white/5 border border-white/10 rounded-lg text-sm text-slate-300 hover:border-cyan-500/50 transition-colors">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
        <span className="ml-auto text-sm text-slate-400">{total} événement{total !== 1 ? 's' : ''}</span>
      </div>

      {showF && (
        <div className="mb-4 p-4 bg-white/5 border border-white/10 rounded-xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <select value={filters.action} onChange={e => setFilters(f => ({ ...f, action: e.target.value }))} className={inp}>
              <option value="">Toutes actions</option>
              {Object.entries(ACTION_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <select value={filters.status} onChange={e => setFilters(f => ({ ...f, status: e.target.value }))} className={inp}>
              <option value="">Tous statuts</option>
              <option value="success">Succès</option>
              <option value="failure">Erreur</option>
              <option value="info">Info</option>
            </select>
            <input type="date" value={filters.startDate} onChange={e => setFilters(f => ({ ...f, startDate: e.target.value }))} className={inp} style={{ colorScheme: 'dark' }} />
            <input type="date" value={filters.endDate}   onChange={e => setFilters(f => ({ ...f, endDate: e.target.value }))}   className={inp} style={{ colorScheme: 'dark' }} />
          </div>
          <div className="flex gap-2 mt-3">
            <button onClick={() => fetch(1, filters)} className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-white rounded-lg text-sm font-medium transition-colors">Appliquer</button>
            <button onClick={() => { setFilters(EMPTY_SYS); fetch(1, EMPTY_SYS); }} className="px-4 py-2 bg-white/5 border border-white/10 hover:border-white/20 text-slate-300 rounded-lg text-sm transition-colors">Réinitialiser</button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="bg-white/5 border border-white/10 rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-white/10">
              {['Action', IP_COLUMN, 'Statut', 'Date'].map(h => (
                <th key={h} className={`${h === IP_COLUMN ? 'hidden sm:table-cell ' : ''}px-4 py-3 text-left text-xs font-semibold text-slate-400 uppercase tracking-wider`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              [...Array(5)].map((_, i) => (
                <tr key={i} className="border-b border-white/5">
                  {[...Array(4)].map((_, j) => <td key={j} className="px-4 py-3"><div className="h-4 bg-white/5 rounded animate-pulse" /></td>)}
                </tr>
              ))
            ) : logs.length === 0 ? (
              <tr><td colSpan={4} className="px-4 py-10 text-center text-slate-500">Aucun événement système</td></tr>
            ) : logs.map(log => {
              const meta = ACTION_META[log.action] || { label: log.action, icon: Activity, color: 'text-slate-400', bg: 'bg-white/5' };
              const Icon = meta.icon;
              const st   = STATUS_STYLES[log.status] || STATUS_STYLES.info;
              const StIcon = st.Icon;
              const isExp = expanded === log._id;
              return (
                <>
                  <tr key={log._id} className="border-b border-white/5 hover:bg-white/5 transition-colors cursor-pointer" onClick={() => setExpanded(isExp ? null : log._id)}>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-medium ${meta.bg} ${meta.color}`}>
                        <Icon className="h-3 w-3" />{meta.label}
                      </span>
                      <DeviceIp log={log} className="mt-2 sm:hidden" />
                    </td>
                    <td className="hidden px-4 py-3 sm:table-cell"><DeviceIp log={log} /></td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border ${st.cls}`}>
                        <StIcon className="h-3 w-3" />{st.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-400 whitespace-nowrap">{fmt(log.createdAt)}</td>
                  </tr>
                  {isExp && log.details && Object.keys(log.details).length > 0 && (
                    <tr key={`${log._id}-detail`} className="border-b border-white/5 bg-black/20">
                      <td colSpan={4} className="px-6 py-3">
                        <pre className="text-xs text-slate-300 whitespace-pre-wrap font-mono overflow-x-auto max-h-48">
                          {JSON.stringify(log.details, null, 2)}
                        </pre>
                      </td>
                    </tr>
                  )}
                </>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pagination page={page} pages={pages} loading={loading} onPage={p => fetch(p)} />
    </div>
  );
};

// ─── Onglet 2 : Appels fournisseurs ──────────────────────────────────────────

const EMPTY_PROV = { httpStatus: '', purpose: '', startDate: '', endDate: '' };

const ProviderLogsTab = () => {
  const [logs, setLogs]       = useState([]);
  const [total, setTotal]     = useState(0);
  const [page, setPage]       = useState(1);
  const [pages, setPages]     = useState(1);
  const [stats24h, setStats]  = useState(null);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState(EMPTY_PROV);
  const [showF, setShowF]     = useState(false);

  const fetch = useCallback(async (p = 1, f = filters) => {
    setLoading(true);
    try {
      const { data } = await getProviderLogs({ page: p, limit: 30, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) });
      if (data.success) {
        setLogs(data.logs);
        setTotal(data.total);
        setPages(data.pages);
        setPage(p);
        setStats(data.stats24h);
      }
    } catch { setLogs([]); } finally { setLoading(false); }
  }, [filters]);

  useEffect(() => { fetch(1, EMPTY_PROV); }, []); // eslint-disable-line

  const inp = 'bg-slate-900 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 w-full';

  return (
    <div>
      {/* Stats 24h */}
      {stats24h && (
        <div className="grid grid-cols-3 gap-3 mb-5">
          <StatCard icon={Globe}         label="Appels (24h)"     value={stats24h.total}     color="text-blue-400" />
          <StatCard icon={AlertTriangle} label="Erreurs (24h)"    value={stats24h.errors}    color="text-red-400" />
          <StatCard icon={Activity}      label="Taux d'erreur"    value={`${stats24h.errorRate}%`} color={stats24h.errorRate > 20 ? 'text-red-400' : stats24h.errorRate > 5 ? 'text-yellow-400' : 'text-green-400'} />
        </div>
      )}

      {/* Controls */}
      <div className="flex items-center gap-2 mb-4">
        <button onClick={() => setShowF(v => !v)}
          className={`flex items-center gap-2 px-3 py-2 border rounded-lg text-sm transition-colors ${showF ? 'bg-cyan-500/10 border-cyan-500/30 text-cyan-400' : 'bg-white/5 border-white/10 text-slate-300 hover:border-cyan-500/50'}`}>
          <Filter className="h-4 w-4" /> Filtres
        </button>
        <button onClick={() => fetch(page)}
          className="flex items-center gap-2 px-3 py-2 bg-white/5 border border-white/10 rounded-lg text-sm text-slate-300 hover:border-cyan-500/50 transition-colors">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
        <span className="ml-auto text-sm text-slate-400">{total} appel{total !== 1 ? 's' : ''}</span>
      </div>

      {showF && (
        <div className="mb-4 p-4 bg-white/5 border border-white/10 rounded-xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <select value={filters.purpose} onChange={e => setFilters(f => ({ ...f, purpose: e.target.value }))} className={inp}>
              <option value="">Tous types</option>
              <option value="placement">Placement commande</option>
              <option value="read">Lecture statut</option>
            </select>
            <select value={filters.httpStatus} onChange={e => setFilters(f => ({ ...f, httpStatus: e.target.value }))} className={inp}>
              <option value="">Tous statuts HTTP</option>
              <option value="200">200 — OK</option>
              <option value="400">400 — Bad Request</option>
              <option value="401">401 — Unauthorized</option>
              <option value="404">404 — Not Found</option>
              <option value="429">429 — Rate limit</option>
              <option value="500">500 — Server Error</option>
            </select>
            <input type="date" value={filters.startDate} onChange={e => setFilters(f => ({ ...f, startDate: e.target.value }))} className={inp} style={{ colorScheme: 'dark' }} />
            <input type="date" value={filters.endDate}   onChange={e => setFilters(f => ({ ...f, endDate:   e.target.value }))} className={inp} style={{ colorScheme: 'dark' }} />
          </div>
          <div className="flex gap-2 mt-3">
            <button onClick={() => fetch(1, filters)} className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-white rounded-lg text-sm font-medium transition-colors">Appliquer</button>
            <button onClick={() => { setFilters(EMPTY_PROV); fetch(1, EMPTY_PROV); }} className="px-4 py-2 bg-white/5 border border-white/10 hover:border-white/20 text-slate-300 rounded-lg text-sm transition-colors">Réinitialiser</button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="bg-white/5 border border-white/10 rounded-xl overflow-hidden overflow-x-auto">
        <table className="w-full text-sm min-w-[700px]">
          <thead>
            <tr className="border-b border-white/10">
              {['Fournisseur', 'Méthode / Chemin', 'Type', 'HTTP', 'Durée', 'Date'].map(h => (
                <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-slate-400 uppercase tracking-wider">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              [...Array(5)].map((_, i) => (
                <tr key={i} className="border-b border-white/5">
                  {[...Array(6)].map((_, j) => <td key={j} className="px-4 py-3"><div className="h-4 bg-white/5 rounded animate-pulse" /></td>)}
                </tr>
              ))
            ) : logs.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">Aucun appel fournisseur trouvé</td></tr>
            ) : logs.map(log => (
              <tr key={log._id} className="border-b border-white/5 hover:bg-white/5 transition-colors">
                <td className="px-4 py-3">
                  <p className="text-white font-medium">{log.providerId?.name || '—'}</p>
                  {log.orderId?.orderRef && <p className="text-xs text-slate-500">#{log.orderId.orderRef}</p>}
                </td>
                <td className="px-4 py-3">
                  <span className="text-xs font-mono text-cyan-400">{log.method}</span>
                  <p className="text-xs text-slate-400 mt-0.5 truncate max-w-[180px]">{log.path}</p>
                </td>
                <td className="px-4 py-3">
                  <span className={`text-xs px-2 py-0.5 rounded-md ${log.purpose === 'placement' ? 'bg-violet-500/10 text-violet-400' : 'bg-blue-500/10 text-blue-400'}`}>
                    {log.purpose === 'placement' ? 'Commande' : 'Lecture'}
                  </span>
                </td>
                <td className={`px-4 py-3 text-sm font-bold font-mono ${httpColor(log.httpStatus)}`}>
                  {log.httpStatus ?? '—'}
                </td>
                <td className="px-4 py-3 text-xs text-slate-400">
                  {log.durationMs != null ? `${log.durationMs} ms` : '—'}
                </td>
                <td className="px-4 py-3 text-xs text-slate-400 whitespace-nowrap">
                  {fmt(log.at)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination page={page} pages={pages} loading={loading} onPage={p => fetch(p)} />
    </div>
  );
};

// ─── Onglet 3 : Toutes les activités ─────────────────────────────────────────

const EMPTY_ALL = { category: '', action: '', status: '', startDate: '', endDate: '' };

const AllActivitiesTab = () => {
  const [logs, setLogs]       = useState([]);
  const [total, setTotal]     = useState(0);
  const [page, setPage]       = useState(1);
  const [pages, setPages]     = useState(1);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState(EMPTY_ALL);
  const [showF, setShowF]     = useState(false);
  const [expanded, setExpanded] = useState(null);

  const load = useCallback(async (p = 1, f = filters) => {
    setLoading(true);
    try {
      const { data } = await getAllActivity({ page: p, limit: 30, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) });
      if (data.success) {
        setLogs(data.logs);
        setTotal(data.total);
        setPages(data.pages);
        setPage(p);
      }
    } catch { setLogs([]); } finally { setLoading(false); }
  }, [filters]);

  useEffect(() => { load(1, EMPTY_ALL); }, []); // eslint-disable-line

  const inp = 'bg-slate-900 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 w-full';

  return (
    <div>
      {/* Controls */}
      <div className="flex items-center gap-2 mb-4">
        <button onClick={() => setShowF(v => !v)}
          className={`flex items-center gap-2 px-3 py-2 border rounded-lg text-sm transition-colors ${showF ? 'bg-cyan-500/10 border-cyan-500/30 text-cyan-400' : 'bg-white/5 border-white/10 text-slate-300 hover:border-cyan-500/50'}`}>
          <Filter className="h-4 w-4" /> Filtres
        </button>
        <button onClick={() => load(page)}
          className="flex items-center gap-2 px-3 py-2 bg-white/5 border border-white/10 rounded-lg text-sm text-slate-300 hover:border-cyan-500/50 transition-colors">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
        <span className="ml-auto text-sm text-slate-400">{total} activité{total !== 1 ? 's' : ''}</span>
      </div>

      {showF && (
        <div className="mb-4 p-4 bg-white/5 border border-white/10 rounded-xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <select value={filters.category} onChange={e => setFilters(f => ({ ...f, category: e.target.value }))} className={inp}>
              <option value="">Toutes catégories</option>
              {Object.entries(CATEGORY_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <select value={filters.action} onChange={e => setFilters(f => ({ ...f, action: e.target.value }))} className={inp}>
              <option value="">Toutes actions</option>
              <optgroup label="Authentification">
                <option value="LOGIN">Connexion</option>
                <option value="LOGOUT">Déconnexion</option>
                <option value="REGISTER">Inscription</option>
                <option value="VERIFY_EMAIL">Vérification email</option>
                <option value="PASSWORD_RESET">Réinit. mot de passe</option>
                <option value="PASSWORD_CHANGED">Mdp changé</option>
              </optgroup>
              <optgroup label="Commandes">
                <option value="ORDER_PLACED">Commande passée</option>
                <option value="ORDER_STATUS">Statut commande</option>
                <option value="REFUND">Remboursement</option>
              </optgroup>
              <optgroup label="Compte / Admin">
                <option value="RECHARGE">Recharge solde</option>
                <option value="PROFILE_UPDATE">Profil modifié</option>
              </optgroup>
              <optgroup label="Système">
                <option value="SERVER_START">Démarrage serveur</option>
                <option value="SERVER_ERROR">Erreur serveur</option>
                <option value="MAINTENANCE_ON">Maintenance ON</option>
                <option value="MAINTENANCE_OFF">Maintenance OFF</option>
              </optgroup>
            </select>
            <select value={filters.status} onChange={e => setFilters(f => ({ ...f, status: e.target.value }))} className={inp}>
              <option value="">Tous statuts</option>
              <option value="success">Succès</option>
              <option value="failure">Erreur</option>
              <option value="info">Info</option>
            </select>
            <input type="date" value={filters.startDate} onChange={e => setFilters(f => ({ ...f, startDate: e.target.value }))} className={inp} style={{ colorScheme: 'dark' }} />
            <input type="date" value={filters.endDate}   onChange={e => setFilters(f => ({ ...f, endDate: e.target.value }))}   className={inp} style={{ colorScheme: 'dark' }} />
          </div>
          <div className="flex gap-2 mt-3">
            <button onClick={() => load(1, filters)} className="px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-white rounded-lg text-sm font-medium transition-colors">Appliquer</button>
            <button onClick={() => { setFilters(EMPTY_ALL); load(1, EMPTY_ALL); }} className="px-4 py-2 bg-white/5 border border-white/10 hover:border-white/20 text-slate-300 rounded-lg text-sm transition-colors">Réinitialiser</button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="bg-white/5 border border-white/10 rounded-xl overflow-hidden overflow-x-auto">
        <table className="w-full text-sm min-w-[700px]">
          <thead>
            <tr className="border-b border-white/10">
              {['Utilisateur', IP_COLUMN, 'Action', 'Catégorie', 'Statut', 'Date'].map(h => (
                <th key={h} className={`${h === IP_COLUMN ? 'hidden sm:table-cell ' : ''}px-4 py-3 text-left text-xs font-semibold text-slate-400 uppercase tracking-wider`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              [...Array(5)].map((_, i) => (
                <tr key={i} className="border-b border-white/5">
                  {[...Array(6)].map((_, j) => <td key={j} className="px-4 py-3"><div className="h-4 bg-white/5 rounded animate-pulse" /></td>)}
                </tr>
              ))
            ) : logs.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">Aucune activité trouvée</td></tr>
            ) : logs.map(log => {
              const cat    = CATEGORY_META[log.category] || { label: log.category, icon: Activity, color: 'text-slate-400', bg: 'bg-white/5' };
              const CatIcon = cat.icon;
              const st     = STATUS_STYLES[log.status] || STATUS_STYLES.info;
              const StIcon = st.Icon;
              const actionMeta = ALL_ACTION_META[log.action];
              const isExp = expanded === log._id;
              return (
                <>
                  <tr key={log._id} className="border-b border-white/5 hover:bg-white/5 transition-colors cursor-pointer" onClick={() => setExpanded(isExp ? null : log._id)}>
                    <td className="px-4 py-3">
                      <p className="text-white text-sm font-medium truncate max-w-[140px]">{log.userName || '—'}</p>
                      <p className="text-xs text-slate-500 truncate max-w-[140px]">{log.userEmail || ''}</p>
                      <DeviceIp log={log} className="mt-2 sm:hidden" />
                    </td>
                    <td className="hidden px-4 py-3 sm:table-cell"><DeviceIp log={log} /></td>
                    <td className="px-4 py-3">
                      <span className={`text-xs font-medium font-mono ${actionMeta ? actionMeta.color : 'text-slate-300'}`}>
                        {actionMeta ? actionMeta.label : log.action}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium ${cat.bg} ${cat.color}`}>
                        <CatIcon className="h-3 w-3" />{cat.label}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border ${st.cls}`}>
                        <StIcon className="h-3 w-3" />{st.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-400 whitespace-nowrap">{fmt(log.createdAt)}</td>
                  </tr>
                  {isExp && log.details && Object.keys(log.details).length > 0 && (
                    <tr key={`${log._id}-detail`} className="border-b border-white/5 bg-black/20">
                      <td colSpan={6} className="px-6 py-3">
                        <pre className="text-xs text-slate-300 whitespace-pre-wrap font-mono overflow-x-auto max-h-48">
                          {JSON.stringify(log.details, null, 2)}
                        </pre>
                      </td>
                    </tr>
                  )}
                </>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pagination page={page} pages={pages} loading={loading} onPage={p => load(p)} />
    </div>
  );
};

// ─── Page principale ─────────────────────────────────────────────────────────

const TABS = [
  { id: 'all',      label: 'Toutes les activités', icon: Activity },
  { id: 'system',   label: 'Événements système',   icon: Server },
  { id: 'provider', label: 'Appels fournisseurs',  icon: Globe  },
];

const AdminSystemLogsPage = () => {
  const [tab, setTab] = useState('all');

  return (
    <div className="min-h-screen bg-slate-950 p-4 sm:p-6">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-cyan-500/20 to-violet-600/20 border border-white/10">
            <Server className="h-5 w-5 text-cyan-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Log Système</h1>
            <p className="text-sm text-slate-400">Connexions, commandes, événements serveur et appels fournisseurs</p>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-1 p-1 bg-white/5 border border-white/10 rounded-xl mb-6 w-fit">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                tab === id
                  ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>

        {/* Content */}
        {tab === 'all'      && <AllActivitiesTab />}
        {tab === 'system'   && <SystemEventsTab />}
        {tab === 'provider' && <ProviderLogsTab />}
      </div>
    </div>
  );
};

export default AdminSystemLogsPage;
