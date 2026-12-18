import { useState, useEffect, useCallback } from 'react';
import { Users, ShoppingCart, TrendingUp, CheckCircle, RefreshCw, BarChart3 } from 'lucide-react';
import api from '../../services/api';
import { useCurrency } from '../../hooks/useCurrency';

const STATUS_COLORS = {
  'Terminé':    'text-green-400',
  'En cours':   'text-blue-400',
  'En attente': 'text-yellow-400',
  'Annulé':     'text-slate-400',
  'Échoué':     'text-red-400',
  'Remboursé':  'text-violet-400',
  'Rejeté':     'text-orange-400',
};

const KPITile = ({ icon: Icon, label, value, sub, color }) => (
  <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
    <div className="flex items-start justify-between mb-3">
      <div className={`grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br ${color}`}>
        <Icon className="h-5 w-5 text-white" />
      </div>
    </div>
    <p className="text-2xl font-bold text-white mb-0.5">{value}</p>
    <p className="text-sm text-slate-400">{label}</p>
    {sub && <p className="text-xs text-slate-500 mt-1">{sub}</p>}
  </div>
);

const BarChart = ({ data }) => {
  if (!data || data.length === 0) return (
    <div className="h-40 flex items-center justify-center text-slate-400 text-sm">Pas de données</div>
  );
  const max = Math.max(...data.map(d => d.count), 1);
  return (
    <div className="relative h-40">
      <svg viewBox={`0 0 ${data.length * 20} 100`} className="w-full h-full" preserveAspectRatio="none">
        <defs>
          <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#7c3aed" stopOpacity="0.5" />
          </linearGradient>
        </defs>
        {data.map((d, i) => {
          const h = (d.count / max) * 80;
          return (
            <rect key={d._id} x={i * 20 + 2} y={100 - h - 10} width={16} height={h}
              rx={3} fill="url(#barGrad)" />
          );
        })}
      </svg>
      <div className="flex justify-between mt-1 px-1">
        {data.filter((_, i) => i % 5 === 0 || i === data.length - 1).map(d => (
          <span key={d._id} className="text-xs text-slate-400">{d._id?.slice(5)}</span>
        ))}
      </div>
    </div>
  );
};

const AdminAnalyticsPage = () => {
  const [stats,   setStats]   = useState(null);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState('');
  const { formatPrice } = useCurrency();

  const fetchStats = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/api/admin/analytics');
      if (data.success) setStats(data.stats);
    } catch {
      setError('Impossible de charger les statistiques.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchStats(); }, [fetchStats]);

  const totalTermine = stats?.orders?.byStatus?.['Terminé'] || 0;
  const totalOrders  = stats?.orders?.total || 1;
  const successRate  = `${Math.round((totalTermine / totalOrders) * 100)}%`;

  return (
    <div className="min-h-screen bg-slate-950 p-4 sm:p-6">
      <div className="max-w-7xl mx-auto">
        <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-cyan-500/20 to-violet-600/20 border border-white/10">
              <BarChart3 className="h-5 w-5 text-cyan-400" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">Analytics</h1>
              <p className="text-sm text-slate-400">Statistiques des 30 derniers jours</p>
            </div>
          </div>
          <button onClick={fetchStats}
            className="flex items-center gap-2 px-3 py-2 bg-white/5 border border-white/10 rounded-lg text-sm text-slate-300 hover:border-cyan-500/50 transition-colors">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Actualiser
          </button>
        </div>

        {error && <div className="mb-4 p-4 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm">{error}</div>}

        {loading ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            {[...Array(4)].map((_, i) => <div key={i} className="h-28 bg-white/5 rounded-2xl animate-pulse border border-white/10" />)}
          </div>
        ) : stats && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
              <KPITile icon={Users}        label="Utilisateurs"      value={stats.users.total}               sub={`+${stats.users.week} cette semaine`}  color="from-cyan-500/30 to-cyan-700/20" />
              <KPITile icon={ShoppingCart} label="Commandes ce mois" value={stats.orders.month}              sub={`+${stats.orders.week} cette semaine`} color="from-violet-500/30 to-violet-700/20" />
              <KPITile icon={TrendingUp}   label="Revenu ce mois"    value={formatPrice(stats.revenue.month)} sub={`${formatPrice(stats.revenue.week)} cette semaine`} color="from-green-500/30 to-green-700/20" />
              <KPITile icon={CheckCircle}  label="Taux de succès"    value={successRate}                     sub={`${totalTermine} commandes terminées`} color="from-blue-500/30 to-blue-700/20" />
            </div>

            <div className="grid lg:grid-cols-2 gap-5 mb-5">
              <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
                <h3 className="text-sm font-semibold text-white mb-4">Commandes — 30 derniers jours</h3>
                <BarChart data={stats.ordersByDay} />
              </div>
              <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
                <h3 className="text-sm font-semibold text-white mb-4">Répartition par statut</h3>
                <div className="space-y-2.5">
                  {Object.entries(stats.orders.byStatus).sort(([,a],[,b]) => b - a).map(([status, count]) => (
                    <div key={status} className="flex items-center gap-3">
                      <span className={`text-sm font-medium w-28 shrink-0 ${STATUS_COLORS[status] || 'text-slate-400'}`}>{status}</span>
                      <div className="flex-1 bg-white/5 rounded-full h-2 overflow-hidden">
                        <div className="h-2 rounded-full bg-gradient-to-r from-cyan-500 to-violet-600"
                          style={{ width: `${Math.round((count / totalOrders) * 100)}%` }} />
                      </div>
                      <span className="text-sm text-slate-400 w-10 text-right shrink-0">{count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
              <h3 className="text-sm font-semibold text-white mb-4">Top 5 services</h3>
              <div className="space-y-3">
                {stats.topServices.map((svc, i) => {
                  const maxCount = stats.topServices[0]?.count || 1;
                  return (
                    <div key={svc._id} className="flex items-center gap-3">
                      <span className="text-xs font-bold text-slate-500 w-5 shrink-0">#{i + 1}</span>
                      <span className="flex-1 text-sm text-slate-300 truncate">{svc._id}</span>
                      <div className="w-24 bg-white/5 rounded-full h-1.5 overflow-hidden shrink-0">
                        <div className="h-1.5 rounded-full bg-gradient-to-r from-cyan-500 to-violet-600"
                          style={{ width: `${Math.round((svc.count / maxCount) * 100)}%` }} />
                      </div>
                      <span className="text-sm text-slate-400 w-10 text-right shrink-0">{svc.count}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default AdminAnalyticsPage;
