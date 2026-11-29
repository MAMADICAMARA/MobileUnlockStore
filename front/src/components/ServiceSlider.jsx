// src/components/ServiceSlider.jsx
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Smartphone, CreditCard, Layers, Key } from 'lucide-react';
import { Link } from 'react-router-dom';

const CATEGORY_ICONS = {
  IMEI:   Smartphone,
  Server: CreditCard,
  Rental: Layers,
  Credit: Key,
};

const CATEGORY_COLORS = {
  IMEI:   'from-cyan-500 to-blue-600',
  Server: 'from-violet-500 to-purple-600',
  Rental: 'from-teal-500 to-cyan-600',
  Credit: 'from-amber-500 to-orange-600',
};

const formatPrice = (price) =>
  new Intl.NumberFormat('fr-FR', { style: 'decimal', maximumFractionDigits: 0 }).format(price);

const relativeTime = (dateStr) => {
  const diff = Date.now() - new Date(dateStr).getTime();
  const days = Math.floor(diff / 86400000);
  if (days < 1) return "Aujourd'hui";
  if (days === 1) return 'Hier';
  if (days < 7) return `Il y a ${days} j`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `Il y a ${weeks} sem`;
  return `Il y a ${Math.floor(days / 30)} mois`;
};

const ServiceSlider = ({ services = [], intervalMs = 3000, showNew = false }) => {
  const trackRef        = useRef(null);
  const autoRef         = useRef(null);
  const resumeRef       = useRef(null);
  const pausedRef       = useRef(false);
  const [idx, setIdx]   = useState(0);

  const cardW  = 220; // px approx
  const gap    = 16;  // px

  const step = useCallback((direction = 1) => {
    setIdx((prev) => {
      const max = Math.max(0, services.length - 1);
      return Math.min(Math.max(prev + direction, 0), max);
    });
  }, [services.length]);

  const scheduleResume = useCallback((ms) => {
    clearTimeout(resumeRef.current);
    pausedRef.current = true;
    resumeRef.current = setTimeout(() => { pausedRef.current = false; }, ms);
  }, []);

  // Auto-scroll
  useEffect(() => {
    if (services.length <= 1) return;
    autoRef.current = setInterval(() => {
      if (pausedRef.current || document.hidden) return;
      setIdx((prev) => (prev + 1 >= services.length ? 0 : prev + 1));
    }, intervalMs);
    return () => clearInterval(autoRef.current);
  }, [services.length, intervalMs]);

  // Pause when tab hidden
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) pausedRef.current = true;
      else pausedRef.current = false;
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const handleArrow = (dir) => {
    step(dir);
    scheduleResume(5000);
  };

  const handleTouchStart = () => { scheduleResume(4000); };

  if (!services.length) return null;

  return (
    <div className="relative w-full">
      {/* Slider track wrapper */}
      <div
        className="overflow-hidden"
        onMouseEnter={() => { pausedRef.current = true; }}
        onMouseLeave={() => { pausedRef.current = false; }}
        onTouchStart={handleTouchStart}
      >
        <div
          ref={trackRef}
          className="flex gap-4 transition-transform duration-500 ease-out"
          style={{ transform: `translateX(-${idx * (cardW + gap)}px)` }}
        >
          {services.map((svc, i) => {
            const Icon = CATEGORY_ICONS[svc.category] || Smartphone;
            const gradient = CATEGORY_COLORS[svc.category] || 'from-cyan-500 to-violet-600';
            return (
              <Link
                key={svc._id || i}
                to={`/services?category=${svc.category?.toLowerCase()}`}
                className="relative flex-shrink-0 rounded-xl border border-white/10 bg-white/5 backdrop-blur-sm p-4 hover:border-cyan-500/40 hover:bg-white/8 transition-all duration-200 group"
                style={{ width: cardW }}
              >
                {/* New badge */}
                {showNew && (
                  <span
                    className="absolute top-2 right-2 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white"
                    style={{ background: 'rgba(34,197,94,0.95)' }}
                  >
                    Nouveau
                  </span>
                )}

                {/* Icon */}
                <div className={`w-9 h-9 rounded-lg bg-gradient-to-br ${gradient} flex items-center justify-center mb-3 shadow-lg`}>
                  <Icon className="w-4 h-4 text-white" />
                </div>

                {/* Name */}
                <p className="text-sm font-semibold text-white mb-1 leading-tight line-clamp-2">
                  {svc.name}
                </p>

                {/* Description */}
                <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed mb-3">
                  {svc.description}
                </p>

                {/* Footer */}
                <div className="flex items-center justify-between mt-auto">
                  {showNew ? (
                    <span className="text-xs" style={{ color: '#4ade80' }}>
                      {relativeTime(svc.createdAt)}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500">
                      {svc.orderCount ? `${svc.orderCount} cmd` : ''}
                    </span>
                  )}
                  <span className="text-xs font-bold text-cyan-400">
                    {formatPrice(svc.price)} GNF
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Arrows */}
      <div className="flex items-center justify-end gap-2 mt-4">
        <button
          onClick={() => handleArrow(-1)}
          disabled={idx === 0}
          className="p-2 rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white transition-all disabled:opacity-30 disabled:cursor-not-allowed"
          aria-label="Précédent"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          onClick={() => handleArrow(1)}
          disabled={idx >= services.length - 1}
          className="p-2 rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white transition-all disabled:opacity-30 disabled:cursor-not-allowed"
          aria-label="Suivant"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

export default ServiceSlider;
