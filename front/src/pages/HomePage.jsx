// src/pages/HomePage.jsx
import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ChevronRight,
  ArrowRight,
  Sparkles,
  Play,
  Pause,
  Smartphone,
  CreditCard,
  Layers,
  Zap,
  Headphones,
  CheckCircle,
  Search,
  Clock,
  TrendingUp,
  Users,
  Award,
} from 'lucide-react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import BackgroundSignal from '../components/BackgroundSignal';
import WorldCoverageMap from '../components/WorldCoverageMap';
import ServiceSlider from '../components/ServiceSlider';
import serviceService, { getPopularServices } from '../services/serviceService';

/* ─── Slider images ──────────────────────────────────────────────── */
const sliderImages = [
  {
    url: 'https://images.unsplash.com/photo-1592899677977-9c10ca588bbd?ixlib=rb-4.0.3&auto=format&fit=crop&w=1920&q=80',
    title: 'Déblocage iPhone',
    subtitle: 'iCloud, MDM, Mot de passe oublié',
  },
  {
    url: 'https://images.unsplash.com/photo-1610792516307-ea5acd9c3b00?ixlib=rb-4.0.3&auto=format&fit=crop&w=1920&q=80',
    title: 'Déblocage Android',
    subtitle: 'FRP, Écran verrouillé, Compte Google',
  },
  {
    url: 'https://tse1.mm.bing.net/th/id/OIP.NFC5ehHf0qaiEdfVp6XwygAAAA?r=0&rs=1&pid=ImgDetMain&o=7&rm=3',
    title: 'Solutions MDM',
    subtitle: 'Déblocage entreprise et institutionnel',
  },
  {
    url: 'https://images.unsplash.com/photo-1585060544812-6b45742d762f?ixlib=rb-4.0.3&auto=format&fit=crop&w=1920&q=80',
    title: 'Support 24/7',
    subtitle: "Assistance en direct toute l'année",
  },
];

/* ─── Category cards (mobile hero fan + category section) ───────── */
const categories = [
  {
    key: 'imei',
    icon: Smartphone,
    title: 'Service IMEI / SN',
    text: "Déblocage réseau, iCloud, FRP et services logiciels à partir de l'IMEI ou du numéro de série.",
    glow: 'group-hover:shadow-[0_0_30px_-5px_rgba(34,211,238,0.4)]',
    badge: 'Service phare',
    gradient: 'from-cyan-500 to-blue-600',
  },
  {
    key: 'server',
    icon: CreditCard,
    title: 'Licences & Crédits',
    text: "Crédits serveur et licences pour vos outils de service : Unlock Tool, Chimera, Phoenix et d'autres.",
    glow: 'group-hover:shadow-[0_0_30px_-5px_rgba(139,92,246,0.4)]',
    badge: 'Populaire',
    gradient: 'from-violet-500 to-purple-600',
  },
  {
    key: 'rental',
    icon: Layers,
    title: "Location d'outils",
    text: "Louez un outil pour quelques heures ou plusieurs jours, sans acheter de licence complète.",
    glow: 'group-hover:shadow-[0_0_30px_-5px_rgba(34,211,238,0.4)]',
    badge: 'Flexible',
    gradient: 'from-teal-500 to-cyan-600',
  },
  {
    key: 'credit',
    icon: Headphones,
    title: 'Support 24/7',
    text: 'Notre équipe est disponible en permanence pour vous accompagner dans toutes vos démarches.',
    glow: 'group-hover:shadow-[0_0_30px_-5px_rgba(139,92,246,0.4)]',
    badge: 'Premium',
    gradient: 'from-amber-500 to-orange-600',
  },
];

const stats = [
  { value: '10 000+', label: 'Déblocages réalisés', icon: TrendingUp },
  { value: '99.8%',  label: 'Taux de réussite',    icon: Award },
  { value: '24/7',   label: 'Support disponible',  icon: Clock },
  { value: '150+',   label: 'Opérateurs couverts', icon: Users },
];

