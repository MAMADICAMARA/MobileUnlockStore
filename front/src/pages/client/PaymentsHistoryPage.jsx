// src/pages/client/PaymentsHistoryPage.jsx
import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CreditCard,
  Filter,
  Search,
  CheckCircle,
  XCircle,
  Clock,
  Ban,
  Eye,
  Printer,
  Wallet,
  RefreshCw,
  Building2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import paymentService from '../../services/paymentService';

const PER_PAGE = 10;

const formatDate = (dateString) => {
  if (!dateString) return '—';
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
};

/**
 * Affiche un montant DANS SA PROPRE devise (telle que stockée sur la
 * transaction). Les providers non-GNF (ex. GsmPayme en USD) stockent les
 * montants directement dans leur devise — on ne convertit donc rien ici, pour
 * refléter fidèlement ce qui a réellement été payé.
 */
const fmtMoney = (amount, currency) => {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '—';
  const cur = (currency || 'GNF').toUpperCase();
  if (cur === 'GNF' || cur === 'FG') {
    return `${Math.round(n).toLocaleString('fr-FR')} FG`;
  }
  if (cur === 'USD') {
    return `$${n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `${n.toLocaleString('fr-FR')} ${cur}`;
};

// Mappe le statut backend -> présentation (libellé i18n + style + icône)
const STATUS_META = {
  completed: {
    key: 'completed',
    bg: 'bg-gradient-to-r from-green-500/10 to-emerald-500/10',
    text: 'text-green-600 dark:text-green-400',
    border: 'border-green-200 dark:border-green-800',
    icon: CheckCircle,
  },
  pending: {
    key: 'pending',
    bg: 'bg-gradient-to-r from-yellow-500/10 to-amber-500/10',
    text: 'text-yellow-600 dark:text-yellow-400',
    border: 'border-yellow-200 dark:border-yellow-800',
    icon: Clock,
  },
  failed: {
    key: 'failed',
    bg: 'bg-gradient-to-r from-red-500/10 to-pink-500/10',
    text: 'text-red-600 dark:text-red-400',
    border: 'border-red-200 dark:border-red-800',
    icon: XCircle,
  },
  cancelled: {
    key: 'cancelled',
    bg: 'bg-gradient-to-r from-gray-500/10 to-slate-500/10',
    text: 'text-gray-600 dark:text-gray-400',
    border: 'border-gray-200 dark:border-gray-700',
    icon: Ban,
  },
};

const StatusBadge = ({ status }) => {
  const { t } = useTranslation();
  const meta = STATUS_META[status] || STATUS_META.pending;
  const Icon = meta.icon;
  return (
    <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold ${meta.bg} ${meta.text} border ${meta.border}`}>
      <Icon className="w-3.5 h-3.5" />
      {t(`payments.status.${meta.key}`)}
    </span>
  );
};

const StatCard = ({ title, value, icon: Icon, color }) => (
  <div className="bg-white dark:bg-slate-800 rounded-xl p-6 shadow-lg hover:shadow-xl transition-all duration-300 border border-gray-100 dark:border-gray-700">
    <div className="flex items-center justify-between mb-4">
      <div className={`p-3 rounded-xl bg-gradient-to-br ${color}`}>
        <Icon className="w-6 h-6 text-white" />
      </div>
    </div>
    <p className="text-sm text-gray-500 dark:text-gray-400 mb-1">{title}</p>
    <p className="text-2xl font-bold text-gray-900 dark:text-white break-words">{value}</p>
  </div>
);

