// src/pages/client/DashboardPage.jsx
import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCurrency } from '../../hooks/useCurrency';
import useAuth from '../../hooks/useAuth';
import orderService from '../../services/orderService';
import licenseService from '../../services/licenseService';
import supportService from '../../services/supportService';
import {
  UserCircleIcon,
  ShoppingBagIcon,
  KeyIcon,
  LifebuoyIcon,
  ArrowPathIcon,
  CheckCircleIcon,
  ClockIcon,
  XCircleIcon,
  BellAlertIcon,
  ChartBarIcon,
  SparklesIcon,
  ArrowTrendingUpIcon,
  WalletIcon,
  ShieldCheckIcon
} from '@heroicons/react/24/outline';

const DashboardPage = () => {
  const { user, refreshBalance } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { formatPrice, formatBalance } = useCurrency();
  const [orders, setOrders]                 = useState([]);
  const [licenses, setLicenses]             = useState([]);
  const [tickets, setTickets]               = useState([]);
  const [loading, setLoading]               = useState(true);
  const [error, setError]                   = useState('');
  const [selectedPeriod, setSelectedPeriod] = useState('month');

  const parseDate = (value) => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  };

  const addDays = (date, days) => {
    const d = new Date(date);
    d.setDate(d.getDate() + days);
    return d;
  };

  const isWithinNextDays = (value, days) => {
    const date = parseDate(value);
    if (!date) return false;
    const now = new Date();
    const limit = addDays(now, days);
    return date >= now && date <= limit;
  };

  const getLatestActivityDate = () => {
    const candidates = [
      ...orders.map((order) => parseDate(order.createdAt)),
      ...tickets.map((ticket) => parseDate(ticket.lastUpdate || ticket.updatedAt || ticket.createdAt)),
    ].filter(Boolean);
    if (candidates.length === 0) return null;
    return candidates.reduce((latest, current) => (current > latest ? current : latest), candidates[0]);
  };

  const formatRelativeDate = (value) => {
    const date = parseDate(value);
    if (!date) return 'Aucune activité';
    const now = new Date();
    const diffMs = now - date;
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    if (diffDays === 0) return 'Aujourd\'hui';
    if (diffDays === 1) return 'Hier';
    if (diffDays <= 7) return `Il y a ${diffDays} jour${diffDays > 1 ? 's' : ''}`;
    return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  };

  const getOrdersForPeriod = () => {
    const now = new Date();
    const cutoff = addDays(now, selectedPeriod === 'week' ? -7 : selectedPeriod === 'year' ? -365 : -30);
    return orders.filter((order) => {
      const createdAt = parseDate(order.createdAt);
      return createdAt && createdAt >= cutoff;
    });
  };

  const periodOrderCount    = getOrdersForPeriod().length;
  const activeLicenses      = licenses.length;
  const expiringSoonCount   = licenses.filter((l) => isWithinNextDays(l.expiryDate, 30)).length;
  const openTicketsCount    = tickets.filter((t) => t.status !== 'Fermé').length;
  const resolvedThisMonthCount = tickets.filter((t) => {
    const d = parseDate(t.lastUpdate || t.updatedAt || t.createdAt);
    const now = new Date();
    return t.status === 'Fermé' && d && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  }).length;
  const recentOrders       = orders.slice(0, 5);
  const latestActivityDate = getLatestActivityDate();
  const lastOrderDate      = recentOrders[0]?.createdAt || null;

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError('');
    const normalizeData = (response) => {
      if (!response) return [];
      if (Array.isArray(response)) return response;
      if (response?.data && Array.isArray(response.data)) return response.data;
      if (Array.isArray(response.data?.data)) return response.data.data;
      return [];
    };
    try {
      const [ordersRes, licensesRes, ticketsRes] = await Promise.all([
        orderService.getOrders(),
        licenseService.getLicenses(),
        supportService.getTickets(),
      ]);
      setOrders(normalizeData(ordersRes));
      setLicenses(normalizeData(licensesRes));
      setTickets(normalizeData(ticketsRes));
    } catch (err) {
      console.error('Erreur Dashboard:', err);
      setError('Impossible de charger le résumé du tableau de bord.');
    } finally {
      setLoading(false);
    }
  }, []);

  // F6 — chargement initial + polling 30s
  useEffect(() => {
    if (!user) return;
    fetchData();
    const id = setInterval(fetchData, 30_000);
    return () => clearInterval(id);
  }, [user, fetchData]);

  useEffect(() => { refreshBalance(); }, [refreshBalance]);

  const getStatusIcon = (status) => {
    switch (status) {
      case 'Terminé':   case 'completed':  return <CheckCircleIcon className="h-4 w-4 text-emerald-400" />;
      case 'En cours':  case 'processing': return <ArrowPathIcon   className="h-4 w-4 text-amber-400"   />;
      case 'en cours':  case 'pending':    return <ClockIcon        className="h-4 w-4 text-cyan-400"    />;
      case 'Annulé':    case 'cancelled':  return <XCircleIcon      className="h-4 w-4 text-red-400"     />;
      default:                             return <BellAlertIcon    className="h-4 w-4 text-slate-400"   />;
    }
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'Terminé':   case 'completed':  return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
      case 'En cours':  case 'processing': return 'bg-amber-500/10  text-amber-400  border-amber-500/20';
      case 'en cours':  case 'pending':    return 'bg-cyan-500/10   text-cyan-400   border-cyan-500/20';
      case 'Annulé':    case 'cancelled':  return 'bg-red-500/10    text-red-400    border-red-500/20';
      default:                             return 'bg-slate-500/10  text-slate-400  border-slate-500/20';
    }
  };

  // formatPrice + formatBalance fournis par useCurrency (FG si Guinée, USD sinon)

  const handleNavigate = (path) => navigate(path);

  // ── États ────────────────────────────────────────────────────────────────

  if (!user) return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center">
      <div className="text-center">
        <div className="w-20 h-20 bg-white/5 border border-white/10 rounded-2xl flex items-center justify-center mx-auto mb-4">
          <UserCircleIcon className="h-12 w-12 text-slate-400" />
        </div>
        <p className="text-slate-400">Veuillez vous connecter pour accéder à votre tableau de bord.</p>
      </div>
    </div>
  );

  if (loading) return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center">
      <div className="text-center">
        <div className="relative mx-auto mb-6 w-16 h-16">
          <div className="absolute inset-0 rounded-full bg-cyan-500/20 blur-xl animate-pulse" />
          <div className="relative h-16 w-16 border-4 border-slate-700 border-t-cyan-500 rounded-full animate-spin" />
        </div>
        <p className="text-white font-semibold text-lg mb-1">Chargement de votre espace</p>
        <p className="text-slate-400 text-sm">Préparation de vos données...</p>
        <div className="mt-6 flex justify-center gap-2">
          {[0, 0.2, 0.4].map((delay, i) => (
            <div key={i} className="h-2 w-2 bg-cyan-500 rounded-full animate-bounce" style={{ animationDelay: `${delay}s` }} />
          ))}
        </div>
      </div>
    </div>
  );

  if (error) return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="bg-white/5 backdrop-blur-xl rounded-3xl max-w-lg w-full p-8 border border-red-500/20">
        <div className="flex items-center gap-4 mb-6">
          <div className="bg-red-500/10 rounded-2xl p-4">
            <XCircleIcon className="h-8 w-8 text-red-400" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white">Erreur de chargement</h2>
            <p className="text-slate-400 text-sm">Impossible de récupérer vos données</p>
          </div>
        </div>
        <p className="text-slate-300 mb-6 bg-red-500/10 p-4 rounded-xl border border-red-500/20">{error}</p>
        <button onClick={() => window.location.reload()}
          className="w-full bg-gradient-to-r from-cyan-500 to-violet-600 text-white py-3 px-4 rounded-xl font-semibold hover:opacity-90 transition-opacity flex items-center justify-center gap-2">
          <ArrowPathIcon className="h-5 w-5" /> Réessayer
        </button>
      </div>
    </div>
  );

  // ── Render principal ─────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-slate-950 p-4 sm:p-6 lg:p-8">

      {/* Header bienvenue */}
      <div className="mb-8">
        <div className="bg-white/5 backdrop-blur-xl rounded-2xl p-6 border border-white/10">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6">
            <div className="flex items-center gap-4">
              <div className="h-14 w-14 bg-gradient-to-br from-cyan-500 to-violet-600 rounded-xl flex items-center justify-center shadow-lg">
                <UserCircleIcon className="h-8 w-8 text-white" />
              </div>
              <div>
                <h1 className="text-2xl sm:text-3xl font-black text-white">
                  Bonjour,{' '}
                  <span className="bg-gradient-to-r from-cyan-400 to-violet-400 bg-clip-text text-transparent">
                    {user?.name || 'Client'}
                  </span>
                </h1>
                <p className="text-slate-400 flex items-center gap-2 mt-0.5 text-sm">
                  <SparklesIcon className="h-4 w-4 text-cyan-400" />
                  Bienvenue dans votre espace personnel
                </p>
              </div>
            </div>

            {/* Sélecteur de période */}
            <div className="bg-white/5 border border-white/10 rounded-xl p-1 inline-flex">
              {['week', 'month', 'year'].map((period) => (
                <button key={period} onClick={() => setSelectedPeriod(period)}
                  className={`px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200 ${
                    selectedPeriod === period
                      ? 'bg-gradient-to-r from-cyan-500 to-violet-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-white'
                  }`}>
                  {period === 'week' ? 'Semaine' : period === 'month' ? 'Mois' : 'Année'}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Carte solde */}
      <div className="mb-8">
        <div className="relative bg-gradient-to-br from-cyan-500/20 via-violet-600/10 to-violet-600/20 backdrop-blur-xl rounded-2xl p-6 border border-cyan-500/20 overflow-hidden">
          <div className="absolute top-0 right-0 w-64 h-64 bg-cyan-500/5 rounded-full -mr-20 -mt-20 pointer-events-none" />
          <div className="absolute bottom-0 left-0 w-48 h-48 bg-violet-500/5 rounded-full -ml-20 -mb-20 pointer-events-none" />

          <div className="relative flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6">
            <div className="flex items-center gap-4">
              <div className="h-14 w-14 bg-cyan-500/20 backdrop-blur-sm rounded-xl flex items-center justify-center border border-cyan-500/20">
                <WalletIcon className="h-7 w-7 text-cyan-400" />
              </div>
              <div>
                <p className="text-slate-400 text-sm font-medium mb-1">{t('dashboard.balance')}</p>
                <p className="text-4xl font-black text-white tracking-tight">{formatBalance(user?.balance ?? 0)}</p>
              </div>
            </div>

            <div className="flex gap-3">
              <button onClick={() => handleNavigate('/client/add-funds')}
                className="bg-white/5 border border-white/10 backdrop-blur-sm px-5 py-2.5 rounded-xl font-semibold text-white hover:bg-white/10 transition-all flex items-center gap-2 text-sm">
                <WalletIcon className="h-4 w-4" /> {t('dashboard.recharge')}
              </button>
              <button onClick={() => handleNavigate('/client/balance-history')}
                className="bg-gradient-to-r from-cyan-500 to-violet-600 px-5 py-2.5 rounded-xl font-semibold text-white hover:opacity-90 transition-opacity flex items-center gap-2 text-sm">
                <ArrowTrendingUpIcon className="h-4 w-4" /> Historique
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Grille statistiques */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {[
          { icon: ShoppingBagIcon, value: recentOrders.length, label: 'Commandes récentes', sub: 'Dernières 5', color: 'from-cyan-500 to-blue-500' },
          { icon: KeyIcon,         value: activeLicenses,       label: 'Licences actives',   sub: 'Logiciels en cours', color: 'from-violet-500 to-purple-500' },
          { icon: LifebuoyIcon,    value: openTicketsCount,     label: 'Tickets ouverts',    sub: 'En cours de réponse', color: 'from-amber-500 to-orange-500' },
          { icon: ChartBarIcon,    value: periodOrderCount,     label: 'Services utilisés',  sub: selectedPeriod === 'week' ? '7 derniers jours' : selectedPeriod === 'year' ? '12 mois' : '30 jours', color: 'from-emerald-500 to-teal-500' },
        ].map(({ icon: Icon, value, label, sub, color }) => (
          <div key={label} className="group bg-white/5 backdrop-blur-xl border border-white/10 rounded-2xl p-5 hover:border-white/20 transition-all duration-200">
            <div className={`w-10 h-10 bg-gradient-to-br ${color} rounded-xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform duration-200`}>
              <Icon className="h-5 w-5 text-white" />
            </div>
            <p className="text-2xl font-black text-white mb-1">{value}</p>
            <p className="text-sm text-slate-300 font-medium">{label}</p>
            <p className="text-xs text-slate-500 mt-0.5">{sub}</p>
          </div>
        ))}
      </div>

      {/* Grille détaillée */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* Commandes récentes */}
        <div className="lg:col-span-2 bg-white/5 backdrop-blur-xl rounded-2xl border border-white/10 overflow-hidden">
          <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-gradient-to-br from-cyan-500 to-blue-500 rounded-lg flex items-center justify-center">
                <ShoppingBagIcon className="h-4 w-4 text-white" />
              </div>
              <h2 className="text-base font-bold text-white">Commandes récentes</h2>
            </div>
            <button onClick={() => handleNavigate('/client/orders')}
              className="text-slate-400 hover:text-cyan-400 text-sm font-medium transition-colors">
              Voir tout →
            </button>
          </div>

          <div className="p-5">
            {recentOrders.length > 0 ? (
              <div className="space-y-2">
                {recentOrders.map((order, index) => {
                  const serviceName = order.serviceName || order.service?.name || order.serviceDetails?.name || 'Service';
                  const orderId     = order._id || order.id || 'N/A';
                  const orderStatus = order.status || 'en cours';
                  const orderPrice  = order.price || order.amount || order.serviceDetails?.price || 0;

                  return (
                    <div key={orderId} onClick={() => handleNavigate(`/client/orders/${orderId}`)}
                      className="group flex items-center justify-between p-4 bg-white/5 rounded-xl hover:bg-white/10 transition-all duration-200 cursor-pointer border border-transparent hover:border-white/10">
                      <div className="flex items-center gap-3">
                        <div className="h-9 w-9 bg-gradient-to-br from-cyan-500 to-violet-600 rounded-lg flex items-center justify-center text-white text-sm font-bold flex-shrink-0">
                          {index + 1}
                        </div>
                        <div>
                          <p className="font-semibold text-white text-sm group-hover:text-cyan-400 transition-colors">
                            {serviceName}
                          </p>
                          <p className="text-xs text-slate-500 font-mono">
                            #{typeof orderId === 'string' ? orderId.slice(-8) : orderId}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className={`px-2.5 py-1 rounded-full text-xs font-semibold border flex items-center gap-1 ${getStatusColor(orderStatus)}`}>
                          {getStatusIcon(orderStatus)} {orderStatus}
                        </span>
                        <span className="font-bold text-white text-sm whitespace-nowrap">{formatPrice(orderPrice)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-center py-12">
                <div className="w-14 h-14 bg-white/5 rounded-2xl flex items-center justify-center mx-auto mb-4">
                  <ShoppingBagIcon className="h-8 w-8 text-slate-500" />
                </div>
                <p className="text-slate-400 font-medium">Aucune commande récente</p>
                <p className="text-slate-600 text-sm mt-1">Découvrez nos services</p>
              </div>
            )}
          </div>
        </div>

        {/* Colonne droite */}
        <div className="space-y-4">

          {/* Licences actives */}
          <div className="bg-white/5 backdrop-blur-xl rounded-2xl border border-white/10 overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center gap-3">
              <div className="w-8 h-8 bg-gradient-to-br from-violet-500 to-purple-500 rounded-lg flex items-center justify-center">
                <KeyIcon className="h-4 w-4 text-white" />
              </div>
              <h2 className="text-base font-bold text-white">Licences actives</h2>
            </div>
            <div className="p-5">
              <div className="text-center mb-4">
                <span className="text-4xl font-black bg-gradient-to-r from-violet-400 to-purple-400 bg-clip-text text-transparent">
                  {activeLicenses}
                </span>
                <p className="text-slate-400 text-sm mt-1">licences en cours de validité</p>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between p-3 bg-violet-500/10 rounded-xl border border-violet-500/10">
                  <span className="text-sm text-violet-300">Licences actives</span>
                  <span className="text-sm font-bold text-violet-300">{activeLicenses}</span>
                </div>
                <div className="flex items-center justify-between p-3 bg-white/5 rounded-xl border border-white/5">
                  <span className="text-sm text-slate-400">Expire bientôt</span>
                  <span className="text-sm font-bold text-slate-300">{expiringSoonCount}</span>
                </div>
              </div>
              <button onClick={() => handleNavigate('/client/licenses')}
                className="w-full mt-4 bg-gradient-to-r from-violet-500 to-purple-600 text-white py-2.5 rounded-xl text-sm font-medium hover:opacity-90 transition-opacity">
                Gérer mes licences
              </button>
            </div>
          </div>

          {/* Tickets support */}
          <div className="bg-white/5 backdrop-blur-xl rounded-2xl border border-white/10 overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center gap-3">
              <div className="w-8 h-8 bg-gradient-to-br from-amber-500 to-orange-500 rounded-lg flex items-center justify-center">
                <LifebuoyIcon className="h-4 w-4 text-white" />
              </div>
              <h2 className="text-base font-bold text-white">Support</h2>
            </div>
            <div className="p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <p className="text-slate-400 text-sm">Tickets ouverts</p>
                  <p className="text-3xl font-black bg-gradient-to-r from-amber-400 to-orange-400 bg-clip-text text-transparent">
                    {openTicketsCount}
                  </p>
                </div>
                <div className="h-12 w-12 bg-amber-500/10 rounded-xl border border-amber-500/20 flex items-center justify-center">
                  <LifebuoyIcon className="h-6 w-6 text-amber-400" />
                </div>
              </div>
              <div className="space-y-2 mb-4">
                <div className="flex items-center justify-between p-3 bg-amber-500/10 rounded-xl border border-amber-500/10">
                  <span className="text-sm text-amber-300">En attente</span>
                  <span className="text-sm font-bold text-amber-300">{openTicketsCount}</span>
                </div>
                <div className="flex items-center justify-between p-3 bg-emerald-500/10 rounded-xl border border-emerald-500/10">
                  <span className="text-sm text-emerald-300">Résolus ce mois</span>
                  <span className="text-sm font-bold text-emerald-300">{resolvedThisMonthCount}</span>
                </div>
              </div>
              <button onClick={() => handleNavigate('/client/tickets/new')}
                className="w-full bg-gradient-to-r from-amber-500 to-orange-500 text-white py-2.5 rounded-xl text-sm font-medium hover:opacity-90 transition-opacity">
                Contacter le support
              </button>
            </div>
          </div>

          {/* Sécurité */}
          <div className="bg-gradient-to-br from-cyan-500/10 to-violet-600/10 backdrop-blur-xl rounded-2xl p-5 border border-cyan-500/20">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-8 h-8 bg-gradient-to-br from-cyan-500 to-violet-600 rounded-lg flex items-center justify-center">
                <ShieldCheckIcon className="h-4 w-4 text-white" />
              </div>
              <h3 className="text-base font-bold text-white">Sécurité renforcée</h3>
            </div>
            <p className="text-slate-400 text-sm mb-4">
              Votre compte est protégé par une authentification à deux facteurs.
            </p>
            <button onClick={() => handleNavigate('/client/security')}
              className="bg-white/10 border border-white/10 px-4 py-2 rounded-xl text-sm font-medium text-white hover:bg-white/20 transition-all">
              Vérifier la sécurité
            </button>
          </div>
        </div>
      </div>

      {/* Activité récente */}
      <div className="mt-6 bg-white/5 backdrop-blur-xl rounded-2xl border border-white/10 p-5">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-7 h-7 bg-gradient-to-br from-cyan-500 to-violet-600 rounded-lg flex items-center justify-center">
            <ChartBarIcon className="h-4 w-4 text-white" />
          </div>
          <h3 className="text-base font-bold text-white">Activité récente</h3>
        </div>
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-8">
            <div>
              <p className="text-slate-300 font-medium text-sm">Dernière activité</p>
              <p className="text-slate-500 text-xs mt-0.5">{formatRelativeDate(latestActivityDate)}</p>
            </div>
            <div>
              <p className="text-slate-300 font-medium text-sm">Dernière commande</p>
              <p className="text-slate-500 text-xs mt-0.5">{formatRelativeDate(lastOrderDate)}</p>
            </div>
          </div>
          <button onClick={() => handleNavigate('/client/activity')}
            className="text-cyan-400 hover:text-cyan-300 font-medium text-sm transition-colors">
            Voir l'historique →
          </button>
        </div>
      </div>
    </div>
  );
};

export default DashboardPage;
