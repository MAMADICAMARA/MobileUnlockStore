// src/pages/client/OrderHistoryPage.jsx
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Search, Filter, Calendar, Package, Clock, CheckCircle,
  AlertCircle, Eye, ChevronDown, ChevronUp, ArrowUpDown,
  ShoppingBag, Banknote, X, Loader, FileText, Info,
  Layers, Hash, Terminal, MessageSquare, RefreshCw, CalendarClock
} from 'lucide-react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCurrency } from '../../hooks/useCurrency';
import orderService from '../../services/orderService';
import { useAuth } from '../../hooks/useAuth';
import PCBProgressBar from '../../components/PCBProgressBar';

const OrderHistoryPage = () => {
  const { user }  = useAuth();
  const navigate  = useNavigate();
  const location  = useLocation();
  const { t } = useTranslation();
  const { formatPrice } = useCurrency();

  const [orders, setOrders]                     = useState([]);
  const [loading, setLoading]                   = useState(true);
  const [error, setError]                       = useState('');
  const [searchTerm, setSearchTerm]             = useState('');
  const [filterStatus, setFilterStatus]         = useState('Tous');
  const [filterCategory, setFilterCategory]     = useState('Tous');
  const [sortConfig, setSortConfig]             = useState({ key: 'createdAt', direction: 'desc' });
  const [showFilters, setShowFilters]           = useState(false);
  const [selectedOrder, setSelectedOrder]       = useState(null);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [lastUpdated, setLastUpdated]           = useState(null);
  const [stats, setStats] = useState({ total: 0, completed: 0, pending: 0, totalSpent: 0 });

  const selectedOrderRef = useRef(null);
  useEffect(() => { selectedOrderRef.current = selectedOrder; }, [selectedOrder]);

  const categoryTabs = [
    { key: 'Tous',    label: 'Toutes' },
    { key: 'imei',    label: 'IMEI' },
    { key: 'serveur', label: 'Serveur' },
    { key: 'remote',  label: 'Remote' },
    { key: 'credit',  label: 'Crédits' },
  ];

  const normalizeStatus = (status) => {
    if (!status) return 'En cours';
    const s = status.toLowerCase().trim();
    if (s === 'terminé'  || s === 'completed')  return 'Terminé';
    if (s === 'annulé'   || s === 'cancelled' || s === 'remboursé') return 'Annulé';
    return 'En cours';
  };

  const statusConfig = {
    'En cours': { icon: Clock,       labelFr: 'En cours', badgeColor: 'bg-amber-500/10 text-amber-400',   borderColor: 'border-amber-500/20'  },
    'Terminé':  { icon: CheckCircle, labelFr: 'Terminé',  badgeColor: 'bg-emerald-500/10 text-emerald-400', borderColor: 'border-emerald-500/20' },
    'Annulé':   { icon: X,           labelFr: 'Annulé',   badgeColor: 'bg-red-500/10 text-red-400',       borderColor: 'border-red-500/20'    },
  };

  const fetchOrders = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const response   = await orderService.getHistory();
      const ordersData = response.data?.data || response.data || [];
      const arr        = Array.isArray(ordersData) ? ordersData : [];
      const normalized = arr.map(o => ({ ...o, status: normalizeStatus(o.status) }));
      setOrders(normalized);
      setLastUpdated(new Date());

      const total      = normalized.length;
      const completed  = normalized.filter(o => o.status === 'Terminé').length;
      const pending    = normalized.filter(o => o.status === 'En cours').length;
      const totalSpent = normalized.filter(o => o.status === 'Terminé').reduce((s, o) => s + (o.amount || 0), 0);
      setStats({ total, completed, pending, totalSpent });

      if (!silent) {
        const params = new URLSearchParams(location.search);
        setFilterCategory(params.get('category') || 'Tous');
      }

      const current = selectedOrderRef.current;
      if (silent && current) {
        const updated = normalized.find(o => o._id === current._id);
        if (updated) setSelectedOrder(updated);
      }
    } catch (err) {
      console.error('❌ Erreur commandes:', err);
      if (!silent) setError("Impossible de charger l'historique des commandes.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [location.search]);

  useEffect(() => { fetchOrders(); }, [fetchOrders]);

  useEffect(() => {
    const interval = setInterval(() => fetchOrders(true), 15000);
    return () => clearInterval(interval);
  }, [fetchOrders]);

  const formatDate   = (d) => { if (!d) return '—'; return new Intl.DateTimeFormat('fr-FR', { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit' }).format(new Date(d)); };
  const formatExpiry = (d) => { if (!d) return null; return new Intl.DateTimeFormat('fr-FR', { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit', second:'2-digit' }).format(new Date(d)); };
  // formatPrice fourni par useCurrency — FG si Guinée, $ sinon
  const handleSort  = (key) => setSortConfig(prev => ({ key, direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc' }));

  const handleCategoryChange = (catKey) => {
    setFilterCategory(catKey);
    const params = new URLSearchParams(location.search);
    if (catKey === 'Tous') params.delete('category'); else params.set('category', catKey);
    navigate(`?${params.toString()}`, { replace: true });
  };

  const filteredOrders = useMemo(() => {
    let list = [...orders];
    if (filterStatus !== 'Tous') list = list.filter(o => o.status === filterStatus);
    if (filterCategory !== 'Tous') {
      list = list.filter(o => {
        const cat = (o?.serviceDetails?.category || o?.service?.category || '').toString().toLowerCase().trim();
        return cat === filterCategory.toLowerCase().trim();
      });
    }
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      list = list.filter(o =>
        (o?.serviceDetails?.name || o?.service?.name || '').toLowerCase().includes(q) ||
        (o?._id || '').toLowerCase().includes(q) ||
        (o?.imei || '').toLowerCase().includes(q) ||
        (o?.transactionId || '').toLowerCase().includes(q)
      );
    }
    list.sort((a, b) => {
      let av, bv;
      if (sortConfig.key === 'serviceName')      { av = a?.serviceDetails?.name || ''; bv = b?.serviceDetails?.name || ''; }
      else if (sortConfig.key === 'createdAt')   { av = new Date(a?.createdAt || 0);   bv = new Date(b?.createdAt || 0); }
      else if (sortConfig.key === 'amount')      { av = a?.amount || 0;                bv = b?.amount || 0; }
      else return 0;
      if (av < bv) return sortConfig.direction === 'asc' ? -1 : 1;
      if (av > bv) return sortConfig.direction === 'asc' ? 1  : -1;
      return 0;
    });
    return list;
  }, [orders, filterStatus, filterCategory, searchTerm, sortConfig]);

  const openOrderDetails  = (order) => { setSelectedOrder(order); setShowDetailsModal(true); };
  const closeOrderDetails = () => { setShowDetailsModal(false); setSelectedOrder(null); };

  const SortIcon = ({ column }) => {
    if (sortConfig.key !== column) return <ArrowUpDown className="w-3.5 h-3.5 ml-1 opacity-0 group-hover:opacity-40" />;
    return sortConfig.direction === 'asc' ? <ChevronUp className="w-3.5 h-3.5 ml-1 text-cyan-400" /> : <ChevronDown className="w-3.5 h-3.5 ml-1 text-cyan-400" />;
  };

  const StatCard = ({ title, value, icon: Icon, gradient }) => (
    <div className="bg-white/5 backdrop-blur-xl border border-white/10 rounded-2xl p-5 hover:border-white/20 transition-all">
      <div className={`w-9 h-9 bg-gradient-to-br ${gradient} rounded-xl flex items-center justify-center mb-3`}>
        <Icon className="w-4 h-4 text-white" />
      </div>
      <p className="text-xs text-slate-400 mb-1">{title}</p>
      <p className="text-xl font-black text-white">{value}</p>
    </div>
  );

  return (
    <div className="space-y-5 p-4 sm:p-6">

      {/* En-tête */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black bg-gradient-to-r from-cyan-400 to-violet-400 text-transparent bg-clip-text">
            Historique des commandes
          </h1>
          <p className="text-slate-400 mt-1 text-sm flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1 text-emerald-400 text-xs font-medium">
              <span className="w-1.5 h-1.5 bg-emerald-400 rounded-full animate-pulse" />
              Mise à jour automatique (15s)
            </span>
            {lastUpdated && (
              <span className="text-xs text-slate-500">
                · Sync : {lastUpdated.toLocaleTimeString('fr-FR', { hour:'2-digit', minute:'2-digit', second:'2-digit' })}
              </span>
            )}
          </p>
        </div>
        <button onClick={() => fetchOrders()}
          className="self-start sm:self-auto flex items-center gap-2 px-4 py-2 bg-white/5 border border-white/10 rounded-xl text-sm text-slate-300 hover:bg-white/10 hover:text-white transition-all">
          <RefreshCw className="w-4 h-4" /> Actualiser
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard title="Total commandes" value={stats.total}               icon={ShoppingBag}  gradient="from-cyan-500 to-blue-500"     />
        <StatCard title="Terminées"       value={stats.completed}           icon={CheckCircle}  gradient="from-emerald-500 to-teal-500"  />
        <StatCard title="En cours"        value={stats.pending}             icon={Clock}        gradient="from-amber-500 to-orange-500"  />
        <StatCard title="Total dépensé"   value={formatPrice(stats.totalSpent)} icon={Banknote} gradient="from-violet-500 to-purple-500" />
      </div>

      {/* Onglets catégorie */}
      <div className="bg-white/5 backdrop-blur-xl rounded-2xl border border-white/10 p-3">
        <div className="flex flex-wrap gap-2">
          {categoryTabs.map(({ key, label }) => (
            <button key={key} onClick={() => handleCategoryChange(key)}
              className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all duration-200 ${
                filterCategory === key
                  ? 'bg-gradient-to-r from-cyan-500 to-violet-600 text-white shadow-md'
                  : 'bg-white/5 text-slate-400 hover:bg-white/10 hover:text-white border border-white/5'
              }`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Filtres */}
      <div className="bg-white/5 backdrop-blur-xl rounded-2xl border border-white/10 p-4">
        <div className="flex flex-col gap-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 w-4 h-4" />
            <input type="text" placeholder="Rechercher par service, IMEI, numéro de commande..."
              value={searchTerm} onChange={e => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-10 py-2.5 bg-white/5 border border-white/10 rounded-xl focus:outline-none focus:ring-2 focus:ring-cyan-500/40 focus:border-cyan-500/40 text-white placeholder-slate-500 text-sm transition-all" />
            <button onClick={() => setShowFilters(!showFilters)}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-300 transition-colors">
              <Filter className={`w-4 h-4 transition-transform duration-200 ${showFilters ? 'rotate-180 text-cyan-400' : ''}`} />
            </button>
          </div>

          {showFilters && (
            <div className="pt-3 border-t border-white/10">
              <label className="block text-xs font-medium text-slate-400 mb-2 uppercase tracking-wider">Filtrer par statut</label>
              <div className="flex flex-wrap gap-2">
                {['Tous', 'En cours', 'Terminé', 'Annulé'].map(status => (
                  <button key={status} onClick={() => setFilterStatus(status)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all duration-200 ${
                      filterStatus === status
                        ? 'bg-gradient-to-r from-cyan-500 to-violet-600 text-white shadow-md'
                        : 'bg-white/5 text-slate-400 hover:bg-white/10 hover:text-white border border-white/5'
                    }`}>
                    {status === 'Tous' ? 'Tous les statuts' : status}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 px-3 py-1.5 bg-cyan-500/10 border border-cyan-500/20 rounded-lg">
              <Package className="w-3.5 h-3.5 text-cyan-400" />
              <span className="text-xs text-cyan-400 font-medium">{filteredOrders.length} commande(s)</span>
            </div>
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="text-xs text-slate-500 hover:text-slate-300 transition-colors">
                Effacer la recherche
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Liste */}
      <div className="bg-white/5 backdrop-blur-xl rounded-2xl border border-white/10 overflow-hidden">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20">
            <Loader className="w-10 h-10 text-cyan-400 animate-spin mb-4" />
            <p className="text-slate-400">Chargement de vos commandes...</p>
          </div>
        ) : error ? (
          <div className="text-center py-16 px-4">
            <AlertCircle className="w-10 h-10 text-red-400 mx-auto mb-4" />
            <p className="text-red-400 mb-4">{error}</p>
            <button onClick={() => fetchOrders()}
              className="px-6 py-2 bg-gradient-to-r from-cyan-500 to-violet-600 text-white rounded-xl text-sm font-medium hover:opacity-90 transition-opacity">
              Réessayer
            </button>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="text-center py-16 px-4">
            <div className="w-14 h-14 bg-white/5 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <Package className="w-7 h-7 text-slate-500" />
            </div>
            <p className="text-slate-300 font-medium">Aucune commande trouvée</p>
            <p className="text-sm text-slate-500 mt-1">{searchTerm ? 'Modifiez vos critères' : 'Vos commandes apparaîtront ici'}</p>
          </div>
        ) : (
          <>
            {/* Tableau desktop */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="min-w-full">
                <thead>
                  <tr className="border-b border-white/10">
                    {[['Service / Réf','serviceName'],['Date d\'achat','createdAt'],['Expiration',null],['Statut',null],['Prix total','amount'],['Détails',null]].map(([label, key]) => (
                      <th key={label} className={`px-6 py-4 text-xs font-semibold text-slate-400 uppercase tracking-wider ${label==='Prix total'?'text-right':label==='Détails'?'text-center':'text-left'}`}>
                        {key
                          ? <button onClick={() => handleSort(key)} className="group flex items-center gap-0.5 hover:text-slate-200 transition-colors">{label}<SortIcon column={key} /></button>
                          : label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredOrders.map((order) => {
                    const sName = order?.serviceDetails?.name || order?.service?.name || 'Service générique';
                    const conf  = statusConfig[order.status] || statusConfig['En cours'];
                    const SIcon = conf.icon;
                    return (
                      <tr key={order._id}
                        className="hover:bg-white/5 transition-colors cursor-pointer"
                        onClick={() => openOrderDetails(order)}>
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-cyan-500 to-violet-600 flex items-center justify-center flex-shrink-0">
                              <Package className="h-4 w-4 text-white" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-white truncate">{sName}</p>
                              <p className="text-xs text-slate-500 font-mono">#{order._id?.slice(-10)}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex items-center text-xs text-slate-400 gap-1.5">
                            <Calendar className="w-3.5 h-3.5 flex-shrink-0" />{formatDate(order?.createdAt)}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          {order.expiresAt ? (
                            <div className="flex items-start gap-1.5">
                              <CalendarClock className="w-3.5 h-3.5 flex-shrink-0 text-violet-400 mt-0.5" />
                              <span className="text-xs text-violet-300 font-mono leading-tight">{formatExpiry(order.expiresAt)}</span>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-600">—</span>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${conf.badgeColor} ${conf.borderColor}`}>
                            <SIcon className="w-3 h-3" />{conf.labelFr}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <span className="font-bold text-white text-sm whitespace-nowrap">{formatPrice(order?.amount)}</span>
                        </td>
                        <td className="px-6 py-4 text-center">
                          <button onClick={(e) => { e.stopPropagation(); openOrderDetails(order); }}
                            className="p-2 text-slate-500 hover:text-cyan-400 hover:bg-cyan-500/10 rounded-lg transition-all">
                            <Eye className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Cartes mobile */}
            <div className="sm:hidden divide-y divide-white/5">
              {filteredOrders.map((order) => {
                const sName = order?.serviceDetails?.name || order?.service?.name || 'Service générique';
                const conf  = statusConfig[order.status] || statusConfig['En cours'];
                const SIcon = conf.icon;
                return (
                  <div key={order._id} className="p-4 hover:bg-white/5 transition-colors cursor-pointer" onClick={() => openOrderDetails(order)}>
                    <div className="flex justify-between items-start mb-2 gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-white text-sm truncate">{sName}</p>
                        <p className="text-xs text-slate-500 font-mono">#{order._id?.slice(-8)}</p>
                      </div>
                      <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold flex-shrink-0 border ${conf.badgeColor} ${conf.borderColor}`}>
                        <SIcon className="w-3 h-3" />{conf.labelFr}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <div className="flex items-center gap-1"><Calendar className="w-3 h-3" />{formatDate(order?.createdAt)}</div>
                      <span className="font-bold text-white text-sm">{formatPrice(order?.amount)}</span>
                    </div>
                    {order.expiresAt && (
                      <div className="flex items-center gap-1.5 mt-1.5 text-xs text-violet-400 font-mono">
                        <CalendarClock className="w-3 h-3 flex-shrink-0" />
                        <span>Expire&nbsp;: {formatExpiry(order.expiresAt)}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Modal détails */}
      {showDetailsModal && selectedOrder && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-sm">
          <div className="flex min-h-full items-center justify-center p-4">
            <div className="bg-slate-900 border border-white/10 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto">

              {/* Header modal */}
              <div className="sticky top-0 bg-slate-900/95 backdrop-blur-xl p-5 border-b border-white/10 flex justify-between items-center z-10">
                <div>
                  <h2 className="text-lg font-bold text-white">Détails de la commande</h2>
                  <p className="text-xs text-slate-500 font-mono mt-0.5">
                    ID : <span className="bg-white/5 px-1.5 py-0.5 rounded text-slate-300">{selectedOrder._id}</span>
                  </p>
                </div>
                <button onClick={closeOrderDetails}
                  className="p-2 hover:bg-white/10 text-slate-400 hover:text-white rounded-xl transition-all">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4">

                {/* Statut + facturation */}
                <div className="bg-gradient-to-r from-cyan-500/5 to-violet-600/5 rounded-xl p-4 border border-cyan-500/10">
                  <h3 className="font-bold text-white mb-4 flex items-center gap-2 text-sm">
                    <Info className="w-4 h-4 text-cyan-400" /> Statut général & Facturation
                  </h3>
                  <div className={`grid grid-cols-1 gap-4 text-sm ${selectedOrder.expiresAt ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'}`}>
                    <div>
                      <p className="text-xs text-slate-500 uppercase font-semibold mb-2 tracking-wider">Statut actuel</p>
                      {(() => {
                        const conf  = statusConfig[selectedOrder.status] || statusConfig['En cours'];
                        const SIcon = conf.icon;
                        return (
                          <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${conf.badgeColor} ${conf.borderColor}`}>
                            <SIcon className="w-3.5 h-3.5" />{conf.labelFr}
                          </span>
                        );
                      })()}
                    </div>
                    <div>
                      <p className="text-xs text-slate-500 uppercase font-semibold mb-2 tracking-wider">Montant prélevé</p>
                      <p className="text-lg font-black text-emerald-400">{formatPrice(selectedOrder.amount)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500 uppercase font-semibold mb-2 tracking-wider">Date de soumission</p>
                      <p className="text-slate-200 font-medium text-sm">{formatDate(selectedOrder.createdAt)}</p>
                    </div>
                    {selectedOrder.expiresAt && (
                      <div className="bg-violet-500/10 border border-violet-500/20 rounded-xl p-3">
                        <p className="text-xs text-violet-400 uppercase font-semibold mb-2 tracking-wider flex items-center gap-1">
                          <CalendarClock className="w-3.5 h-3.5" /> Date d'expiration
                        </p>
                        <p className="text-violet-200 font-mono font-bold text-sm">{formatExpiry(selectedOrder.expiresAt)}</p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Progression PCB */}
                <PCBProgressBar
                  providerState={selectedOrder.providerState}
                  status={selectedOrder.status}
                />

                {/* Propriétés du service */}
                <div className="bg-white/5 rounded-xl p-4 border border-white/10 space-y-4">
                  <h3 className="font-bold text-white flex items-center gap-2 text-sm">
                    <Layers className="w-4 h-4 text-violet-400" /> Propriétés du Service
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm border-b border-white/10 pb-4">
                    <div>
                      <p className="text-xs text-slate-500 mb-1">Nom du produit / service</p>
                      <p className="font-semibold text-white mt-0.5">{selectedOrder?.serviceDetails?.name || selectedOrder?.service?.name || 'Non spécifié'}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500 mb-1">Catégorie technique</p>
                      <span className="inline-block mt-1 uppercase text-xs font-mono bg-white/5 text-slate-300 px-2 py-0.5 rounded border border-white/10">
                        {selectedOrder?.serviceDetails?.category || selectedOrder?.service?.category || 'Générique'}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-3 pt-1">
                    {selectedOrder?.imei && (
                      <div className="bg-white/5 p-3 rounded-xl flex items-start gap-2.5 border border-white/5">
                        <Hash className="w-4 h-4 mt-0.5 text-slate-500 flex-shrink-0" />
                        <div>
                          <p className="text-xs text-slate-500 font-medium">Code IMEI renseigné</p>
                          <p className="font-mono text-sm font-bold text-white tracking-wider">{selectedOrder.imei}</p>
                        </div>
                      </div>
                    )}
                    {selectedOrder?.serialNumber && (
                      <div className="bg-white/5 p-3 rounded-xl flex items-start gap-2.5 border border-white/5">
                        <Hash className="w-4 h-4 mt-0.5 text-slate-500 flex-shrink-0" />
                        <div>
                          <p className="text-xs text-slate-500 font-medium">Numéro de Série (SN)</p>
                          <p className="font-mono text-sm font-bold text-white">{selectedOrder.serialNumber}</p>
                        </div>
                      </div>
                    )}
                    {selectedOrder?.userSubmittedData && Object.keys(selectedOrder.userSubmittedData).length > 0 && (
                      <div className="space-y-2">
                        {Object.entries(selectedOrder.userSubmittedData).map(([key, value]) => (
                          <div key={key} className="bg-white/5 p-3 rounded-xl flex items-start gap-2.5 border border-white/5">
                            <FileText className="w-4 h-4 mt-0.5 text-slate-500 flex-shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs text-slate-500 capitalize">{key.replace(/([A-Z])/g, ' $1').trim()}</p>
                              <p className="font-mono text-sm text-white break-all">{value || '—'}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {selectedOrder?.additionalInfo && (
                      <div className="bg-white/5 p-3 rounded-xl flex items-start gap-2.5 border border-white/5">
                        <FileText className="w-4 h-4 mt-0.5 text-slate-500 flex-shrink-0" />
                        <div>
                          <p className="text-xs text-slate-500 font-medium">Notes / Instructions</p>
                          <p className="text-sm text-slate-200">{selectedOrder.additionalInfo}</p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Livraison / réponse admin */}
                {(selectedOrder?.adminNotes || selectedOrder?.unlockCode || selectedOrder?.providerReplay || (selectedOrder?.deliveryData && Object.keys(selectedOrder.deliveryData).length > 0)) && (
                  <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-4 space-y-3">
                    <h3 className="font-bold text-amber-400 flex items-center gap-2 text-sm">
                      <Terminal className="w-4 h-4" /> Retour et données de livraison
                    </h3>

                    {(selectedOrder?.unlockCode || selectedOrder?.providerReplay) && (
                      <div className="bg-slate-900/80 p-4 rounded-xl border border-amber-500/20 text-center space-y-1">
                        <p className="text-xs text-amber-400/80 font-semibold uppercase tracking-wider">Code ou lien de déblocage</p>
                        <p className="text-xl font-mono font-black text-white select-all bg-white/5 p-2 rounded-lg border border-dashed border-white/10">
                          {selectedOrder.unlockCode || selectedOrder.providerReplay}
                        </p>
                      </div>
                    )}

                    {selectedOrder?.deliveryData && Object.keys(selectedOrder.deliveryData).length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {Object.entries(selectedOrder.deliveryData).map(([key, value]) => (
                          <div key={key} className="bg-white/5 p-3 rounded-xl border border-white/5">
                            <p className="text-xs text-slate-500 capitalize mb-1">{key.replace(/([A-Z])/g, ' $1').trim()}</p>
                            <p className="font-mono text-sm font-bold text-white break-all">
                              {typeof value === 'object' ? JSON.stringify(value) : value}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    {selectedOrder?.adminNotes && (
                      <div className="text-sm">
                        <p className="text-xs text-slate-500 font-medium flex items-center gap-1">
                          <MessageSquare className="w-3.5 h-3.5" /> Note de l'administrateur :
                        </p>
                        <p className="mt-1 text-slate-200 italic bg-white/5 p-3 rounded-xl border border-white/5">
                          {selectedOrder.adminNotes}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Footer modal */}
              <div className="p-4 bg-white/5 border-t border-white/10 flex justify-end">
                <button onClick={closeOrderDetails}
                  className="px-6 py-2.5 bg-white/10 hover:bg-white/20 text-white text-sm font-semibold rounded-xl transition-all border border-white/10">
                  Fermer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default OrderHistoryPage;
