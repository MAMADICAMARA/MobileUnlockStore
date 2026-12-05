// src/pages/client/LicensesPage.jsx
import { useState, useEffect, useMemo, useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Copy, Check, Key, Package, Shield, ShieldAlert, ShieldOff,
  Calendar, CalendarClock, Clock, RefreshCw, ChevronDown, ChevronUp,
  Infinity as InfinityIcon
} from 'lucide-react';
import licenseService from '../../services/licenseService';

// ─── Formatage ────────────────────────────────────────────────────────────────
const fmtDate = (d) =>
  d ? new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(d)) : '—';

const fmtExpiry = (d) =>
  d ? new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).format(new Date(d)) : null;

// ─── Calcul statut et temps restant ──────────────────────────────────────────
// isPermanent = true seulement pour les licences formelles (isOrderResult: false) sans expiryDate
const getExpiryInfo = (expiryDate, isPermanent = false) => {
  if (!expiryDate) return isPermanent
    ? { status: 'permanent', label: 'Permanente', ms: null }
    : { status: 'none', label: '—', ms: null };
  const now  = Date.now();
  const exp  = new Date(expiryDate).getTime();
  const diff = exp - now;

  if (diff <= 0) return { status: 'expired', label: 'Expirée', ms: diff };

  const days  = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins  = Math.floor((diff % 3600000) / 60000);

  let label;
  if (days > 365)       label = `${Math.floor(days / 365)} an${Math.floor(days / 365) > 1 ? 's' : ''}`;
  else if (days > 30)   label = `${Math.floor(days / 30)} mois`;
  else if (days > 0)    label = `${days}j ${hours}h`;
  else if (hours > 0)   label = `${hours}h ${mins}min`;
  else                  label = `${mins} min`;

  const status = days < 7 ? 'critical' : days < 30 ? 'warning' : 'active';
  return { status, label, ms: diff };
};

