// src/pages/admin/AdminOrdersPage.jsx
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Search, ChevronDown, ChevronUp, Clock, CheckCircle, 
  AlertCircle, Eye, RefreshCw, CreditCard, ArrowUpDown,
  FileText, ClipboardList, X, ArrowLeftRight, Package, User, KeyRound
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import adminService from '../../services/adminService';
import { ORDER_STATUSES, orderStatus, statusOf } from '../../utils/orderStatus';
import Pagination from '../../components/admin/Pagination';
import { amountOf, decideOrder, decisionMessage, nextStatuses } from '../../utils/orderDecision';

// ─── Constantes ───────────────────────────────────────────────────────────────
const LIMIT = 20;
const CATEGORIES = ['IMEI', 'Server', 'Rental', 'Credit'];

// ─── Utils ────────────────────────────────────────────────────────────────────
const fmtDate = (d) => d
  ? new Intl.DateTimeFormat('fr-FR', { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit' }).format(new Date(d))
  : '—';

const fmtCurrency = (n) =>
  `${new Intl.NumberFormat('fr-FR').format(n || 0)} FG`;

const humanize = (key) =>
  key.replace(/([A-Z])/g,' $1').replace(/_/g,' ').trim().replace(/^\w/, c => c.toUpperCase());

const extractSubmitted = (order) => {
  const src = order.userSubmittedData || order.fields || {};
  if (src instanceof Map) return [...src.entries()].filter(([,v]) => v !== '' && v != null);
  return Object.entries(src).filter(([,v]) => v !== '' && v != null);
};

const StatusPill = ({ order }) => {
  const { label, icon: Icon, pill } = orderStatus(order);
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold ${pill}`}>
      <Icon className="h-3 w-3 flex-shrink-0" />{label}
    </span>
  );
};

// Ne propose que les passages acceptés par le serveur ; une commande réglée ne se change plus ici.
const StatusSelect = ({ order, onChange, disabled }) => {
  const choices = nextStatuses(order);
  if (!choices.length) return <StatusPill order={order} />;
  const current = statusOf(order);
  return (
    <select aria-label="Statut de la commande" value={current} disabled={disabled} onChange={(e) => onChange(e.target.value)}
      className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50 ${orderStatus(order).pill}`}>
      {[current, ...choices].map((status) => (
        <option key={status} value={status} className="bg-white text-slate-900 dark:bg-slate-800 dark:text-white">{status}</option>
      ))}
    </select>
  );
};

const KpiCard = ({ title, value, icon: Icon, accent }) => {
  const colors = {
    blue:   'bg-blue-50 dark:bg-blue-900/20 text-blue-500',
    green:  'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-500',
    amber:  'bg-amber-50 dark:bg-amber-900/20 text-amber-500',
    purple: 'bg-purple-50 dark:bg-purple-900/20 text-purple-500',
  };
  return (
    <div className="bg-white dark:bg-slate-800 rounded-2xl p-4 border border-slate-100 dark:border-slate-700 shadow-sm">
      <div className={`w-9 h-9 ${colors[accent] || colors.blue} rounded-xl flex items-center justify-center mb-3`}>
        <Icon className="w-5 h-5" />
      </div>
      <p className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white leading-none mb-1">{value}</p>
      <p className="text-xs text-slate-500 dark:text-slate-400">{title}</p>
    </div>
  );
};

// ─── Hook : verrouille le scroll du body pendant qu'un modal est ouvert ────────
// Essentiel sur mobile : sans ça, l'utilisateur peut scroller la page derrière
// le modal (bug classique iOS Safari / Android Chrome).
const useLockBodyScroll = (locked) => {
  useEffect(() => {
    if (!locked) return;
    const original = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = original; };
  }, [locked]);
};

