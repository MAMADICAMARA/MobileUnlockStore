// src/pages/admin/ProviderDashboard.jsx
import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Eye, RotateCcw, Wallet2, XCircle, CheckCircle2, Clock3, X,
  Search, AlertTriangle, Wrench, Bot, BotOff, Key, Copy, FileText,
} from 'lucide-react';
import adminService from '../../services/adminService';

const formatDate = (d) => d ? new Date(d).toLocaleString('fr-FR') : '—';
const formatCurrency = (amount) => new Intl.NumberFormat('fr-FR').format(amount || 0) + ' FG';

const STATUS_META = {
  'Terminé':   { label: '✅ Terminé',   color: 'bg-green-100 text-green-700' },
  'En cours':  { label: '⏳ En cours',  color: 'bg-yellow-100 text-yellow-700' },
  'en cours':  { label: '⏳ En cours',  color: 'bg-yellow-100 text-yellow-700' },
  'Échoué':    { label: '❌ Échoué',    color: 'bg-red-100 text-red-700' },
  'Rejeté':    { label: '❌ Rejeté',    color: 'bg-red-100 text-red-700' },
  'Remboursé': { label: '💰 Remboursé', color: 'bg-purple-100 text-purple-700' },
  'Annulé':    { label: '🚫 Annulé',    color: 'bg-gray-100 text-gray-600' },
};

const ENGINE_STATE_META = {
  queued:      { label: '🕐 En file',       color: 'bg-slate-100 text-slate-600' },
  placing:     { label: '⚡ Placement…',    color: 'bg-blue-100 text-blue-700' },
  retry_wait:  { label: '🔄 Attente',       color: 'bg-yellow-100 text-yellow-700' },
  unknown:     { label: '⚠️ Inconnu',       color: 'bg-orange-100 text-orange-700' },
  submitted:   { label: '📤 Soumis',        color: 'bg-blue-50 text-blue-600' },
  processing:  { label: '⚙️ En traitement', color: 'bg-indigo-100 text-indigo-700' },
  unavailable: { label: '😴 Indisponible',  color: 'bg-gray-100 text-gray-500' },
  success:     { label: '✅ Livré',         color: 'bg-green-100 text-green-700' },
  rejected:    { label: '❌ Rejeté',        color: 'bg-red-100 text-red-700' },
  not_placed:  { label: '⚠️ Non placé',    color: 'bg-red-50 text-red-600' },
  manual:      { label: '🔧 Manuel',        color: 'bg-amber-100 text-amber-700' },
};

const RESOLVE_DECISIONS = [
  { value: 'confirm_not_placed', label: 'Confirmer non envoyé' },
  { value: 'attach_uuid',        label: 'Attacher un UUID fournisseur' },
  { value: 'take_over',          label: 'Prise en charge manuelle' },
];

// Statuts où la commande est encore active (polling utile)
const ACTIVE_STATUSES = new Set(['En cours', 'en cours', 'queued', 'placing', 'submitted', 'processing', 'retry_wait', 'unknown', 'unavailable']);

