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
  const wrapRef         = useRef(null);
  const autoRef         = useRef(null);
  const resumeRef       = useRef(null);
  const pausedRef       = useRef(false);
  const touchStartX     = useRef(null);
  const [idx, setIdx]   = useState(0);
  const [cardW, setCardW] = useState(220);

  // Calculer la largeur de carte en fonction du conteneur
  useEffect(() => {
    if (!wrapRef.current) return;
    const compute = () => {
      const w = wrapRef.current.offsetWidth;
      // Mobile < 480 : 1 card visible + peek, Tablet : 2, Desktop : auto
      let size;
      if (w < 480)       size = Math.floor(w * 0.78);  // ~78% de la largeur
      else if (w < 768)  size = Math.floor(w * 0.46);  // ~2 cards
      else               size = 220;
      setCardW(size);
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, []);

  const gap = 16;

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
    const onVisibility = () => { pausedRef.current = document.hidden; };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const handleArrow = (dir) => {
    step(dir);
    scheduleResume(5000);
  };

  // Swipe tactile
  const handleTouchStart = (e) => {
    touchStartX.current = e.touches[0].clientX;
    scheduleResume(500); // pause courte au toucher
  };
  const handleTouchEnd = (e) => {
    if (touchStartX.current === null) return;
    const delta = touchStartX.current - e.changedTouches[0].clientX;
    if (Math.abs(delta) > 40) {
      step(delta > 0 ? 1 : -1);
      scheduleResume(4000);
    }
    touchStartX.current = null;
  };

  if (!services.length) return null;

  return (
    <div ref={wrapRef} className="relative w-full">
      {/* Track */}
      <div
        className="overflow-hidden"
        onMouseEnter={() => { pausedRef.current = true; }}
        onMouseLeave={() => { pausedRef.current = false; }}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div
          className="flex gap-4 transition-transform duration-500 ease-out"
          style={{ transform: `translateX(-${idx * (cardW + gap)}px)` }}
        >
          {services.map((svc, i) => {
            const Icon     = CATEGORY_ICONS[svc.category] || Smartphone;
            const gradient = CATEGORY_COLORS[svc.category] || 'from-cyan-500 to-violet-600';
            return (
              <Link
                key={svc._id || i}
                to={`/services?category=${svc.category?.toLowerCase()}`}
                className="relative flex-shrink-0 rounded-xl border border-white/10 bg-white/5 backdrop-blur-sm p-4 hover:border-cyan-500/40 hover:bg-white/8 transition-all duration-200 group"
                style={{ width: cardW }}
              >
                {showNew && (
                  <span
                    className="absolute top-2 right-2 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white"
                    style={{ background: 'rgba(34,197,94,0.95)' }}
                  >
                    Nouveau
                  </span>
                )}

                <div className={`w-9 h-9 rounded-lg bg-gradient-to-br ${gradient} flex items-center justify-center mb-3 shadow-lg`}>
                  <Icon className="w-4 h-4 text-white" />
                </div>

                <p className="text-sm font-semibold text-white mb-1 leading-tight line-clamp-2">
                  {svc.name}
                </p>

                <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed mb-3">
                  {svc.description}
                </p>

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

      {/* Flèches + points de navigation */}
      <div className="flex items-center justify-between mt-3">
        {/* Dots */}
        <div className="flex gap-1.5">
          {services.map((_, i) => (
            <button
              key={i}
              onClick={() => { setIdx(i); scheduleResume(5000); }}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                i === idx ? 'w-5 bg-cyan-400' : 'w-1.5 bg-white/20 hover:bg-white/40'
              }`}
              aria-label={`Slide ${i + 1}`}
            />
          ))}
        </div>

        {/* Flèches */}
        <div className="flex gap-2">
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
    </div>
  );
};

export default ServiceSlider;
