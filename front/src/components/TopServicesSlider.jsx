import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { TrendingUp, ChevronLeft, ChevronRight, Smartphone, Key, Globe, Server, Wifi, Shield } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCurrency } from '../hooks/useCurrency';
import { getPopularServices } from '../services/serviceService';
import { getServiceField } from '../utils/localizeService';

const categoryConfig = {
  IMEI:    { grad: 'from-cyan-500 to-blue-500',     Icon: Smartphone, accent: 'text-cyan-400',    glow: 'rgba(34,211,238,0.25)' },
  Credit:  { grad: 'from-emerald-500 to-green-400', Icon: Key,        accent: 'text-emerald-400', glow: 'rgba(16,185,129,0.25)' },
  Rental:  { grad: 'from-violet-500 to-purple-400', Icon: Globe,      accent: 'text-violet-400',  glow: 'rgba(139,92,246,0.25)' },
  Server:  { grad: 'from-orange-500 to-amber-400',  Icon: Server,     accent: 'text-orange-400',  glow: 'rgba(249,115,22,0.25)'  },
  Remote:  { grad: 'from-indigo-500 to-cyan-400',   Icon: Wifi,       accent: 'text-indigo-400',  glow: 'rgba(99,102,241,0.25)'  },
  default: { grad: 'from-slate-500 to-slate-400',   Icon: Shield,     accent: 'text-slate-400',   glow: 'rgba(100,116,139,0.25)' },
};

const TopServicesSlider = ({ onServiceClick }) => {
  const navigate = useNavigate();
  const { formatPrice } = useCurrency();
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.slice(0, 2) || 'fr';
  const [services, setServices] = useState([]);
  const [loading, setLoading]   = useState(true);
  const scrollRef = useRef(null);

  useEffect(() => {
    getPopularServices()
      .then(res => {
        const data = res?.data?.services || res?.data || [];
        setServices(Array.isArray(data) ? data : []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const scroll = (dir) => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollBy({ left: dir * 240, behavior: 'smooth' });
  };

  const handleClick = onServiceClick || (() => navigate('/services'));

  if (!loading && services.length === 0) return null;

  return (
    <section className="mb-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-gradient-to-br from-cyan-500 to-violet-600 rounded-lg flex items-center justify-center">
            <TrendingUp className="w-4 h-4 text-white" />
          </div>
          <h2 className="text-base font-bold text-white">{t('home.popularTitle')}</h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => scroll(-1)}
            className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-all"
            aria-label={t('common.previous')}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => scroll(1)}
            className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-all"
            aria-label={t('common.next')}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            onClick={handleClick}
            className="ml-1 text-sm text-cyan-400 hover:text-cyan-300 font-medium transition-colors whitespace-nowrap"
          >
            {t('home.seeAll')} →
          </button>
        </div>
      </div>

      {/* Slider */}
      {loading ? (
        <div className="flex gap-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="flex-shrink-0 w-52 h-36 bg-white/5 border border-white/10 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : (
        <div
          ref={scrollRef}
          className="flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory"
          style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
        >
          {services.map((service) => {
            const cat = service.category || 'default';
            const cfg = categoryConfig[cat] || categoryConfig.default;
            const { Icon, grad, accent, glow } = cfg;

            return (
              <div
                key={service._id}
                onClick={handleClick}
                className="group relative flex-shrink-0 w-52 snap-start bg-white/5 backdrop-blur-sm border border-white/10 rounded-2xl p-4 cursor-pointer hover:border-cyan-500/30 hover:bg-white/[0.08] transition-all duration-300 overflow-hidden"
              >
                {/* Glow */}
                <div
                  className="absolute -top-6 -right-6 w-20 h-20 rounded-full blur-xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"
                  style={{ background: glow }}
                />

                {/* Top row: icon + order count */}
                <div className="flex items-start justify-between mb-3">
                  <div className={`w-9 h-9 rounded-xl bg-gradient-to-br ${grad} p-0.5 shadow-lg group-hover:scale-110 transition-transform duration-300`}>
                    <div className="w-full h-full rounded-xl bg-slate-900 flex items-center justify-center">
                      <Icon className="w-4 h-4 text-white/80" />
                    </div>
                  </div>
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-xs text-slate-400">
                    <TrendingUp className="w-3 h-3 text-cyan-400" />
                    <span>{service.orderCount}</span>
                  </span>
                </div>

                {/* Name */}
                <h3 className="text-sm font-semibold text-white leading-tight mb-2 line-clamp-2 group-hover:text-cyan-300 transition-colors duration-300">
                  {getServiceField(service, 'name', lang)}
                </h3>

                {/* Price */}
                <p className={`text-base font-bold ${accent}`}>
                  {formatPrice(service.price || 0)}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

export default TopServicesSlider;