const ProviderDashboard = () => {
  const [orders,       setOrders]       = useState([]);
  const [providers,    setProviders]    = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [filters,      setFilters]      = useState({ providerId: '', status: '' });
  const [selected,     setSelected]     = useState(null);
  const [actionLoading,setActionLoading]= useState(false);
  const [resolveModal, setResolveModal] = useState(null);
  const [copiedDetail, setCopiedDetail] = useState(false);
  const [lastUpdated,  setLastUpdated]  = useState(null);

  // ─── Fetch commandes ───────────────────────────────────────────────────────
  const doFetchOrders = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const params = { limit: 50 };
      if (filters.providerId) params.providerId = filters.providerId;
      if (filters.status)     params.status     = filters.status;
      const res = await adminService.getProviderOrders(params);
      setOrders(res.data?.data || []);
      setLastUpdated(new Date());
    } catch (err) {
      if (!silent) console.error('Erreur chargement commandes fournisseurs:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [filters.providerId, filters.status]);

  // Chargement initial + changement de filtre
  useEffect(() => { doFetchOrders(false); }, [doFetchOrders]);

  // Polling live des commandes (8s)
  useEffect(() => {
    const id = setInterval(() => doFetchOrders(true), 8000);
    return () => clearInterval(id);
  }, [doFetchOrders]);

  // Chargement initial des fournisseurs
  useEffect(() => {
    adminService.getAllProviders().then(res => setProviders(res.data?.data || [])).catch(() => {});
  }, []);

  // Polling live des soldes fournisseurs (30s)
  useEffect(() => {
    const id = setInterval(() => {
      adminService.getAllProviders()
        .then(res => setProviders(res.data?.data || []))
        .catch(() => {});
    }, 30_000);
    return () => clearInterval(id);
  }, []);

  // Polling live du détail ouvert (5s)
  useEffect(() => {
    if (!selected?._id) return;
    const poll = async () => {
      try {
        const res = await adminService.getOrderById(selected._id);
        const o = res.data?.data || res.data;
        if (!o?._id) return;
        setSelected(o);
        setOrders(prev => prev.map(ord => ord._id === o._id ? { ...ord, ...o } : ord));
      } catch { /* silent */ }
    };
    const id = setInterval(poll, 5000);
    return () => clearInterval(id);
  }, [selected?._id]);

  // ─── Stats ─────────────────────────────────────────────────────────────────
  const stats = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const todayOrders = orders.filter(o => new Date(o.createdAt) >= today);
    return {
      total:     todayOrders.length,
      enCours:   orders.filter(o => ['En cours', 'en cours'].includes(o.status)).length,
      terminees: orders.filter(o => o.status === 'Terminé').length,
      echouees:  orders.filter(o => ['Échoué', 'Rejeté'].includes(o.status)).length,
    };
  }, [orders]);

  // ─── Actions ───────────────────────────────────────────────────────────────
  const handleCheck = async (order) => {
    setActionLoading(true);
    try {
      await adminService.checkProviderOrder(order._id);
      await doFetchOrders(true);
      if (selected?._id === order._id) {
        const res = await adminService.getOrderById(order._id).catch(() => null);
        if (res) setSelected(res.data?.data || res.data);
      }
    } catch (err) {
      alert(err.message || 'Erreur lors de la vérification.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleReconcile = async (order) => {
    setActionLoading(true);
    try {
      await adminService.reconcileProviderOrder(order._id);
      await doFetchOrders(true);
    } catch (err) {
      alert(err.message || 'Erreur lors de la réconciliation.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleResolveSubmit = async () => {
    if (!resolveModal) return;
    if (resolveModal.note.trim().length < 5) { alert('La note doit faire au moins 5 caractères.'); return; }
    setResolveModal(m => ({ ...m, loading: true }));
    try {
      const payload = { decision: resolveModal.decision, note: resolveModal.note };
      if (resolveModal.decision === 'attach_uuid') payload.providerOrderUuid = resolveModal.providerUuid;
      await adminService.resolveProviderOrder(resolveModal.orderId, payload);
      setResolveModal(null);
      await doFetchOrders(true);
    } catch (err) {
      alert(err.message || 'Erreur lors de la résolution.');
      setResolveModal(m => ({ ...m, loading: false }));
    }
  };

  const handleRetry = async (order) => {
    setActionLoading(true);
    try {
      await adminService.retryProviderOrder(order._id);
      await doFetchOrders(true);
    } catch (err) {
      alert(err.message || 'Erreur lors du renvoi.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRefund = async (order) => {
    if (!window.confirm('Rembourser cette commande ?')) return;
    setActionLoading(true);
    try {
      await adminService.refundProviderOrder(order._id);
      await doFetchOrders(true);
      setSelected(null);
    } catch (err) {
      alert(err.message || 'Erreur lors du remboursement.');
    } finally {
      setActionLoading(false);
    }
  };

  // ─── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">

      {/* En-tête avec indicateur live */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-800 dark:text-white">
          Tableau de bord fournisseurs
        </h1>
        <div className="flex items-center gap-2 text-xs">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
          </span>
          <span className="text-emerald-600 dark:text-emerald-400 font-medium">En direct</span>
          {lastUpdated && (
            <span className="text-gray-400">
              · {lastUpdated.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
          )}
        </div>
      </div>

      {/* Statistiques */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <StatCard icon={Clock3}      label="Total aujourd'hui" value={stats.total}     color="from-blue-400 to-cyan-400" />
        <StatCard icon={Clock3}      label="En cours"          value={stats.enCours}   color="from-yellow-400 to-amber-400" />
        <StatCard icon={CheckCircle2}label="Terminées"         value={stats.terminees} color="from-green-400 to-emerald-400" />
        <StatCard icon={XCircle}     label="Échouées"          value={stats.echouees}  color="from-red-400 to-rose-400" />
      </div>

      {/* Soldes fournisseurs */}
      {providers.length > 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-100 dark:border-white/10 shadow-sm p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-3 flex items-center gap-1.5">
            <Wallet2 className="w-3.5 h-3.5" /> Soldes fournisseurs
            <span className="ml-auto text-emerald-500 font-normal normal-case tracking-normal">↻ toutes les 30s</span>
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {providers.map(p => {
              const bal = p.capabilities?.balance ?? null;
              const cur = p.capabilities?.currency || '';
              const low = bal != null && bal < 5;
              return (
                <div key={p._id} className={`flex items-center justify-between gap-2 px-4 py-3 rounded-lg border ${
                  low
                    ? 'border-red-200 bg-red-50 dark:bg-red-900/10 dark:border-red-800'
                    : 'border-gray-100 dark:border-white/10 bg-gray-50 dark:bg-white/5'
                }`}>
                  <div className="flex items-center gap-2 min-w-0">
                    {p.automationEnabled
                      ? <Bot    className="w-4 h-4 text-blue-500 flex-shrink-0" />
                      : <BotOff className="w-4 h-4 text-gray-400 flex-shrink-0" />}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{p.name}</p>
                      <p className="text-xs text-gray-400">{p.isActive ? 'Actif' : 'Inactif'} · {p.automationEnabled ? 'Auto ON' : 'Auto OFF'}</p>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    {bal == null ? (
                      <span className="text-xs text-gray-400 italic">Non testé</span>
                    ) : (
                      <>
                        <p className={`text-base font-bold ${low ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-white'}`}>
                          {new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(bal)}
                        </p>
                        {cur && <p className="text-xs text-gray-400">{cur}</p>}
                        {low && <p className="text-xs text-red-500 font-medium">⚠ Solde faible</p>}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Filtres */}
      <div className="flex flex-wrap gap-3">
        <select value={filters.providerId} onChange={e => setFilters(f => ({ ...f, providerId: e.target.value }))}
          className="px-3 py-2 border border-gray-300 dark:border-white/10 dark:bg-slate-800 dark:text-white rounded-lg text-sm">
          <option value="">Tous les fournisseurs</option>
          {providers.map(p => <option key={p._id} value={p._id}>{p.name}</option>)}
        </select>
        <select value={filters.status} onChange={e => setFilters(f => ({ ...f, status: e.target.value }))}
          className="px-3 py-2 border border-gray-300 dark:border-white/10 dark:bg-slate-800 dark:text-white rounded-lg text-sm">
          <option value="">Tous les statuts</option>
          {['En cours', 'Terminé', 'Échoué', 'Rejeté', 'Remboursé'].map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {/* Tableau */}
      <div className="bg-white dark:bg-slate-800 shadow-md rounded-xl overflow-hidden border border-gray-100 dark:border-white/10">
        {loading ? (
          <div className="p-12 text-center text-gray-500">Chargement...</div>
        ) : orders.length === 0 ? (
          <div className="p-12 text-center text-gray-500">Aucune commande automatique pour le moment.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 dark:divide-white/10">
              <thead className="bg-gray-50 dark:bg-white/5">
                <tr>
                  {['ID commande', 'Client', 'Service', 'Fournisseur', 'Statut', 'Moteur', 'Actions'].map(h => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-slate-800 divide-y divide-gray-200 dark:divide-white/10">
                {orders.map(order => {
                  const meta = STATUS_META[order.status] || { label: order.status, color: 'bg-gray-100 text-gray-600' };
                  const eng  = ENGINE_STATE_META[order.providerState] || null;
                  const ps   = order.providerState;
                  const isActive    = ACTIVE_STATUSES.has(order.status) || ACTIVE_STATUSES.has(ps);
                  const canCheck     = ['submitted', 'processing', 'unavailable', 'retry_wait', 'unknown'].includes(ps);
                  const canReconcile = ps === 'unknown';
                  const canResolve   = ['unknown', 'manual', 'not_placed'].includes(ps);
                  const canRetry     = ['not_placed', 'rejected', 'manual'].includes(ps);
                  const canRefund    = ['Échoué', 'Rejeté'].includes(order.status) || ['rejected', 'not_placed'].includes(ps);
                  return (
                    <tr key={order._id} className="hover:bg-gray-50 dark:hover:bg-white/5 transition">
                      <td className="px-4 py-3">
                        <span className="text-xs font-mono text-gray-500">#{order._id.slice(-8)}</span>
                        {isActive && (
                          <span className="ml-1.5 inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" title="En cours" />
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-800 dark:text-gray-200">{order.userId?.name || '—'}</td>
                      <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300">{order.serviceDetails?.name}</td>
                      <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300">{order.providerId?.name || '—'}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${meta.color}`}>{meta.label}</span>
                      </td>
                      <td className="px-4 py-3">
                        {eng
                          ? <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${eng.color}`}>{eng.label}</span>
                          : <span className="text-gray-400 text-xs">—</span>
                        }
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button onClick={() => setSelected(order)}
                            title="Voir le détail"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-blue-600 bg-blue-50 rounded-lg hover:bg-blue-100 transition">
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {canCheck && (
                            <button onClick={() => handleCheck(order)} disabled={actionLoading}
                              title="Vérifier maintenant"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-cyan-600 bg-cyan-50 rounded-lg hover:bg-cyan-100 transition disabled:opacity-50">
                              <Search className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canReconcile && (
                            <button onClick={() => handleReconcile(order)} disabled={actionLoading}
                              title="Réconcilier"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-orange-600 bg-orange-50 rounded-lg hover:bg-orange-100 transition disabled:opacity-50">
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canResolve && (
                            <button onClick={() => setResolveModal({ orderId: order._id, label: `#${order._id.slice(-8)}`, decision: 'confirm_not_placed', note: '', providerUuid: '', loading: false })}
                              title="Résoudre manuellement"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-amber-700 bg-amber-50 rounded-lg hover:bg-amber-100 transition">
                              <Wrench className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canRetry && (
                            <button onClick={() => handleRetry(order)} disabled={actionLoading}
                              title="Renvoyer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-amber-600 bg-amber-50 rounded-lg hover:bg-amber-100 transition disabled:opacity-50">
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canRefund && (
                            <button onClick={() => handleRefund(order)} disabled={actionLoading}
                              title="Rembourser"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-purple-600 bg-purple-50 rounded-lg hover:bg-purple-100 transition disabled:opacity-50">
                              <Wallet2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Panneau détail (modal) ── */}
      {selected && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4"
          onClick={() => setSelected(null)}
        >
          <div
            className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            {/* Barre supérieure */}
            <div className="sticky top-0 bg-white dark:bg-slate-800 border-b border-gray-200 dark:border-white/10 px-6 py-4 flex items-center justify-between rounded-t-2xl z-10">
              <div>
                <h2 className="text-lg font-bold text-gray-800 dark:text-white">Détail de la commande</h2>
                <p className="text-xs text-gray-400 font-mono">#{selected._id?.slice(-12)}</p>
              </div>
              <div className="flex items-center gap-3">
                {/* Indicateur live */}
                <div className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                  </span>
                  Live 5s
                </div>
                <button onClick={() => setSelected(null)} className="p-2 hover:bg-gray-100 dark:hover:bg-white/10 rounded-lg transition">
                  <X className="w-5 h-5 text-gray-500" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-4 text-sm">

              {/* ── Code de déverrouillage (automatique) ── */}
              {selected.providerReplay && (
                <div className="p-4 bg-green-50 dark:bg-green-900/20 border border-green-300 dark:border-green-700 rounded-xl">
                  <p className="text-xs font-semibold text-green-700 dark:text-green-400 mb-2 flex items-center gap-1.5 uppercase tracking-wider">
                    <Key className="w-3.5 h-3.5" /> Code de déverrouillage
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-sm font-mono font-bold text-green-800 dark:text-green-200 break-all select-all">
                      {selected.providerReplay}
                    </code>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(selected.providerReplay).catch(() => {});
                        setCopiedDetail(true);
                        setTimeout(() => setCopiedDetail(false), 2500);
                      }}
                      className="flex-shrink-0 p-1.5 rounded-lg bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300 hover:bg-green-200 dark:hover:bg-green-800/60 transition"
                      title="Copier"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                  </div>
                  {copiedDetail && <p className="text-xs text-green-600 dark:text-green-400 mt-1 font-semibold">✅ Copié !</p>}
                </div>
              )}

              {/* ── Infos techniques ── */}
              <div className="space-y-2.5">
                <DetailRow label="ID site"           value={selected._id}                                                      mono />
                <DetailRow label="UUID fournisseur"  value={selected.providerOrderUuid || '—'}                                 mono />
                <DetailRow label="Réf. placement"    value={selected.providerReferenceId || '—'}                               mono />
                <DetailRow label="Client"            value={`${selected.userId?.name || '—'} (${selected.userId?.email || ''})`} />
                <DetailRow label="Service"           value={selected.serviceDetails?.name || '—'} />
                <DetailRow label="Fournisseur"       value={selected.providerId?.name || '—'} />
                <DetailRow label="État moteur"       value={ENGINE_STATE_META[selected.providerState]?.label || selected.providerState || '—'} />
                <DetailRow label="Statut"            value={STATUS_META[selected.status]?.label || selected.status || '—'} />
                <DetailRow label="Montant"           value={formatCurrency(selected.amount)} />
                <DetailRow label="Tentatives"        value={String(selected.providerAttempt || 0)} />
                <DetailRow label="Envoyé le"         value={formatDate(selected.providerSentAt)} />
                <DetailRow label="Prochaine action"  value={formatDate(selected.providerNextActionAt)} />
                <DetailRow label="Terminé le"        value={formatDate(selected.completedAt)} />
                <DetailRow label="Créé le"           value={formatDate(selected.createdAt)} />
              </div>

              {/* ── Données soumises par l'utilisateur ── */}
              {selected.userSubmittedData && Object.keys(selected.userSubmittedData).length > 0 && (
                <div className="border border-gray-200 dark:border-white/10 rounded-xl p-4">
                  <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-3 flex items-center gap-1.5 uppercase tracking-wider">
                    <FileText className="w-3.5 h-3.5" /> Données soumises
                  </p>
                  <div className="space-y-2">
                    {Object.entries(selected.userSubmittedData).map(([k, v]) => (
                      <DetailRow key={k} label={k.replace(/([A-Z])/g, ' $1').trim()} value={String(v)} mono />
                    ))}
                  </div>
                </div>
              )}

              {/* ── Données de livraison (admin) ── */}
              {selected.deliveryData && Object.keys(selected.deliveryData).length > 0 && (
                <div className="border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/10 rounded-xl p-4">
                  <p className="text-xs font-semibold text-green-700 dark:text-green-400 mb-3 flex items-center gap-1.5 uppercase tracking-wider">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Données de livraison
                  </p>
                  <div className="space-y-2">
                    {Object.entries(selected.deliveryData).map(([k, v]) => (
                      <DetailRow key={k} label={k.replace(/([A-Z])/g, ' $1').trim()} value={String(v)} mono />
                    ))}
                  </div>
                </div>
              )}

              {/* ── Erreur fournisseur ── */}
              {selected.providerLastError && (
                <div className="p-3 bg-red-50 dark:bg-red-900/20 rounded-lg text-xs text-red-700 dark:text-red-300 break-all">
                  <span className="font-semibold">Erreur fournisseur :</span> {selected.providerLastError}
                </div>
              )}

              {/* ── Actions ── */}
              <div className="flex flex-wrap gap-2 pt-4 border-t border-gray-200 dark:border-white/10">
                {['submitted', 'processing', 'unavailable', 'retry_wait', 'unknown'].includes(selected.providerState) && (
                  <button onClick={() => handleCheck(selected)} disabled={actionLoading}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 bg-cyan-100 text-cyan-700 rounded-lg hover:bg-cyan-200 transition text-sm font-medium disabled:opacity-50">
                    <Search className="w-4 h-4" /> Vérifier
                  </button>
                )}
                {selected.providerState === 'unknown' && (
                  <button onClick={() => handleReconcile(selected)} disabled={actionLoading}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 bg-orange-100 text-orange-700 rounded-lg hover:bg-orange-200 transition text-sm font-medium disabled:opacity-50">
                    <AlertTriangle className="w-4 h-4" /> Réconcilier
                  </button>
                )}
                {['unknown', 'manual', 'not_placed'].includes(selected.providerState) && (
                  <button onClick={() => { setSelected(null); setResolveModal({ orderId: selected._id, label: `#${selected._id.slice(-8)}`, decision: 'confirm_not_placed', note: '', providerUuid: '', loading: false }); }}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 bg-amber-100 text-amber-700 rounded-lg hover:bg-amber-200 transition text-sm font-medium">
                    <Wrench className="w-4 h-4" /> Résoudre
                  </button>
                )}
                {['not_placed', 'rejected', 'manual'].includes(selected.providerState) && (
                  <button onClick={() => handleRetry(selected)} disabled={actionLoading}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 bg-amber-100 text-amber-700 rounded-lg hover:bg-amber-200 transition text-sm font-medium disabled:opacity-50">
                    <RotateCcw className="w-4 h-4" /> Renvoyer
                  </button>
                )}
                {(['Échoué', 'Rejeté'].includes(selected.status) || ['rejected', 'not_placed'].includes(selected.providerState)) && (
                  <button onClick={() => handleRefund(selected)} disabled={actionLoading}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 bg-purple-100 text-purple-700 rounded-lg hover:bg-purple-200 transition text-sm font-medium disabled:opacity-50">
                    <Wallet2 className="w-4 h-4" /> Rembourser
                  </button>
                )}
              </div>

            </div>
          </div>
        </div>
      )}

      {/* ── Modal résolution manuelle ── */}
      {resolveModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={() => setResolveModal(null)}>
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-md" onClick={e => e.stopPropagation()}>
            <div className="px-6 py-4 border-b border-gray-200 dark:border-white/10 flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-800 dark:text-white">Résoudre {resolveModal.label}</h2>
              <button onClick={() => setResolveModal(null)} className="p-2 hover:bg-gray-100 dark:hover:bg-white/10 rounded-lg">
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Décision</label>
                <select value={resolveModal.decision}
                  onChange={e => setResolveModal(m => ({ ...m, decision: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-white/20 dark:bg-slate-700 dark:text-white rounded-lg text-sm">
                  {RESOLVE_DECISIONS.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
                </select>
              </div>
              {resolveModal.decision === 'attach_uuid' && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">UUID fournisseur</label>
                  <input value={resolveModal.providerUuid}
                    onChange={e => setResolveModal(m => ({ ...m, providerUuid: e.target.value }))}
                    placeholder="ord-uuid-…"
                    className="w-full px-3 py-2 border border-gray-300 dark:border-white/20 dark:bg-slate-700 dark:text-white rounded-lg text-sm font-mono" />
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Note (min 5 caractères)</label>
                <textarea value={resolveModal.note}
                  onChange={e => setResolveModal(m => ({ ...m, note: e.target.value }))}
                  rows={3} placeholder="Raison de la résolution manuelle…"
                  className="w-full px-3 py-2 border border-gray-300 dark:border-white/20 dark:bg-slate-700 dark:text-white rounded-lg text-sm resize-none" />
              </div>
              <div className="flex gap-3 pt-2">
                <button onClick={() => setResolveModal(null)}
                  className="flex-1 px-4 py-2 border border-gray-300 dark:border-white/20 text-gray-600 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-white/10 text-sm transition">
                  Annuler
                </button>
                <button onClick={handleResolveSubmit} disabled={resolveModal.loading}
                  className="flex-1 px-4 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700 text-sm font-medium transition disabled:opacity-50">
                  {resolveModal.loading ? 'Résolution…' : 'Confirmer'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const StatCard = ({ icon: Icon, label, value, color }) => (
  <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-100 dark:border-white/10 p-4 shadow-sm">
    <div className={`w-9 h-9 rounded-lg bg-gradient-to-br ${color} flex items-center justify-center mb-2`}>
      <Icon className="w-5 h-5 text-white" />
    </div>
    <p className="text-2xl font-bold text-gray-800 dark:text-white">{value}</p>
    <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
  </div>
);

const DetailRow = ({ label, value, mono = false }) => (
  <div className="flex justify-between gap-4">
    <span className="text-gray-500 dark:text-gray-400 shrink-0">{label}</span>
    <span className={`text-right text-gray-800 dark:text-gray-100 break-all ${mono ? 'font-mono text-xs' : ''}`}>{value}</span>
  </div>
);

export default ProviderDashboard;