const PaymentsHistoryPage = () => {
  const { t } = useTranslation();
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ search: '', status: 'all', dateRange: 'all' });
  const [showFilters, setShowFilters] = useState(false);
  const [selected, setSelected] = useState(null);
  const [page, setPage] = useState(1);

  const fetchPayments = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await paymentService.getMyTransactions();
      const list = Array.isArray(res?.data?.data) ? res.data.data : [];
      setPayments(list);
    } catch (err) {
      console.error('Erreur lors du chargement des paiements:', err);
      setError(t('payments.errorLoad'));
      setPayments([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPayments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Statistiques
  const stats = useMemo(() => {
    const total = payments.length;
    const completed = payments.filter((p) => p.status === 'completed').length;
    const pending = payments.filter((p) => p.status === 'pending').length;
    // Montant crédité par devise (on ne additionne jamais des devises différentes)
    const byCur = {};
    for (const p of payments) {
      if (p.status !== 'completed') continue;
      const cur = (p.currency || 'GNF').toUpperCase();
      byCur[cur] = (byCur[cur] || 0) + (Number(p.amountCredited) || 0);
    }
    const creditedLabel = Object.keys(byCur).length
      ? Object.entries(byCur).map(([cur, amt]) => fmtMoney(amt, cur)).join(' · ')
      : fmtMoney(0, 'GNF');
    return { total, completed, pending, creditedLabel };
  }, [payments]);

  // Filtrage
  const filtered = useMemo(() => {
    return payments.filter((p) => {
      if (filters.status !== 'all' && p.status !== filters.status) return false;

      if (filters.search) {
        const q = filters.search.toLowerCase();
        const provider = p.providerId?.name || '';
        const hay = [
          p.internalRef,
          p.providerRef,
          provider,
          String(p.amountCharged ?? ''),
          String(p.amount ?? ''),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (filters.dateRange !== 'all') {
        const d = new Date(p.createdAt);
        if (isNaN(d.getTime())) return false;
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        if (filters.dateRange === 'today' && d < today) return false;
        if (filters.dateRange === 'week') {
          const ref = new Date(today);
          ref.setDate(ref.getDate() - 7);
          if (d < ref) return false;
        }
        if (filters.dateRange === 'month') {
          const ref = new Date(today);
          ref.setMonth(ref.getMonth() - 1);
          if (d < ref) return false;
        }
      }
      return true;
    });
  }, [payments, filters]);

  // Pagination (remise à la page 1 si les filtres changent)
  useEffect(() => {
    setPage(1);
  }, [filters]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE);
  const rangeStart = filtered.length === 0 ? 0 : (safePage - 1) * PER_PAGE + 1;
  const rangeEnd = Math.min(safePage * PER_PAGE, filtered.length);

  return (
    <div className="space-y-6">
      {/* En-tête */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold bg-gradient-to-r from-blue-600 to-purple-600 text-transparent bg-clip-text">
            {t('payments.title')}
          </h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1">{t('payments.subtitle')}</p>
        </div>
        <button
          onClick={fetchPayments}
          className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-gray-700 rounded-xl text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors self-start"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>{t('payments.refresh')}</span>
        </button>
      </div>

      {/* Statistiques */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title={t('payments.stats.total')} value={stats.total} icon={CreditCard} color="from-blue-500 to-cyan-500" />
        <StatCard title={t('payments.stats.successCount')} value={stats.completed} icon={CheckCircle} color="from-green-500 to-emerald-500" />
        <StatCard title={t('payments.stats.pendingCount')} value={stats.pending} icon={Clock} color="from-yellow-500 to-amber-500" />
        <StatCard title={t('payments.stats.totalAmount')} value={stats.creditedLabel} icon={Wallet} color="from-purple-500 to-pink-500" />
      </div>

      {/* Filtres */}
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg p-4 border border-gray-100 dark:border-gray-700">
        <div className="flex flex-col gap-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-5 h-5" />
            <input
              type="text"
              placeholder={t('payments.searchPlaceholder')}
              value={filters.search}
              onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
              className="w-full pl-10 pr-12 py-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 dark:text-white"
            />
            <button
              onClick={() => setShowFilters((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
              aria-label={t('payments.filters')}
            >
              <Filter className={`w-5 h-5 transition-transform ${showFilters ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {showFilters && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-gray-200 dark:border-gray-700">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  {t('orders.statusLabel')}
                </label>
                <select
                  value={filters.status}
                  onChange={(e) => setFilters((prev) => ({ ...prev, status: e.target.value }))}
                  className="w-full px-4 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 dark:text-white"
                >
                  <option value="all">{t('payments.allStatuses')}</option>
                  <option value="completed">{t('payments.status.completed')}</option>
                  <option value="pending">{t('payments.status.pending')}</option>
                  <option value="failed">{t('payments.status.failed')}</option>
                  <option value="cancelled">{t('payments.status.cancelled')}</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  {t('payments.period')}
                </label>
                <select
                  value={filters.dateRange}
                  onChange={(e) => setFilters((prev) => ({ ...prev, dateRange: e.target.value }))}
                  className="w-full px-4 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 dark:text-white"
                >
                  <option value="all">{t('payments.periodAll')}</option>
                  <option value="today">{t('payments.periodToday')}</option>
                  <option value="week">{t('payments.periodWeek')}</option>
                  <option value="month">{t('payments.periodMonth')}</option>
                </select>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="inline-flex items-center gap-2 px-4 py-2 bg-blue-50 dark:bg-blue-900/20 rounded-lg text-sm text-blue-600 dark:text-blue-400 font-medium">
              {filtered.length} {t('payments.transactions')}
            </span>
            {(filters.search || filters.status !== 'all' || filters.dateRange !== 'all') && (
              <button
                onClick={() => setFilters({ search: '', status: 'all', dateRange: 'all' })}
                className="text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300"
              >
                {t('payments.clearSearch')}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tableau */}
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg overflow-hidden border border-gray-100 dark:border-gray-700">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20">
            <div className="w-16 h-16 border-4 border-gray-200 dark:border-gray-700 border-t-blue-500 rounded-full animate-spin" />
            <p className="mt-4 text-gray-500 dark:text-gray-400">{t('payments.loading')}</p>
          </div>
        ) : error ? (
          <div className="text-center py-20">
            <XCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
            <p className="text-red-500 dark:text-red-400 mb-4">{error}</p>
            <button onClick={fetchPayments} className="px-6 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors">
              {t('payments.retry')}
            </button>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                <thead className="bg-gray-50 dark:bg-gray-700">
                  <tr>
                    <th className="px-6 py-4 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                      <span className="inline-flex items-center gap-2"><Calendar className="w-4 h-4" />{t('payments.dateLabel')}</span>
                    </th>
                    <th className="px-6 py-4 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">{t('payments.provider')}</th>
                    <th className="px-6 py-4 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">{t('payments.amountLabel')}</th>
                    <th className="px-6 py-4 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">{t('payments.reference')}</th>
                    <th className="px-6 py-4 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">{t('orders.statusLabel')}</th>
                    <th className="px-6 py-4 text-center text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">{t('payments.actions')}</th>
                  </tr>
                </thead>
                <tbody className="bg-white dark:bg-slate-800 divide-y divide-gray-200 dark:divide-gray-700">
                  {pageItems.length > 0 ? (
                    pageItems.map((p) => (
                      <tr key={p._id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span className="inline-flex items-center text-sm text-gray-500 dark:text-gray-400">
                            <Calendar className="w-4 h-4 mr-2 text-gray-400" />
                            {formatDate(p.createdAt)}
                          </span>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span className="inline-flex items-center gap-2">
                            <span className="p-1.5 rounded-lg bg-blue-100 dark:bg-blue-900/30">
                              <Building2 className="w-4 h-4 text-blue-500" />
                            </span>
                            <span className="text-sm text-gray-900 dark:text-white">{p.providerId?.name || '—'}</span>
                          </span>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-right">
                          <span className="text-base font-bold text-gray-900 dark:text-white">
                            {fmtMoney(p.amountCharged ?? p.amount, p.currency)}
                          </span>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span className="text-sm font-mono text-gray-500 dark:text-gray-400">
                            {p.internalRef || `#${String(p._id).slice(-8)}`}
                          </span>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <StatusBadge status={p.status} />
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-center">
                          <button
                            onClick={() => setSelected(p)}
                            className="p-2 text-gray-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-colors"
                            title={t('payments.view')}
                            aria-label={t('payments.view')}
                          >
                            <Eye className="w-5 h-5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="6" className="px-6 py-20 text-center">
                        <div className="flex flex-col items-center">
                          <div className="p-4 bg-gray-100 dark:bg-gray-700 rounded-full mb-4">
                            <CreditCard className="w-12 h-12 text-gray-400" />
                          </div>
                          <p className="text-gray-500 dark:text-gray-400 mb-2">{t('payments.noResults')}</p>
                          <p className="text-sm text-gray-400 dark:text-gray-500">
                            {filters.search || filters.status !== 'all' || filters.dateRange !== 'all'
                              ? t('payments.noResultsFilter')
                              : t('payments.noResultsEmpty')}
                          </p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {filtered.length > 0 && (
              <div className="px-6 py-4 bg-gray-50 dark:bg-gray-700 border-t border-gray-200 dark:border-gray-700">
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    {rangeStart}–{rangeEnd} / {filtered.length}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={safePage <= 1}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-lg text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      {t('payments.prev')}
                    </button>
                    <span className="text-sm font-medium text-gray-700 dark:text-gray-300 px-2">
                      {safePage} / {totalPages}
                    </span>
                    <button
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={safePage >= totalPages}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-lg text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {t('payments.next')}
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Modal détails */}
      {selected && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-sm" onClick={() => setSelected(null)}>
          <div className="flex min-h-full items-center justify-center p-4">
            <div
              className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="sticky top-0 p-6 border-b border-gray-200 dark:border-gray-700 flex justify-between items-center bg-white dark:bg-slate-800 z-10">
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">{t('payments.detailTitle')}</h2>
                <button onClick={() => setSelected(null)} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors" aria-label={t('payments.close')}>
                  <XCircle className="w-5 h-5 text-gray-500" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="text-center">
                  <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">{t('payments.amountCharged')}</p>
                  <p className="text-4xl font-bold text-gray-900 dark:text-white">
                    {fmtMoney(selected.amountCharged ?? selected.amount, selected.currency)}
                  </p>
                  <div className="mt-3 flex justify-center">
                    <StatusBadge status={selected.status} />
                  </div>
                </div>

                <div className="bg-gray-50 dark:bg-gray-700/50 rounded-xl p-4 space-y-3">
                  <Row label={t('payments.dateLabel')} value={formatDate(selected.createdAt)} />
                  <Row label={t('payments.provider')} value={selected.providerId?.name || '—'} />
                  <Row label={t('payments.reference')} mono value={selected.internalRef || `#${String(selected._id).slice(-8)}`} />
                  {selected.providerRef && <Row label="Ref. fournisseur" mono value={selected.providerRef} />}
                  <Row label={t('payments.amountRequested')} value={fmtMoney(selected.amountRequested ?? selected.amount, selected.currency)} />
                  <Row label={t('payments.fees')} value={fmtMoney(selected.fees?.amount ?? 0, selected.currency)} />
                  <Row label={t('payments.amountCredited')} value={fmtMoney(selected.amountCredited, selected.currency)} />
                </div>

                <button
                  onClick={() => window.print()}
                  className="w-full px-4 py-3 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-xl hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors flex items-center justify-center gap-2"
                >
                  <Printer className="w-5 h-5" />
                  {t('payments.print')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const Row = ({ label, value, mono }) => (
  <div className="flex justify-between gap-4">
    <span className="text-sm text-gray-500 dark:text-gray-400">{label}</span>
    <span className={`text-sm font-medium text-gray-900 dark:text-white text-right ${mono ? 'font-mono' : ''}`}>{value}</span>
  </div>
);

export default PaymentsHistoryPage;