const STATUS_STYLES = {
  active:    { badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',  icon: Shield,      glow: 'shadow-emerald-500/10', bar: 'bg-emerald-500', ring: 'ring-emerald-500/20' },
  warning:   { badge: 'bg-amber-500/15 text-amber-300 border-amber-500/25',        icon: ShieldAlert, glow: 'shadow-amber-500/10',   bar: 'bg-amber-500',   ring: 'ring-amber-500/20'   },
  critical:  { badge: 'bg-red-500/15 text-red-300 border-red-500/25',              icon: ShieldOff,   glow: 'shadow-red-500/10',     bar: 'bg-red-500',     ring: 'ring-red-500/20'     },
  expired:   { badge: 'bg-slate-500/15 text-slate-400 border-slate-500/25',        icon: ShieldOff,   glow: '',                      bar: 'bg-slate-600',   ring: 'ring-slate-500/20'   },
  permanent: { badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/25',           icon: InfinityIcon,glow: 'shadow-cyan-500/10',    bar: 'bg-cyan-500',    ring: 'ring-cyan-500/20'    },
  none:      { badge: 'bg-slate-500/10 text-slate-500 border-slate-500/15',        icon: Clock,       glow: '',                      bar: 'bg-slate-600',   ring: 'ring-slate-500/10'   },
};

// ─── SVG Algorithmic Circuit Pattern ─────────────────────────────────────────
const CircuitPattern = ({ className = '' }) => {
  const uid = useId();
  const pid = `circuit-${uid}`;
  return (
    <svg className={`absolute inset-0 w-full h-full opacity-[0.04] pointer-events-none ${className}`} xmlns="http://www.w3.org/2000/svg">
      <defs>
        <pattern id={pid} x="0" y="0" width="80" height="80" patternUnits="userSpaceOnUse">
          <path d="M20 0 L20 20 L0 20" fill="none" stroke="currentColor" strokeWidth="1"/>
          <path d="M60 0 L60 20 L80 20" fill="none" stroke="currentColor" strokeWidth="1"/>
          <path d="M0 60 L20 60 L20 80" fill="none" stroke="currentColor" strokeWidth="1"/>
          <path d="M80 60 L60 60 L60 80" fill="none" stroke="currentColor" strokeWidth="1"/>
          <path d="M20 20 L40 20 L40 40 L60 40" fill="none" stroke="currentColor" strokeWidth="0.5"/>
          <path d="M60 20 L40 20" fill="none" stroke="currentColor" strokeWidth="0.5"/>
          <path d="M20 60 L40 60 L40 40" fill="none" stroke="currentColor" strokeWidth="0.5"/>
          <circle cx="20" cy="20" r="2.5" fill="currentColor"/>
          <circle cx="60" cy="20" r="2.5" fill="currentColor"/>
          <circle cx="40" cy="40" r="3"   fill="currentColor"/>
          <circle cx="20" cy="60" r="2.5" fill="currentColor"/>
          <circle cx="60" cy="60" r="2.5" fill="currentColor"/>
          <rect x="36" y="36" width="8" height="8" rx="1" fill="none" stroke="currentColor" strokeWidth="1"/>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${pid})`} color="white"/>
    </svg>
  );
};

// ─── Bouton copie ─────────────────────────────────────────────────────────────
const CopyBtn = ({ value, label = '' }) => {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => { navigator.clipboard.writeText(String(value)).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
      title={`Copier ${label}`}
      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-400 hover:text-white transition-all shrink-0"
    >
      {copied ? <><Check className="w-3 h-3 text-emerald-400" /><span className="text-emerald-400">Copié</span></> : <><Copy className="w-3 h-3" /><span>Copier</span></>}
    </button>
  );
};

// ─── Carte licence ────────────────────────────────────────────────────────────
const LicenseCard = ({ item }) => {
  const [expanded, setExpanded] = useState(false);
  // isPermanent = licence formelle (isOrderResult: false) sans date d'expiration
  const { status, label: timeLabel } = getExpiryInfo(item.expiryDate, !item.isOrderResult && !item.expiryDate);
  const style   = STATUS_STYLES[status];
  const SIcon   = style.icon;
  const entries = Object.entries(item.deliveryData || {}).filter(([, v]) => v != null && v !== '');

  return (
    <div className={`relative bg-white/5 backdrop-blur-xl border border-white/10 rounded-2xl overflow-hidden transition-all duration-300 hover:border-white/20 shadow-lg ${style.glow} ring-1 ${style.ring}`}>
      <CircuitPattern />

      {/* Header de la carte */}
      <div className="relative p-5 pb-0">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${item.isOrderResult ? 'bg-gradient-to-br from-blue-500 to-cyan-500' : 'bg-gradient-to-br from-violet-500 to-purple-500'}`}>
              {item.isOrderResult
                ? <Package className="w-5 h-5 text-white" />
                : <Key className="w-5 h-5 text-white" />}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-white truncate">{item.productName}</p>
              <p className="text-xs text-slate-500 mt-0.5">{item.isOrderResult ? 'Résultat de commande' : 'Licence logicielle'}</p>
            </div>
          </div>
          {/* Badge statut */}
          <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border shrink-0 ${style.badge}`}>
            <SIcon className="w-3.5 h-3.5" />
            {status === 'permanent' ? 'Permanente' : status === 'expired' ? 'Expirée' : `Expire dans ${timeLabel}`}
          </span>
        </div>

        {/* Données de livraison */}
        {entries.length === 0 && item.isOrderResult && (
          <div className="bg-white/3 rounded-xl border border-white/5 p-3 mb-4 flex items-center gap-2">
            <Shield className="w-4 h-4 text-slate-600 shrink-0" />
            <p className="text-xs text-slate-600 italic">Accès confirmé — aucun code à afficher pour ce service</p>
          </div>
        )}
        {entries.length > 0 && (
          <div className="bg-white/5 rounded-xl border border-white/5 p-3 mb-4">
            {entries.slice(0, expanded ? undefined : 1).map(([k, v]) => (
              <div key={k} className="flex items-center gap-2 flex-wrap">
                {entries.length > 1 && <span className="text-xs text-slate-500 shrink-0">{k}:</span>}
                <span className="font-mono text-sm text-white break-all flex-1">{String(v)}</span>
                <CopyBtn value={v} label={k} />
              </div>
            ))}
            {entries.length > 1 && (
              <>
                {expanded && entries.slice(1).map(([k, v]) => (
                  <div key={k} className="flex items-center gap-2 mt-2 flex-wrap">
                    <span className="text-xs text-slate-500 shrink-0">{k}:</span>
                    <span className="font-mono text-sm text-white break-all flex-1">{String(v)}</span>
                    <CopyBtn value={v} label={k} />
                  </div>
                ))}
                <button onClick={() => setExpanded(prev => !prev)}
                  className="mt-2 flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300 transition-colors">
                  {expanded
                    ? <><ChevronUp className="w-3.5 h-3.5" /> Masquer</>
                    : <><ChevronDown className="w-3.5 h-3.5" /> +{entries.length - 1} champ{entries.length > 2 ? 's' : ''}</>}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Footer : dates */}
      <div className="relative px-5 pb-5">
        <div className="grid grid-cols-2 gap-3">
          {/* Activation */}
          <div className="bg-white/3 rounded-xl p-3 border border-white/5">
            <div className="flex items-center gap-1.5 mb-1">
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              <p className="text-xs text-slate-500 uppercase font-semibold tracking-wider">Activée le</p>
            </div>
            <p className="text-sm font-semibold text-slate-200">{fmtDate(item.activatedAt)}</p>
          </div>

          {/* Expiration — bloc principal */}
          {item.expiryDate || status === 'none' ? (
            <div className={`rounded-xl p-3 border ${
              status === 'expired'   ? 'bg-slate-500/10 border-slate-500/20' :
              status === 'critical'  ? 'bg-red-500/10 border-red-500/25' :
              status === 'warning'   ? 'bg-amber-500/10 border-amber-500/25' :
                                       'bg-violet-500/10 border-violet-500/20'
            }`}>
              <div className="flex items-center gap-1.5 mb-1">
                <CalendarClock className={`w-3.5 h-3.5 ${
                  status === 'none'    ? 'text-slate-600' :
                  status === 'expired' ? 'text-slate-500' :
                  status === 'critical'? 'text-red-400' :
                  status === 'warning' ? 'text-amber-400' :
                                         'text-violet-400'
                }`} />
                <p className={`text-xs uppercase font-semibold tracking-wider ${
                  status === 'none'    ? 'text-slate-600' :
                  status === 'expired' ? 'text-slate-500' :
                  status === 'critical'? 'text-red-400' :
                  status === 'warning' ? 'text-amber-400' :
                                         'text-violet-400'
                }`}>Expire le</p>
              </div>
              <p className={`text-sm font-bold font-mono leading-tight ${
                status === 'none'    ? 'text-slate-600' :
                status === 'expired' ? 'text-slate-500' :
                status === 'critical'? 'text-red-200' :
                status === 'warning' ? 'text-amber-200' :
                                       'text-violet-200'
              }`}>
                {item.expiryDate ? fmtExpiry(item.expiryDate) : '—'}
              </p>
            </div>
          ) : (
            <div className="bg-cyan-500/5 rounded-xl p-3 border border-cyan-500/15">
              <div className="flex items-center gap-1.5 mb-1">
                <InfinityIcon className="w-3.5 h-3.5 text-cyan-500" />
                <p className="text-xs text-cyan-500 uppercase font-semibold tracking-wider">Validité</p>
              </div>
              <p className="text-sm font-bold text-cyan-300">Sans limite</p>
            </div>
          )}
        </div>

        {/* Barre de progression temps restant */}
        {item.expiryDate && status !== 'expired' && status !== 'permanent' && (() => {
          const totalMs  = new Date(item.expiryDate) - new Date(item.activatedAt || item.createdAt || 0);
          const leftMs   = new Date(item.expiryDate) - Date.now();
          const pct      = totalMs > 0 ? Math.max(0, Math.min(100, (leftMs / totalMs) * 100)) : 100;
          return (
            <div className="mt-3">
              <div className="flex justify-between text-xs text-slate-500 mb-1">
                <span>Temps restant</span>
                <span className="font-medium text-slate-300">{Math.round(pct)}%</span>
              </div>
              <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${style.bar}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })()}

        {status === 'expired' && (
          <div className="mt-3 text-center">
            <span className="text-xs text-slate-600 italic">Licence expirée — contactez le support pour renouveler</span>
          </div>
        )}
      </div>
    </div>
  );
};

// ─── Page principale ──────────────────────────────────────────────────────────
const LicensesPage = () => {
  const { t } = useTranslation();
  const [results, setResults]   = useState([]);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState('');
  const [filter, setFilter]     = useState('all'); // 'all' | 'active' | 'expired' | 'permanent'

  const load = () => {
    setLoading(true);
    setError('');
    licenseService.getResults()
      .then(res => setResults(res.data || []))
      .catch(() => setError(t('common.error')))
      .finally(() => setLoading(false));
  };

  useEffect(load, [t]);

  const getStatus = (r) => getExpiryInfo(r.expiryDate, !r.isOrderResult && !r.expiryDate).status;

  const stats = useMemo(() => {
    const active    = results.filter(r => { const s = getStatus(r); return s === 'active' || s === 'warning' || s === 'critical'; }).length;
    const expired   = results.filter(r => getStatus(r) === 'expired').length;
    const permanent = results.filter(r => getStatus(r) === 'permanent').length;
    return { total: results.length, active, expired, permanent };
  }, [results]);

  const filtered = useMemo(() => {
    if (filter === 'active')    return results.filter(r => { const s = getStatus(r); return s === 'active' || s === 'warning' || s === 'critical'; });
    if (filter === 'expired')   return results.filter(r => getStatus(r) === 'expired');
    if (filter === 'permanent') return results.filter(r => getStatus(r) === 'permanent');
    return results;
  }, [results, filter]);

  return (
    <div className="space-y-6 p-4 sm:p-6">

      {/* En-tête */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black bg-gradient-to-r from-violet-400 to-cyan-400 text-transparent bg-clip-text">
            Mes Licences & Résultats
          </h1>
          <p className="text-slate-400 mt-1 text-sm">Clés d'accès, codes et licences liés à vos commandes</p>
        </div>
        <button onClick={load} disabled={loading}
          className="self-start sm:self-auto flex items-center gap-2 px-4 py-2 bg-white/5 border border-white/10 rounded-xl text-sm text-slate-300 hover:bg-white/10 hover:text-white transition-all disabled:opacity-50">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Actualiser
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { key: 'all',       label: 'Total',      value: stats.total,     icon: Key,         gradient: 'from-violet-500 to-purple-500' },
          { key: 'active',    label: 'Actives',    value: stats.active,    icon: Shield,      gradient: 'from-emerald-500 to-teal-500'  },
          { key: 'expired',   label: 'Expirées',   value: stats.expired,   icon: ShieldOff,   gradient: 'from-red-500 to-rose-500'      },
          { key: 'permanent', label: 'Permanentes',value: stats.permanent, icon: InfinityIcon,gradient: 'from-cyan-500 to-blue-500'     },
        ].map(({ key, label, value, icon: Icon, gradient }) => (
          <button key={key} onClick={() => setFilter(key)}
            className={`bg-white/5 backdrop-blur-xl border rounded-2xl p-5 text-left transition-all hover:border-white/20 ${filter === key ? 'border-white/25 bg-white/8 ring-1 ring-white/15' : 'border-white/10'}`}>
            <div className={`w-9 h-9 bg-gradient-to-br ${gradient} rounded-xl flex items-center justify-center mb-3`}>
              <Icon className="w-4 h-4 text-white" />
            </div>
            <p className="text-xs text-slate-400 mb-1">{label}</p>
            <p className="text-xl font-black text-white">{value}</p>
          </button>
        ))}
      </div>

      {/* Contenu */}
      {loading ? (
        <div className="bg-white/5 rounded-2xl border border-white/10 p-16 flex flex-col items-center gap-4">
          <div className="relative">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-violet-500/20 to-cyan-500/20 flex items-center justify-center">
              <Key className="w-6 h-6 text-violet-400" />
            </div>
            <div className="absolute inset-0 rounded-xl border-2 border-violet-500/40 animate-ping" />
          </div>
          <p className="text-slate-400 text-sm">Chargement de vos licences…</p>
        </div>
      ) : error ? (
        <div className="bg-red-500/5 border border-red-500/20 rounded-2xl p-10 text-center">
          <ShieldAlert className="w-10 h-10 text-red-400 mx-auto mb-3" />
          <p className="text-red-400 mb-4">{error}</p>
          <button onClick={load} className="px-6 py-2 bg-gradient-to-r from-violet-600 to-cyan-500 text-white rounded-xl text-sm font-medium hover:opacity-90 transition-opacity">
            Réessayer
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white/5 backdrop-blur-xl border border-white/10 rounded-2xl p-16 text-center">
          <div className="relative inline-block mb-4">
            <div className="w-14 h-14 bg-white/5 rounded-2xl flex items-center justify-center mx-auto">
              <Key className="w-7 h-7 text-slate-500" />
            </div>
            <CircuitPattern />
          </div>
          <p className="text-slate-300 font-medium">
            {filter === 'all' ? 'Aucune licence trouvée' : `Aucune licence ${filter === 'active' ? 'active' : filter === 'expired' ? 'expirée' : 'permanente'}`}
          </p>
          <p className="text-sm text-slate-500 mt-1">
            {filter === 'all' ? 'Vos licences et résultats de commandes apparaîtront ici' : 'Changer de filtre pour voir d\'autres licences'}
          </p>
          {filter !== 'all' && (
            <button onClick={() => setFilter('all')} className="mt-4 px-4 py-2 bg-white/5 border border-white/10 rounded-xl text-xs text-slate-300 hover:bg-white/10 transition-all">
              Tout afficher
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map(item => <LicenseCard key={item._id} item={item} />)}
        </div>
      )}
    </div>
  );
};

export default LicensesPage;
