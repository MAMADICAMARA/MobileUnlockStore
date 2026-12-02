import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity, Shield, ShoppingCart, CreditCard, User, Settings, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { getMyActivity } from '../../services/activityService';

const CATEGORY_ICONS = {
  auth:    { icon: Shield,       color: 'text-cyan-400',   bg: 'bg-cyan-500/10'   },
  order:   { icon: ShoppingCart, color: 'text-violet-400', bg: 'bg-violet-500/10' },
  payment: { icon: CreditCard,   color: 'text-green-400',  bg: 'bg-green-500/10'  },
  account: { icon: User,         color: 'text-blue-400',   bg: 'bg-blue-500/10'   },
  admin:   { icon: Settings,     color: 'text-orange-400', bg: 'bg-orange-500/10' },
};

const STATUS_STYLES = {
  success: 'bg-green-500/10 text-green-400 border-green-500/20',
  failure: 'bg-red-500/10 text-red-400 border-red-500/20',
  info:    'bg-blue-500/10 text-blue-400 border-blue-500/20',
};

const formatDate = (d) => {
  const date = new Date(d);
  return date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

const ActivityPage = () => {
  const { t } = useTranslation();
  const [logs, setLogs]       = useState([]);
  const [total, setTotal]     = useState(0);
  const [page, setPage]       = useState(1);
  const [pages, setPages]     = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState('');

  const fetchLogs = useCallback(async (p = 1) => {
    setLoading(true);
    setError('');
    try {
      const { data } = await getMyActivity({ page: p, limit: 20 });
      if (data.success) {
        setLogs(data.logs);
        setTotal(data.total);
        setPages(data.pages);
        setPage(p);
      }
    } catch {
      setError("Impossible de charger l'historique.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchLogs(1); }, [fetchLogs]);

  return (
    <div className="min-h-screen bg-slate-950 p-4 sm:p-6">
      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-cyan-500/20 to-violet-600/20 border border-white/10">
              <Activity className="h-5 w-5 text-cyan-400" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">{t('activity.title')}</h1>
              <p className="text-sm text-slate-400">{total} {t('activity.title').toLowerCase()}</p>
            </div>
          </div>
          <button
            onClick={() => fetchLogs(page)}
            className="flex items-center gap-2 px-3 py-2 bg-white/5 border border-white/10 rounded-lg text-sm text-slate-300 hover:border-cyan-500/50 hover:text-white transition-colors"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{t('orders.refresh')}</span>
          </button>
        </div>

        {/* Error */}
        {error && (
          <div className="mb-4 p-4 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm">
            {error}
          </div>
        )}

        {/* Logs */}
        {loading ? (
          <div className="space-y-3">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="h-16 bg-white/5 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="text-center py-16">
            <Activity className="h-12 w-12 text-slate-700 mx-auto mb-3" />
            <p className="text-slate-400">{t('activity.noActivity')}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {logs.map((log) => {
              const cfg = CATEGORY_ICONS[log.category] || CATEGORY_ICONS.account;
              const Icon = cfg.icon;
              return (
                <div key={log._id} className="flex items-center gap-4 bg-white/5 border border-white/10 rounded-xl p-4 hover:border-white/20 transition-colors">
                  <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${cfg.bg}`}>
                    <Icon className={`h-5 w-5 ${cfg.color}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white">{t(`activity.actions.${log.action}`, { defaultValue: log.action })}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {formatDate(log.createdAt)}{log.ip ? ` · ${log.ip}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${STATUS_STYLES[log.status] || STATUS_STYLES.info}`}>
                      {log.status === 'success' ? t('payments.status.success') : log.status === 'failure' ? t('payments.status.failed') : 'Info'}
                    </span>
                    <span className="text-xs text-slate-500 hidden md:block">{t(`activity.categories.${log.category}`, { defaultValue: log.category })}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination */}
        {pages > 1 && (
          <div className="mt-6 flex items-center justify-between">
            <button
              onClick={() => fetchLogs(page - 1)}
              disabled={page === 1 || loading}
              className="flex items-center gap-2 px-4 py-2 bg-white/5 border border-white/10 rounded-lg text-sm text-slate-300 hover:border-cyan-500/50 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft className="h-4 w-4" /> {t('common.previous')}
            </button>
            <span className="text-sm text-slate-400">{t('common.page')} {page} {t('common.of')} {pages}</span>
            <button
              onClick={() => fetchLogs(page + 1)}
              disabled={page === pages || loading}
              className="flex items-center gap-2 px-4 py-2 bg-white/5 border border-white/10 rounded-lg text-sm text-slate-300 hover:border-cyan-500/50 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {t('common.next')} <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default ActivityPage;