const steps = [
  {
    num: '01', icon: Search,
    title: 'Choisissez votre service',
    text: 'Parcourez notre catalogue et sélectionnez le service adapté à votre appareil et opérateur.',
  },
  {
    num: '02', icon: CreditCard,
    title: 'Payez en toute sécurité',
    text: "Rechargez votre solde et passez commande. Votre paiement est protégé et remboursé en cas d'échec.",
  },
  {
    num: '03', icon: CheckCircle,
    title: 'Recevez votre résultat',
    text: 'Le code ou la confirmation arrive directement sur votre tableau de bord dès que le traitement est terminé.',
  },
];

/* ─── Mobile hero fan card ───────────────────────────────────────── */
const FanCard = ({ item, position }) => {
  const isCenter = position === 0;
  const isLeft   = position === -1;

  const style = isCenter
    ? { background: '#f8fafc', color: '#0f172a', zIndex: 2, width: 140 }
    : {
        background: 'rgba(15,23,42,0.85)',
        border: '1px solid rgba(255,255,255,0.1)',
        zIndex: 1,
        width: 128,
        transform: `rotate(${isLeft ? -8 : 8}deg) translateY(26px)`,
      };

  const Icon = item.icon;

  return (
    <div
      className="absolute flex flex-col rounded-xl p-3 shadow-xl"
      style={{ ...style, top: 0, ...( isLeft ? { left: '5%' } : isCenter ? { left: '50%', transform: 'translateX(-50%)' } : { right: '5%' }) }}
    >
      <div
        className={`w-7 h-7 rounded-lg bg-gradient-to-br ${item.gradient} flex items-center justify-center mb-2 flex-shrink-0`}
      >
        <Icon className="w-3.5 h-3.5 text-white" />
      </div>
      <p className={`text-xs font-bold leading-tight mb-1 ${isCenter ? 'text-slate-800' : 'text-white'}`}>
        {item.title}
      </p>
      <p className={`text-[10px] leading-snug mb-2 ${isCenter ? 'text-slate-500' : 'text-slate-400'}`}>
        {item.text.slice(0, 55)}…
      </p>
      <div
        className="mt-auto rounded-md px-2 py-0.5 text-[9px] font-bold text-center"
        style={
          isCenter
            ? { background: 'rgba(22,163,74,0.12)', color: '#15803d' }
            : { background: 'rgba(96,165,250,0.15)', color: '#60a5fa' }
        }
      >
        {item.badge}
      </div>
    </div>
  );
};