// ─── Modal détails ────────────────────────────────────────────────────────────
const OrderModal = ({ order, saving, message, onClose, onStatusChange, onDeliverySent }) => {
  const navigate  = useNavigate();
  const submitted = extractSubmitted(order);
  const client    = order.userId   || {};
  const service   = order.serviceId || {};
  const isTermine   = order.status === 'Terminé';

  // ✅ Commandes Location : l'admin doit fournir des identifiants de connexion
  // avant de pouvoir clôturer la commande.
  const category   = order.serviceDetails?.category || service.category;
  const isRental    = category === 'Rental';
  const hasDelivery = !!(order.deliveryData?.username && order.deliveryData?.password);
  const canComplete = !isRental || hasDelivery;

  const [username, setUsername] = useState(order.deliveryData?.username || '');
  const [password, setPassword] = useState(order.deliveryData?.password || '');
  const [sending, setSending]   = useState(false);
  const [sendError, setSendError] = useState('');

  const handleSendCredentials = async () => {
    if (!username.trim() || !password.trim()) {
      setSendError("Nom d'utilisateur et mot de passe requis.");
      return;
    }
    setSending(true);
    setSendError('');
    const failure = await onDeliverySent(order, { username: username.trim(), password: password.trim() });
    setSending(false);
    if (failure) setSendError(failure);
  };

  const attemptStatusChange = (newStatus) => {
    if (newStatus === 'Terminé' && !canComplete) {
      setSendError('Envoyez les identifiants avant de terminer cette commande.');
      return;
    }
    onStatusChange(order, newStatus);
  };

  useLockBodyScroll(true);

  // Fermer avec Escape
  useEffect(() => {
    const handler = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  // ✅ Rendu via portail dans <body> : AdminLayout applique un `backdrop-blur`
  // sur le conteneur de page, ce qui crée un "containing block" CSS et piège
  // les enfants en `position: fixed` (ils ne couvrent alors plus l'écran).
  // Le portail contourne totalement ce problème, quel que soit le layout parent.
  return createPortal(
    <div
      // ✅ z-[60] : garanti au-dessus de la sidebar admin (z-50) et de son overlay (z-40)
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="relative bg-white dark:bg-slate-800 w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[92vh] sm:max-h-[88vh]">

        {/* ── Header ── */}
        <div className="relative flex items-start justify-between px-4 sm:px-5 pt-5 sm:pt-5 pb-3 border-b border-slate-100 dark:border-slate-700 flex-shrink-0">
          {/* Drag indicator mobile */}
          <div className="absolute top-2 left-1/2 -translate-x-1/2 w-10 h-1 bg-slate-300 dark:bg-slate-600 rounded-full sm:hidden" />
          <div className="min-w-0 mt-1 sm:mt-0">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
              {service.name || order.serviceDetails?.name || 'Commande'}
            </h2>
            <p className="text-xs text-slate-400 font-mono mt-0.5">#{order._id?.slice(-10)}</p>
          </div>
          <button onClick={onClose}
            className="ml-3 mt-1 sm:mt-0 p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl transition-colors flex-shrink-0">
            <X className="w-5 h-5 text-slate-400" />
          </button>
        </div>

        {/* ── Body scrollable ── */}
        <div className="overflow-y-auto flex-1 min-h-0 px-4 sm:px-5 py-4 space-y-4">

          {/* Statut + montant */}
          <Message message={message} />
          <div className="flex items-center justify-between gap-3 p-3 sm:p-4 bg-slate-50 dark:bg-slate-700/50 rounded-xl">
            <div className="min-w-0">
              <p className="text-xs text-slate-400 mb-1.5">Statut</p>
              <StatusSelect order={order} disabled={saving} onChange={attemptStatusChange} />
            </div>
            <div className="text-right flex-shrink-0">
              <p className="text-xs text-slate-400 mb-1">Montant</p>
              <p className="text-xl sm:text-2xl font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                {fmtCurrency(amountOf(order))}
              </p>
            </div>
          </div>

          {/* Client */}
          <div className="bg-slate-50 dark:bg-slate-700/40 border border-slate-100 dark:border-slate-700 rounded-xl overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-100 dark:border-slate-700/50">
              <User className="w-4 h-4 text-indigo-500 flex-shrink-0" />
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">Client</h3>
            </div>
            <div className="p-4 grid grid-cols-2 gap-3">
              <Field label="Nom"   value={client.name} />
              <Field label="Email" value={client.email} />
              <Field label="Solde" value={fmtCurrency(client.balance)} />
              <Field label="Rôle"  value={client.role} />
            </div>
          </div>

          {/* Service */}
          <div className="bg-slate-50 dark:bg-slate-700/40 border border-slate-100 dark:border-slate-700 rounded-xl overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-100 dark:border-slate-700/50">
              <Package className="w-4 h-4 text-emerald-500 flex-shrink-0" />
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">Service</h3>
            </div>
            <div className="p-4 grid grid-cols-2 gap-3">
              <Field label="Nom"       value={order.serviceDetails?.name || service.name} span />
              <Field label="Catégorie" value={order.serviceDetails?.category || service.category} />
              <Field label="Date"      value={fmtDate(order.createdAt)} />
            </div>
          </div>

          {/* Identifiants à envoyer (commandes Location) */}
          {isRental && ['En cours', 'Terminé'].includes(statusOf(order)) && (
            <div className="bg-blue-50 dark:bg-blue-900/10 border border-blue-100 dark:border-blue-900/30 rounded-xl overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-blue-100 dark:border-blue-900/30">
                <div className="flex items-center gap-2 min-w-0">
                  <KeyRound className="w-4 h-4 text-blue-500 flex-shrink-0" />
                  <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">Identifiants à envoyer</h3>
                </div>
                {hasDelivery && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 flex-shrink-0">
                    <CheckCircle className="w-3 h-3" /> Envoyés
                  </span>
                )}
              </div>
              <div className="p-4 space-y-3">
                {!hasDelivery && (
                  <p className="text-xs text-blue-700 dark:text-blue-300">
                    Renseignez les identifiants du compte loué pour ce client. La commande ne peut pas être marquée "Terminé" tant qu'ils ne sont pas envoyés.
                  </p>
                )}
                <input type="text" value={username} onChange={e => setUsername(e.target.value)}
                  placeholder="Nom d'utilisateur"
                  className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 rounded-lg text-sm dark:text-white focus:ring-2 focus:ring-blue-500 focus:outline-none" />
                <input type="text" value={password} onChange={e => setPassword(e.target.value)}
                  placeholder="Mot de passe"
                  className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 rounded-lg text-sm dark:text-white focus:ring-2 focus:ring-blue-500 focus:outline-none" />
                {sendError && (
                  <p className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" /> {sendError}
                  </p>
                )}
                <button onClick={handleSendCredentials} disabled={sending || !username.trim() || !password.trim()}
                  className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-colors">
                  {sending ? 'Envoi...' : hasDelivery ? 'Mettre à jour et renvoyer' : 'Envoyer au client'}
                </button>
              </div>
            </div>
          )}

          {/* Données soumises */}
          {submitted.length > 0 && (
            <div className="bg-purple-50 dark:bg-purple-900/10 border border-purple-100 dark:border-purple-900/30 rounded-xl overflow-hidden">
              <div className="flex items-center gap-2 px-4 py-2.5 border-b border-purple-100 dark:border-purple-900/30">
                <ClipboardList className="w-4 h-4 text-purple-500 flex-shrink-0" />
                <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  Données client ({submitted.length})
                </h3>
              </div>
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
                {submitted.map(([key, value]) => (
                  <div key={key} className="bg-white dark:bg-slate-700 rounded-xl p-3 border border-purple-100 dark:border-purple-900/30 min-w-0">
                    <p className="text-xs font-semibold text-purple-500 uppercase tracking-wide mb-1">{humanize(key)}</p>
                    <p className="text-sm font-mono text-slate-900 dark:text-white break-all">
                      {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Notes admin */}
          {order.adminNotes && (
            <div className="bg-amber-50 dark:bg-amber-900/10 border border-amber-100 dark:border-amber-900/30 rounded-xl p-4">
              <div className="flex items-center gap-2 mb-2">
                <FileText className="w-4 h-4 text-amber-500 flex-shrink-0" />
                <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">Note (visible par le client)</p>
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-300 break-words">{order.adminNotes}</p>
            </div>
          )}

          {/* Bouton remboursement N2 */}
          {isTermine && (
            <div className="bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800 rounded-xl p-4">
              <div className="flex items-start gap-2 mb-3">
                <AlertCircle className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">Litige technique</p>
                  <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">
                    Le service n'a pas été rendu malgré le statut Terminé ?
                  </p>
                </div>
              </div>
              <button onClick={() => { onClose(); navigate('/admin/refund', { state: { order } }); }}
                className="w-full py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-sm font-semibold transition-colors flex items-center justify-center gap-2">
                <ArrowLeftRight className="w-4 h-4 flex-shrink-0" />
                Transférer vers Remboursement
              </button>
            </div>
          )}
        </div>

        {/* ── Footer ── */}
        {/* pb ajouté : évite que les boutons soient masqués par la barre gestuelle iOS/Android */}
        <div className="px-4 sm:px-5 py-3 sm:py-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-4 border-t border-slate-100 dark:border-slate-700 flex gap-2 sm:gap-3 flex-shrink-0">
          {nextStatuses(order).includes('Terminé') && (
            <button
              onClick={() => attemptStatusChange('Terminé')}
              disabled={saving || !canComplete}
              title={!canComplete ? 'Envoyez les identifiants avant de terminer cette commande.' : undefined}
              className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
              → Terminer
            </button>
          )}
          <button onClick={onClose}
            className="flex-1 py-2.5 border border-slate-200 dark:border-slate-600 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-xl text-sm font-medium transition-colors">
            Fermer
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

// ─── Composant Field ──────────────────────────────────────────────────────────
const Message = ({ message }) => message && (
  <p role={message.ok ? 'status' : 'alert'} className={`rounded-xl border p-3 text-sm ${message.ok
    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950 dark:text-emerald-200'
    : 'border-red-200 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-950 dark:text-red-200'}`}>{message.text}</p>
);

const Field = ({ label, value, span }) => (
  <div className={`min-w-0 ${span ? 'col-span-2' : ''}`}>
    <p className="text-xs text-slate-400 mb-0.5">{label}</p>
    <p className="text-sm font-medium text-slate-900 dark:text-white break-all">{value || '—'}</p>
  </div>
);

// ─── Page principale ──────────────────────────────────────────────────────────
const AdminOrdersPage = () => {
  const [params, setParams]         = useSearchParams();
  const [orders, setOrders]         = useState([]);
  const [stats, setStats]           = useState({ total: 0, completed: 0, pending: 0, revenue: 0 });
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading]       = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError]           = useState('');
  const [message, setMessage]       = useState(null); // { ok, text } : résultat de la dernière décision
  const [saving, setSaving]         = useState(false);
  const [selectedId, setSelectedId] = useState(null);

  // Les filtres vivent dans l'adresse : les liens du menu (?category=IMEI) et le bouton Retour fonctionnent.
  const filters = {
    category: params.get('category') || '', status: params.get('status') || '', search: params.get('search') || '',
    sort: params.get('sort') || 'date', direction: params.get('direction') || 'desc', page: Number(params.get('page')) || 1,
  };
  const query = params.toString();
  const [searchTerm, setSearchTerm] = useState(filters.search);
  const lastRequest = useRef(0);
  const selectedOrder = orders.find((o) => o._id === selectedId);

  const change = useCallback((values) => setParams((previous) => {
    const next = new URLSearchParams(previous);
    Object.entries({ page: '', ...values }).forEach(([key, value]) => (value ? next.set(key, value) : next.delete(key)));
    return next;
  }, { replace: true }), [setParams]);

  // Recherche, filtres, tri et totaux sont calculés par le serveur, sur toutes les commandes.
  const fetchOrders = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true); else setLoading(true);
    setError('');
    const request = ++lastRequest.current; // une réponse en retard ne remplace pas la plus récente
    try {
      const { data } = await adminService.getAllOrders({ ...Object.fromEntries(new URLSearchParams(query)), limit: LIMIT });
      if (request !== lastRequest.current) return;
      setOrders(data.data);
      setStats(data.stats);
      setPagination(data.pagination);
    } catch (err) {
      if (request === lastRequest.current) setError(err.message);
    } finally {
      if (request === lastRequest.current) { setLoading(false); setRefreshing(false); }
    }
  }, [query]);

  useEffect(() => { fetchOrders(); }, [fetchOrders]);

  // Adresse changée ailleurs (menu, bouton Retour) : le champ suit.
  useEffect(() => { setSearchTerm((term) => (term.trim() === filters.search ? term : filters.search)); }, [filters.search]);

  useEffect(() => {
    const term = searchTerm.trim();
    if (term === filters.search) return undefined;
    const timer = setTimeout(() => change({ search: term }), 350);
    return () => clearTimeout(timer);
  }, [searchTerm, filters.search, change]);

  const replaceOrder = (updated) => setOrders((list) => list.map((o) => (o._id === updated._id ? { ...o, ...updated } : o)));

  const handleStatusChange = async (order, status) => {
    setMessage(null);
    setSaving(true);
    try {
      const res = await decideOrder(order, status, (extra) => adminService.updateOrderStatus(order._id, status, extra));
      if (!res) return;
      replaceOrder(res.data.data);
      setMessage({ ok: true, text: decisionMessage(status, res.data.refundedAmount) });
    } catch (err) {
      setMessage({ ok: false, text: err.message });
    } finally {
      setSaving(false);
    }
  };

  /** Renvoie le message d'erreur, ou '' si les identifiants sont envoyés. */
  const handleDeliverySent = async (order, deliveryData) => {
    try {
      const res = await adminService.updateOrder(order._id, { deliveryData });
      replaceOrder({ _id: order._id, deliveryData: res.data.data.deliveryData });
      return '';
    } catch (err) {
      return err.message;
    }
  };

  const openOrder = (order) => { setMessage(null); setSelectedId(order._id); };

  const SortBtn = ({ col, label }) => (
    <button onClick={() => change({ sort: col, direction: filters.sort === col && filters.direction === 'desc' ? 'asc' : 'desc' })}
      className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors">
      {label}
      {filters.sort === col
        ? (filters.direction === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)
        : <ArrowUpDown className="w-3 h-3 opacity-40" />}
    </button>
  );

  return (
    <div className="w-full min-w-0 py-4 sm:py-6 px-3 sm:px-6 overflow-x-hidden">
      <div className="max-w-7xl mx-auto space-y-4 sm:space-y-5">

        {/* En-tête */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-3xl font-bold text-white truncate">Commandes</h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              {stats.total} commande{stats.total > 1 ? 's' : ''}
            </p>
          </div>
          <button onClick={() => fetchOrders(true)} disabled={refreshing}
            className="flex-shrink-0 flex items-center gap-2 px-3 sm:px-4 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-600 dark:text-slate-300 text-sm font-medium hover:bg-slate-50 transition-colors shadow-sm disabled:opacity-60">
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Actualiser</span>
          </button>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard title="Total"            value={stats.total}              icon={Package}     accent="blue" />
          <KpiCard title="Terminées"        value={stats.completed}          icon={CheckCircle} accent="green" />
          <KpiCard title="En cours"         value={stats.pending}            icon={Clock}       accent="amber" />
          <KpiCard title="Chiffre d'aff."   value={fmtCurrency(stats.revenue)} icon={CreditCard} accent="purple" />
        </div>

        {/* Filtres */}
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm p-3 sm:p-4">
          <div className="flex flex-col gap-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input type="text" placeholder="Client, email, service, numéro de commande, IMEI…"
                value={searchTerm} onChange={e => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-4 py-2.5 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            </div>
            <div className="flex gap-2 flex-wrap">
              {[
                { key:'category', label:'Catégorie', opts: [{ v:'', l:'Toutes catégories' }, ...CATEGORIES.map(c => ({ v:c, l:c }))] },
                { key:'status', label:'Statut', opts: [{ v:'', l:'Tous statuts' }, ...ORDER_STATUSES.map(s => ({ v:s, l:s }))] },
              ].map(({ key, label, opts }) => (
                <select key={key} aria-label={label} value={filters[key]} onChange={e => change({ [key]: e.target.value })}
                  className="flex-1 min-w-[130px] px-3 py-2 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl text-sm text-slate-700 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                  {opts.map(o => <option key={o.v} value={o.v}>{o.l}</option>)}
                </select>
              ))}
            </div>
          </div>
        </div>
        {!selectedOrder && <Message message={message} />}


        {/* Contenu */}
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm overflow-hidden">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3">
              <div className="w-10 h-10 border-4 border-slate-200 dark:border-slate-700 border-t-indigo-500 rounded-full animate-spin" />
              <p className="text-sm text-slate-400">Chargement…</p>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3 px-6 text-center">
              <AlertCircle className="w-10 h-10 text-red-400" />
              <p className="text-slate-600 dark:text-slate-300 text-sm">{error}</p>
              <button onClick={() => fetchOrders()} className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-sm font-medium hover:bg-indigo-700 transition-colors">
                Réessayer
              </button>
            </div>
          ) : orders.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3 px-6 text-center">
              <Package className="w-10 h-10 text-slate-300 dark:text-slate-600" />
              <p className="text-slate-500 dark:text-slate-400 text-sm font-medium">Aucune commande trouvée</p>
            </div>
          ) : (
            <>
              {/* ── TABLE desktop (md+) ── */}
              <div className="hidden md:block overflow-x-auto">
                <table className="min-w-full">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-700/50">
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Client</th>
                      <th className="px-4 py-3 text-left"><SortBtn col="service" label="Service" /></th>
                      <th className="px-4 py-3 text-left"><SortBtn col="date" label="Date" /></th>
                      <th className="px-4 py-3 text-right"><SortBtn col="price" label="Prix" /></th>
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Statut</th>
                      <th className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50 dark:divide-slate-700/50">
                    {orders.map(order => (
                      <tr key={order._id} onClick={() => openOrder(order)}
                        className="hover:bg-slate-50 dark:hover:bg-slate-700/30 transition-colors cursor-pointer">
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-500 flex items-center justify-center flex-shrink-0 text-white text-sm font-bold">
                              {(order.userId?.name || 'U').charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{order.userId?.name || '—'}</p>
                              <p className="text-xs text-slate-400 truncate">{order.userId?.email || '—'}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="text-sm font-medium text-slate-900 dark:text-white truncate max-w-[160px]">
                            {order.serviceId?.name || order.serviceDetails?.name || '—'}
                          </p>
                          <p className="text-xs text-slate-400">{order.serviceId?.category || order.serviceDetails?.category || '—'}</p>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{fmtDate(order.createdAt)}</td>
                        <td className="px-4 py-3.5 text-right">
                          <span className="text-sm font-bold text-slate-900 dark:text-white">
                            {fmtCurrency(amountOf(order))}
                          </span>
                        </td>
                        <td className="px-4 py-3.5" onClick={e => e.stopPropagation()}>
                          <StatusSelect order={order} disabled={saving} onChange={(status) => handleStatusChange(order, status)} />
                        </td>
                        <td className="px-4 py-3.5 text-center" onClick={e => e.stopPropagation()}>
                          <button onClick={() => openOrder(order)}
                            className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg transition-colors">
                            <Eye className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* ── LISTE mobile (< md) ── */}
              <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-700">
                {orders.map(order => (
                  <button key={order._id} onClick={() => openOrder(order)}
                    className="w-full text-left px-4 py-4 hover:bg-slate-50 dark:hover:bg-slate-700/30 active:bg-slate-100 transition-colors">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-500 flex items-center justify-center flex-shrink-0 text-white font-bold text-sm">
                        {(order.userId?.name || 'U').charAt(0).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {order.userId?.name || '—'}
                          </p>
                          <StatusPill order={order} />
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mb-1">
                          {order.serviceId?.name || order.serviceDetails?.name || '—'}
                        </p>
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-slate-900 dark:text-white">
                            {fmtCurrency(amountOf(order))}
                          </span>
                          <span className="text-xs text-slate-400">{fmtDate(order.createdAt)}</span>
                        </div>
                      </div>
                    </div>
                  </button>
                ))}
              </div>

              {/* Footer */}
              <div className="px-4 py-3 bg-slate-50 dark:bg-slate-700/30 border-t border-slate-100 dark:border-slate-700">
                <p className="text-xs text-slate-400">
                  {stats.total} commande{stats.total > 1 ? 's' : ''}
                </p>
              </div>
            </>
          )}
        </div>
      </div>

      {/* ── Pagination ── */}
      <div className="mt-5"><Pagination info={pagination} onPage={(page) => change({ page: String(page) })} /></div>

      {selectedOrder && (
        <OrderModal
          key={selectedOrder._id}
          order={selectedOrder}
          saving={saving}
          message={message}
          onClose={() => { setSelectedId(null); setMessage(null); }}
          onStatusChange={handleStatusChange}
          onDeliverySent={handleDeliverySent}
        />
      )}
    </div>
  );
};

export default AdminOrdersPage;
