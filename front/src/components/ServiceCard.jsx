import { Smartphone, Key, Globe, Clock, Server, Shield, Wifi } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCurrency } from '../hooks/useCurrency';
import { localizeService } from '../utils/localizeService';

const ServiceCard = ({ service, onClick }) => {
  const { formatPrice } = useCurrency();
  const { t, i18n } = useTranslation();
  if (!service) return null;

  const lang     = i18n.language?.slice(0, 2) || 'fr';
  const category = service.category || service.type || 'default';

  const categoryLabels = {
    'IMEI':    'IMEI',
    'Credit':  t('nav.serviceCredit'),
    'Rental':  t('nav.serviceRental'),
    'Server':  t('nav.serviceServer'),
    'Remote':  'Remote',
    'default': 'Service',
  };

  const typeConfig = {
    'IMEI':    { color: 'from-cyan-500 to-blue-600',     icon: Smartphone, glow: '34,211,238',   badge: 'text-cyan-400 border-cyan-500/30 bg-cyan-500/10',         pill: 'bg-cyan-500 text-white' },
    'Credit':  { color: 'from-emerald-500 to-green-600', icon: Key,        glow: '16,185,129',   badge: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10', pill: 'bg-emerald-500 text-white' },
    'Rental':  { color: 'from-violet-500 to-purple-600', icon: Globe,      glow: '139,92,246',   badge: 'text-violet-400 border-violet-500/30 bg-violet-500/10',   pill: 'bg-violet-500 text-white' },
    'Server':  { color: 'from-orange-500 to-amber-500',  icon: Server,     glow: '249,115,22',   badge: 'text-orange-400 border-orange-500/30 bg-orange-500/10',   pill: 'bg-orange-500 text-white' },
    'Remote':  { color: 'from-indigo-500 to-cyan-600',   icon: Wifi,       glow: '99,102,241',   badge: 'text-indigo-400 border-indigo-500/30 bg-indigo-500/10',   pill: 'bg-indigo-500 text-white' },
    'default': { color: 'from-slate-500 to-slate-600',   icon: Shield,     glow: '100,116,139',  badge: 'text-slate-400 border-slate-500/30 bg-slate-500/10',      pill: 'bg-slate-600 text-white' },
  };

  const config       = typeConfig[category] || typeConfig.default;
  const Icon         = config.icon;
  const label        = categoryLabels[category] || 'Service';
  const { name: localName, description: localDesc } = localizeService(service, lang);
  const name         = localName || t('common.loading');
  const description  = localDesc || '';
  const price        = typeof service.price === 'number' ? service.price : 0;
  const deliveryTime = service.deliveryTime || '24h';
  const imageUrl     = service.imageUrl || null;

  return (
    <div
      onClick={onClick}
      className="group relative bg-[#080f1e] border border-white/[0.07] rounded-2xl overflow-hidden cursor-pointer hover:border-white/20 hover:bg-[#0b1525] transition-all duration-300 w-full h-full flex flex-col"
    >
      {/* ============ VERSION MOBILE ============ */}
      <div className="md:hidden flex flex-col h-full">
        {/* Full-width image with illumination at top */}
        <div className="relative w-full overflow-hidden rounded-t-2xl bg-[#060d1a]" style={{ aspectRatio: '16/9' }}>
          {/* Radial glow — category colour, emanates from behind the image */}
          <div
            className="absolute inset-0 opacity-70"
            style={{ background: `radial-gradient(ellipse at 50% 55%, rgba(${config.glow}, 0.55) 0%, rgba(${config.glow}, 0.12) 55%, transparent 75%)` }}
          />
          {/* Bottom fade so name reads cleanly below */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#080f1e] via-transparent to-transparent" style={{ opacity: 0.5 }} />

          {/* Fallback icon — visible when no image or image fails */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <Icon className="w-14 h-14 text-white opacity-40" />
          </div>

          {imageUrl && (
            <img
              src={imageUrl}
              alt={name}
              className="absolute inset-0 w-full h-full object-contain p-4"
              onError={e => { e.currentTarget.style.display = 'none'; }}
            />
          )}

          {/* Category badge */}
          <span className={`absolute top-2.5 left-2.5 text-xs font-semibold px-2.5 py-0.5 rounded-full border backdrop-blur-sm ${config.badge}`}>
            {label}
          </span>
        </div>

        {/* Name + price / delay row */}
        <div className="flex flex-col flex-1 px-3 pt-2.5 pb-3 gap-2">
          <h3 className="text-sm font-bold text-white leading-snug break-words">
            {name}
          </h3>
          <div className="flex items-center justify-between pt-2 border-t border-white/[0.06] mt-auto">
            <span className={`font-bold text-sm px-2.5 py-1 rounded-lg ${config.pill}`}>
              {formatPrice(price)}
            </span>
            <div className="flex items-center gap-1.5 text-slate-400">
              <Clock className="w-3.5 h-3.5" />
              <span className="text-xs font-medium">{deliveryTime}</span>
            </div>
          </div>
        </div>
      </div>

      {/* ============ VERSION DESKTOP ============ */}
      <div className="hidden md:flex flex-col h-full">
        {/* Main row: image left + text right */}
        <div className="flex gap-3.5 p-4 flex-1">
          {/* Image with glow behind it */}
          <div className="relative flex-shrink-0" style={{ width: 84, height: 84 }}>
            {/* Soft aura */}
            <div
              className="absolute rounded-2xl opacity-60 blur-2xl"
              style={{
                inset: '-12px',
                background: `radial-gradient(circle, rgba(${config.glow}, 0.65) 0%, transparent 70%)`,
              }}
            />
            {/* Image container */}
            <div className="relative w-full h-full rounded-xl overflow-hidden border border-white/10 bg-[#0d1b33] group-hover:border-white/20 transition-colors duration-300">
              {/* Fallback icon */}
              <div className={`absolute inset-0 flex items-center justify-center bg-gradient-to-br ${config.color} opacity-75`}>
                <Icon className="w-9 h-9 text-white" />
              </div>
              {imageUrl && (
                <img
                  src={imageUrl}
                  alt={name}
                  className="absolute inset-0 w-full h-full object-contain p-1.5"
                  onError={e => { e.currentTarget.style.display = 'none'; }}
                />
              )}
            </div>
          </div>

          {/* Text: name + description + category badge */}
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2 mb-1.5">
              <h3 className="text-sm font-bold text-white leading-snug break-words flex-1 group-hover:text-cyan-200 transition-colors duration-300">
                {name}
              </h3>
              <span className={`flex-shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full border ${config.badge}`}>
                {label}
              </span>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed break-words line-clamp-3">
              {description}
            </p>
          </div>
        </div>

        {/* Bottom bar: delivery ·····  price pill */}
        <div className="flex items-center px-4 py-2.5 border-t border-white/[0.05] gap-3 bg-white/[0.02]">
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <Clock className="w-3.5 h-3.5 text-slate-500" />
            <span className="text-xs font-semibold text-slate-400">{deliveryTime}</span>
          </div>
          <div className="flex-1 border-t border-dashed border-white/[0.1]" />
          <span className={`flex-shrink-0 font-bold text-sm px-3 py-1 rounded-lg ${config.pill}`}>
            {formatPrice(price)}
          </span>
        </div>
      </div>
    </div>
  );
};

export default ServiceCard;