/* ─── Component ─────────────────────────────────────────────────── */
const HomePage = () => {
  const navigate          = useNavigate();
  const [current, setCurrent]         = useState(0);
  const [isAutoPlay, setIsAutoPlay]   = useState(true);
  const [mousePosition, setMousePosition] = useState({ x: 0, y: 0 });
  const [fanIdx, setFanIdx]           = useState(0);
  const [popularServices, setPopularServices]   = useState([]);
  const [newServices, setNewServices] = useState([]);

  /* Desktop hero slider */
  useEffect(() => {
    if (!isAutoPlay) return;
    const id = setInterval(() => setCurrent((p) => (p + 1) % sliderImages.length), 5000);
    return () => clearInterval(id);
  }, [isAutoPlay]);

  /* Parallax */
  useEffect(() => {
    const onMove = (e) => setMousePosition({
      x: (e.clientX / window.innerWidth  - 0.5) * 20,
      y: (e.clientY / window.innerHeight - 0.5) * 20,
    });
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, []);

  /* Mobile fan rotation */
  useEffect(() => {
    const id = setInterval(() => setFanIdx((p) => (p + 1) % categories.length), 3000);
    return () => clearInterval(id);
  }, []);

  /* Popular & new services */
  useEffect(() => {
    getPopularServices()
      .then((res) => {
        const list = res?.data?.services || [];
        setPopularServices(list);
      })
      .catch(() => {});

    serviceService
      .getServices({ limit: 1000 })
      .then((res) => {
        const list = (res?.data?.services || res?.data || [])
          .slice()
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
          .slice(0, 20);
        setNewServices(list);
      })
      .catch(() => {});
  }, []);

  const nextSlide = () => setCurrent((p) => (p + 1) % sliderImages.length);
  const prevSlide = () => setCurrent((p) => (p - 1 + sliderImages.length) % sliderImages.length);

  /* Fan helper: pick 3 cards around fanIdx */
  const fanItems = [
    categories[(fanIdx - 1 + categories.length) % categories.length],
    categories[fanIdx],
    categories[(fanIdx + 1) % categories.length],
  ];

  return (
    <div className="relative isolate w-full min-h-screen bg-[#070b1a]">
      <BackgroundSignal intensity={1.5} />
      <Header />

      <main className="w-full overflow-x-hidden">

        {/* ═══════════════════════════════════════════════
            HERO — desktop (hidden on mobile ≤768px)
        ══════════════════════════════════════════════════ */}
        <section className="hidden md:flex relative w-full h-screen min-h-[640px] items-center overflow-hidden">
          {/* Slider images */}
          <div className="absolute inset-0 w-full h-full">
            {sliderImages.map((img, idx) => (
              <div
                key={idx}
                className="absolute inset-0 w-full h-full transition-all duration-1000 ease-out"
                style={{
                  opacity: current === idx ? 1 : 0,
                  transform: current === idx
                    ? `translate(${mousePosition.x}px, ${mousePosition.y}px) scale(1.08)`
                    : 'scale(1)',
                }}
              >
                <img src={img.url} alt={img.title} className="w-full h-full object-cover" />
              </div>
            ))}
            <div className="absolute inset-0 bg-gradient-to-r from-[#070b1a]/97 via-[#070b1a]/80 to-[#070b1a]/40" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#070b1a] via-transparent to-transparent" />
          </div>

          {/* Orbs */}
          <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-1/4 right-1/3 w-80 h-80 bg-violet-600/10 rounded-full blur-3xl pointer-events-none" />

          {/* Content */}
          <div className="relative z-10 w-full px-4 sm:px-6 lg:px-12 xl:px-20">
            <div className="max-w-2xl">
              {/* Badge */}
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/10 text-cyan-400 text-xs font-medium border border-cyan-500/20 mb-6">
                <Zap className="w-3.5 h-3.5" />
                <span>⚡ Résultats en moins de 24h</span>
              </div>

              {/* Title */}
              <h1 className="text-5xl sm:text-6xl md:text-7xl font-black tracking-tight text-white mb-4 leading-none">
                {sliderImages[current].title.split(' ').map((word, i) =>
                  i === 0 ? (
                    <span key={i} className="bg-gradient-to-r from-cyan-400 to-violet-500 bg-clip-text text-transparent">
                      {word}{' '}
                    </span>
                  ) : (
                    <span key={i}>{word} </span>
                  )
                )}
              </h1>
              <p className="text-lg sm:text-xl text-slate-300 mb-8 max-w-xl">{sliderImages[current].subtitle}</p>

              {/* CTAs */}
              <div className="flex flex-wrap gap-4 mb-8">
                <button
                  onClick={() => navigate('/services')}
                  className="inline-flex items-center gap-2 px-8 py-4 rounded-2xl bg-gradient-to-r from-cyan-500 to-violet-600 text-white font-bold text-lg hover:from-cyan-400 hover:to-violet-500 transition-all duration-300 shadow-[0_0_30px_-5px_rgba(34,211,238,0.5)] hover:shadow-[0_0_40px_-5px_rgba(34,211,238,0.7)] hover:scale-105"
                >
                  Découvrir nos services
                  <ArrowRight className="w-5 h-5" />
                </button>
                <button
                  onClick={() => navigate('/register')}
                  className="inline-flex items-center gap-2 px-8 py-4 rounded-2xl border border-white/20 bg-white/5 backdrop-blur-sm text-white font-bold text-lg hover:bg-white/10 hover:border-white/30 transition-all duration-300"
                >
                  Créer un compte
                </button>
              </div>

              {/* World coverage map */}
              <div className="max-w-lg">
                <WorldCoverageMap />
              </div>
            </div>
          </div>

          {/* Slider controls */}
          <div className="absolute bottom-8 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3">
            <button onClick={prevSlide} className="p-2.5 rounded-full bg-white/5 backdrop-blur-sm border border-white/10 text-white hover:bg-white/15 hover:border-cyan-500/40 transition-all" aria-label="Précédent">
              <ChevronRight className="w-5 h-5 rotate-180" />
            </button>
            <div className="flex gap-2">
              {sliderImages.map((_, i) => (
                <button key={i} onClick={() => setCurrent(i)} className={`h-1.5 rounded-full transition-all duration-300 ${current === i ? 'w-8 bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.8)]' : 'w-2 bg-white/30 hover:bg-white/60'}`} aria-label={`Slide ${i + 1}`} />
              ))}
            </div>
            <button onClick={nextSlide} className="p-2.5 rounded-full bg-white/5 backdrop-blur-sm border border-white/10 text-white hover:bg-white/15 hover:border-cyan-500/40 transition-all" aria-label="Suivant">
              <ChevronRight className="w-5 h-5" />
            </button>
            <button onClick={() => setIsAutoPlay(!isAutoPlay)} className="p-2.5 rounded-full bg-white/5 backdrop-blur-sm border border-white/10 text-white hover:bg-white/15 transition-all ml-2" aria-label={isAutoPlay ? 'Pause' : 'Lecture'}>
              {isAutoPlay ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>
          </div>
        </section>

        {/* ═══════════════════════════════════════════════
            HERO — mobile (≤ 768px only)
        ══════════════════════════════════════════════════ */}
        <section
          className="md:hidden relative mx-4 mt-4 mb-2 overflow-hidden"
          style={{
            borderRadius: 20,
            padding: '24px 16px 28px',
            background: 'linear-gradient(180deg, #0b1a3a, #071126 60%, #060b18)',
            border: '1px solid rgba(96,165,250,0.15)',
          }}
        >
          {/* Radial gradient overlay */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: 'radial-gradient(ellipse 90% 55% at 50% 0%, rgba(59,130,246,0.28), transparent 70%)',
            }}
          />

          {/* Fan of 3 cards */}
          <div className="relative h-[210px] mb-5">
            {fanItems.map((item, i) => (
              <FanCard key={item.key} item={item} position={i - 1} />
            ))}
          </div>

          {/* Title */}
          <h1 className="text-[30px] font-black text-white leading-tight mb-2 relative z-10" style={{ textAlign: 'left' }}>
            Débloquez votre{' '}
            <span className="bg-gradient-to-r from-amber-400 to-yellow-300 bg-clip-text text-transparent">
              mobile
            </span>
          </h1>
          <p className="text-sm text-slate-300 mb-6 relative z-10">
            Service professionnel, rapide et sécurisé.
          </p>

          {/* Primary button — full width, gold */}
          <button
            onClick={() => navigate('/services')}
            className="relative z-10 w-full font-bold text-slate-900 transition-all hover:opacity-90"
            style={{
              background: 'linear-gradient(90deg, #f59e0b, #fcd34d)',
              borderRadius: 14,
              padding: 16,
              fontSize: 16,
            }}
          >
            Découvrir nos services
          </button>

          {/* Secondary button — blue link */}
          <div className="relative z-10 mt-3 text-center">
            <button
              onClick={() => navigate('/services')}
              className="text-sm font-medium underline"
              style={{ color: '#60a5fa' }}
            >
              Voir les services
            </button>
          </div>
        </section>

        {/* ═══════════════════════════════════════════════
            STATS
        ══════════════════════════════════════════════════ */}
        <section className="w-full px-4 sm:px-6 lg:px-12 py-16">
          <div className="mx-auto max-w-6xl">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {stats.map(({ value, label, icon: Icon }) => (
                <div
                  key={label}
                  className="bg-white/5 backdrop-blur-xl border border-white/10 rounded-2xl p-6 text-center hover:border-cyan-500/30 transition-all duration-300"
                >
                  <div className="flex justify-center mb-3">
                    <div className="p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/20">
                      <Icon className="w-5 h-5 text-cyan-400" />
                    </div>
                  </div>
                  <div className="text-2xl sm:text-3xl font-black text-white mb-1">{value}</div>
                  <div className="text-sm text-slate-400">{label}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ═══════════════════════════════════════════════
            CATÉGORIES
        ══════════════════════════════════════════════════ */}
        <section className="w-full px-4 sm:px-6 lg:px-12 py-16">
          <div className="mx-auto max-w-6xl">
            <div className="mb-12 flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-violet-500/10 text-violet-400 text-xs font-medium border border-violet-500/20 mb-3">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Nos services</span>
                </div>
                <h2 className="text-3xl sm:text-4xl font-black text-white tracking-tight">
                  Tout ce dont vous avez besoin
                </h2>
                <p className="mt-2 max-w-xl text-slate-400">
                  Choisissez le type de service adapté à votre situation.
                </p>
              </div>
              <Link
                to="/services"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-white/10 bg-white/5 text-sm font-semibold text-slate-300 hover:bg-white/10 hover:text-white hover:border-white/20 transition-all duration-200"
              >
                Voir tous les services
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {categories.map(({ key, icon: Icon, title, text, glow, badge, gradient }) => (
                <Link
                  key={key}
                  to={`/services?category=${key}`}
                  className={`group relative bg-white/5 backdrop-blur-xl border border-white/10 rounded-2xl p-6 hover:border-cyan-500/40 hover:bg-white/8 transition-all duration-300 cursor-pointer ${glow}`}
                >
                  <span className="absolute top-4 right-4 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 text-[10px] font-semibold border border-cyan-500/20">
                    {badge}
                  </span>
                  <div className={`mb-4 w-11 h-11 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center shadow-[0_0_20px_-4px_rgba(34,211,238,0.5)]`}>
                    <Icon className="w-5 h-5 text-white" />
                  </div>
                  <h3 className="mb-2 text-base font-bold text-white">{title}</h3>
                  <p className="text-sm text-slate-400 leading-relaxed">{text}</p>
                  <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-cyan-400 group-hover:text-cyan-300 transition-colors">
                    Explorer
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* ═══════════════════════════════════════════════
            SERVICES LES PLUS COMMANDÉS
        ══════════════════════════════════════════════════ */}
        {popularServices.length > 0 && (
          <section className="w-full px-4 sm:px-6 lg:px-12 py-12">
            <div className="mx-auto max-w-6xl">
              <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/10 text-cyan-400 text-xs font-medium border border-cyan-500/20 mb-2">
                    <TrendingUp className="w-3.5 h-3.5" />
                    <span>Top services</span>
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                    Services les plus commandés
                  </h2>
                  <p className="mt-1 text-slate-400 text-sm">
                    Les services préférés de nos clients
                  </p>
                </div>
                <Link
                  to="/services"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-cyan-400 hover:text-cyan-300 transition-colors"
                >
                  Voir tout <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
              <ServiceSlider services={popularServices} intervalMs={3000} showNew={false} />
            </div>
          </section>
        )}

        {/* ═══════════════════════════════════════════════
            SERVICES NOUVELLEMENT AJOUTÉS
        ══════════════════════════════════════════════════ */}
        {newServices.length > 0 && (
          <section className="w-full px-4 sm:px-6 lg:px-12 py-12">
            <div className="mx-auto max-w-6xl">
              <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-green-500/10 text-green-400 text-xs font-medium border border-green-500/20 mb-2">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Nouveautés</span>
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                    Services nouvellement ajoutés
                  </h2>
                  <p className="mt-1 text-slate-400 text-sm">
                    Les derniers services disponibles sur la plateforme
                  </p>
                </div>
                <Link
                  to="/services"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-green-400 hover:text-green-300 transition-colors"
                >
                  Voir tout <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
              <ServiceSlider services={newServices} intervalMs={3500} showNew={true} />
            </div>
          </section>
        )}

        {/* ═══════════════════════════════════════════════
            COMMENT ÇA MARCHE
        ══════════════════════════════════════════════════ */}
        <section className="w-full px-4 sm:px-6 lg:px-12 py-16">
          <div className="mx-auto max-w-6xl">
            <div className="text-center mb-12">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/10 text-cyan-400 text-xs font-medium border border-cyan-500/20 mb-3">
                <Zap className="w-3.5 h-3.5" />
                <span>Simple & rapide</span>
              </div>
              <h2 className="text-3xl sm:text-4xl font-black text-white tracking-tight">
                Comment ça marche ?
              </h2>
              <p className="mt-3 text-slate-400 max-w-xl mx-auto">
                Trois étapes suffisent pour obtenir votre résultat.
              </p>
            </div>

            <div className="grid gap-6 md:grid-cols-3 relative">
              <div className="hidden md:block absolute top-10 left-[calc(16.66%+2rem)] right-[calc(16.66%+2rem)] h-px bg-gradient-to-r from-cyan-500/50 via-violet-500/50 to-cyan-500/50" />
              {steps.map(({ num, icon: Icon, title, text }) => (
                <div key={num} className="relative text-center">
                  <div className="relative inline-flex flex-col items-center mb-5">
                    <div className="w-20 h-20 rounded-2xl bg-white/5 backdrop-blur-xl border border-white/10 flex items-center justify-center mb-2 hover:border-cyan-500/40 transition-all group">
                      <Icon className="w-8 h-8 text-cyan-400" />
                    </div>
                    <span className="text-xs font-black text-slate-600 tracking-widest">{num}</span>
                  </div>
                  <h3 className="text-lg font-bold text-white mb-2">{title}</h3>
                  <p className="text-sm text-slate-400 leading-relaxed max-w-xs mx-auto">{text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ═══════════════════════════════════════════════
            CTA FINALE
        ══════════════════════════════════════════════════ */}
        <section className="w-full px-4 sm:px-6 lg:px-12 py-16">
          <div className="mx-auto max-w-4xl">
            <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 border border-white/10 p-10 sm:p-14 text-center">
              <div className="absolute -top-20 -left-20 w-64 h-64 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />
              <div className="absolute -bottom-20 -right-20 w-64 h-64 bg-violet-600/10 rounded-full blur-3xl pointer-events-none" />
              <div className="relative z-10">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/10 text-cyan-400 text-xs font-medium border border-cyan-500/20 mb-5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Rejoignez 10 000+ clients</span>
                </div>
                <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-white mb-4 tracking-tight">
                  Prêt à{' '}
                  <span className="bg-gradient-to-r from-cyan-400 to-violet-500 bg-clip-text text-transparent">
                    débloquer
                  </span>{' '}
                  votre appareil ?
                </h2>
                <p className="text-lg text-slate-400 mb-8 max-w-xl mx-auto">
                  Résultats garantis ou remboursés. Création de compte gratuite et immédiate.
                </p>
                <div className="flex flex-wrap gap-4 justify-center">
                  <button
                    onClick={() => navigate('/register')}
                    className="inline-flex items-center gap-2 px-8 py-4 rounded-2xl bg-gradient-to-r from-cyan-500 to-violet-600 text-white font-bold text-lg hover:from-cyan-400 hover:to-violet-500 transition-all duration-300 shadow-[0_0_30px_-5px_rgba(34,211,238,0.5)] hover:shadow-[0_0_40px_-5px_rgba(34,211,238,0.7)] hover:scale-105"
                  >
                    Commencer maintenant
                    <ArrowRight className="w-5 h-5" />
                  </button>
                  <button
                    onClick={() => navigate('/contact')}
                    className="inline-flex items-center gap-2 px-8 py-4 rounded-2xl border border-white/15 bg-white/5 text-white font-bold text-lg hover:bg-white/10 hover:border-white/25 transition-all duration-300"
                  >
                    Nous contacter
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

      </main>

      <Footer />
    </div>
  );
};

export default HomePage;
