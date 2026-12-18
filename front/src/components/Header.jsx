// src/components/Header.jsx
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Cpu,
  Smartphone,
  CreditCard,
  Layers,
  ChevronDown,
  Moon,
  Sun,
  User,
  UserPlus,
  LogOut,
  LayoutDashboard,
  Menu,
  X,
  Check,
  Wallet,
  ShoppingBag,
  Ticket,
  Home,
  CirclePlay,
  MessagesSquare,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useAuth from '../hooks/useAuth';
import { useCurrency } from '../hooks/useCurrency';
import { useSystem } from '../context/SystemContext';
import NotificationBell from './NotificationBell';
import { getPopularServices } from '../services/serviceService';

/* ------------------------------------------------------------------ */
/* Données                                                             */
/* ------------------------------------------------------------------ */

// Les labels sont des clés i18n — utilisés avec t(cat.labelKey) dans le JSX
const CATEGORIES = [
  { key: 'imei',   labelKey: 'nav.serviceImei',   icon: Smartphone },
  { key: 'server', labelKey: 'nav.serviceServer',  icon: CreditCard },
  { key: 'rental', labelKey: 'nav.serviceRental',  icon: Layers },
  { key: 'credit', labelKey: 'nav.serviceCredit',  icon: CreditCard },
];

const LANGUAGES = [
  { code: 'fr', label: 'Français' },
  { code: 'en', label: 'English' },
];

/* ------------------------------------------------------------------ */
/* Styles réutilisables                                                */
/* ------------------------------------------------------------------ */

const pillBase =
  'inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-medium transition-all duration-200 whitespace-nowrap';
const pillIdle =
  'text-slate-400 hover:bg-white/8 hover:text-white';
const pillActive =
  'bg-gradient-to-r from-cyan-500/20 to-violet-500/20 text-cyan-300 ring-1 ring-cyan-500/40 shadow-[0_0_20px_-4px_rgba(34,211,238,0.6)]';

const iconBtn =
  'grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white';

const panel =
  'absolute right-0 top-full z-50 mt-2 w-52 rounded-xl border border-white/10 bg-slate-900/95 backdrop-blur-xl p-1.5 shadow-xl shadow-black/40';

const panelItem =
  'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-200 transition-colors hover:bg-white/10 hover:text-white';

/* ------------------------------------------------------------------ */
/* Petits composants                                                   */
/* ------------------------------------------------------------------ */

// Drapeau de la Guinée dessiné en CSS (les emojis drapeaux ne s'affichent pas sous Windows)
const GuineaFlag = () => (
  <span className="flex h-4 w-6 overflow-hidden rounded-[3px] ring-1 ring-black/10">
    <i className="flex-1 bg-red-600" />
    <i className="flex-1 bg-yellow-400" />
    <i className="flex-1 bg-green-600" />
  </span>
);

const EnglishBadge = () => (
  <span className="grid h-4 w-6 place-items-center rounded-[3px] bg-blue-700 text-[8px] font-bold text-white ring-1 ring-black/10">
    EN
  </span>
);

const LangFlag = ({ code }) => (code === 'fr' ? <GuineaFlag /> : <EnglishBadge />);

/* ------------------------------------------------------------------ */
/* Ticker de produits populaires                                       */
/* ------------------------------------------------------------------ */

const fmtPrice = (p) =>
  new Intl.NumberFormat('fr-FR', { style: 'decimal', maximumFractionDigits: 0 }).format(p);

const DOT = (
  <span className="inline-block w-1 h-1 rounded-full bg-cyan-500/50 flex-shrink-0 mx-1" />
);

const ProductTicker = () => {
  const [items, setItems] = useState([]);

  useEffect(() => {
    getPopularServices()
      .then((res) => setItems(res?.data?.services || []))
      .catch(() => {});
  }, []);

  if (!items.length) return null;

  // Dupliquer pour boucle CSS seamless (translateX(-50%))
  const doubled = [...items, ...items];

  return (
    <div className="overflow-hidden border-t border-white/[0.06] bg-black/30 py-1">
      <div
        className="flex items-center whitespace-nowrap"
        style={{ animation: 'ticker 28s linear infinite', width: 'max-content' }}
      >
        {doubled.map((svc, i) => (
          <Link
            key={i}
            to={`/services?serviceId=${svc._id}`}
            className="inline-flex items-center gap-1.5 px-4 text-[11px] text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            {DOT}
            <span className="font-medium text-slate-300 hover:text-cyan-300 transition-colors">{svc.name}</span>
            <span className="text-cyan-500/80 font-mono font-semibold">{fmtPrice(svc.price)} GNF</span>
          </Link>
        ))}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Header                                                              */
/* ------------------------------------------------------------------ */

const Header = () => {
  const { isAuthenticated, user, logout } = useAuth();
  const { t, i18n } = useTranslation();
  const { formatBalance, currency } = useCurrency();
  const { forumEnabled, tutorialsEnabled } = useSystem();
  const lang = i18n.language?.slice(0, 2) || 'fr';
  const navigate = useNavigate();
  const location = useLocation();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState(null); // 'lang' | 'more' | null
  const wrapRef = useRef(null);

  const [dark, setDark] = useState(() => {
    try {
      const saved = localStorage.getItem('theme');
      if (saved) return saved === 'dark';
    } catch {
      /* ignore */
    }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });
  const isAdmin = user?.role === 'admin';
  const dashboardPath = isAdmin ? '/admin/dashboard' : '/client/dashboard';
  const activeCategory = new URLSearchParams(location.search).get('category');
  const onServices = location.pathname.startsWith('/services');

  // Thème clair/sombre (nécessite darkMode: 'class' dans tailwind.config)
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('theme', dark ? 'dark' : 'light');
    } catch {
      /* ignore */
    }
  }, [dark]);

  // document.documentElement.lang est déjà mis à jour par le listener languageChanged dans i18n.js

  // Fermer les menus au changement de page
  useEffect(() => {
    setOpenMenu(null);
    setMobileOpen(false);
  }, [location.pathname, location.search]);

  // Fermer les menus au clic extérieur ou Échap
  useEffect(() => {
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpenMenu(null);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setMobileOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  // Bloquer le scroll quand le menu mobile est ouvert (iOS fix)
  const scrollYRef = useRef(0);
  useEffect(() => {
    if (mobileOpen) {
      scrollYRef.current = window.scrollY;
      document.body.style.position = 'fixed';
      document.body.style.top = `-${scrollYRef.current}px`;
      document.body.style.width = '100%';
    } else {
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.width = '';
      window.scrollTo(0, scrollYRef.current);
    }
    return () => {
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.width = '';
    };
  }, [mobileOpen]);

  const handleLogout = () => {
    setMobileOpen(false);
    logout();
    navigate('/');
  };

  const toggleMenu = (name) => setOpenMenu((cur) => (cur === name ? null : name));

  const isCategoryActive = (key) => onServices && activeCategory === key;

  return (
    <header className="sticky top-0 z-50 w-full px-3 pt-3">
      <div
        ref={wrapRef}
        className={`relative mx-auto flex w-full max-w-[1600px] items-center justify-between gap-2 rounded-2xl border border-white/10 px-3 py-2 shadow-lg backdrop-blur-xl transition-colors duration-500 ${dark ? 'bg-black/[0.92] shadow-black/60 border-white/[0.045]' : 'bg-slate-950/80 shadow-black/40'}`}
      >
        {/* Fine ligne lumineuse en bas de la barre */}
        <span className="pointer-events-none absolute inset-x-10 -bottom-px h-px bg-gradient-to-r from-transparent via-cyan-400/70 to-transparent" />

        {/* ---------- Logo ---------- */}
        <Link to="/" className="flex shrink-0 items-center gap-2.5" aria-label="MobileUnlockStore, accueil">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 via-blue-500 to-violet-600 text-white shadow-[0_0_20px_-2px_rgba(56,189,248,0.7)]">
            <Cpu className="h-5 w-5" />
          </span>
          <span className="text-lg font-bold tracking-tight text-white">
            GSM<span className="bg-gradient-to-r from-cyan-400 to-violet-500 bg-clip-text text-transparent">Facile</span>
          </span>
        </Link>

        {/* ---------- Navigation desktop : catégories ----------
            À partir de 1280 px (en dessous : hamburger). Sans icônes jusqu'à 1399 px, ou jusqu'à 1535 px et
            plus serré quand l'onglet Forum s'ajoute : sinon les derniers onglets passent sous les boutons de droite. */}
        <nav
          className={`hidden min-w-0 items-center gap-1 xl:flex ${forumEnabled ? 'max-2xl:[&>a]:px-2 max-2xl:[&_svg]:hidden' : 'max-[1399px]:[&_svg]:hidden'}`}
          aria-label="Catégories de services"
        >
          {/* Accueil */}
          <Link
            to="/"
            className={`${pillBase} ${location.pathname === '/' ? pillActive : pillIdle}`}
          >
            <Home className="h-4 w-4 flex-shrink-0 text-cyan-500" />
            <span className="hidden lg:inline">{t('nav.home')}</span>
          </Link>

          {!isAdmin &&
            CATEGORIES.map(({ key, labelKey, icon: Icon }) => (
              <Link
                key={key}
                to={`/services?category=${key}`}
                title={t(labelKey)}
                aria-label={t(labelKey)}
                className={`${pillBase} ${isCategoryActive(key) ? pillActive : pillIdle}`}
              >
                <Icon className="h-4 w-4 flex-shrink-0 text-cyan-500 dark:text-cyan-400" />
                <span className="hidden lg:inline">{t(labelKey)}</span>
              </Link>
            ))}

          {/* Tutoriels — visible uniquement si activé par l'admin */}
          {tutorialsEnabled && (
            <Link
              to="/tutorials"
              className={`${pillBase} ${location.pathname === '/tutorials' ? pillActive : pillIdle}`}
            >
              <CirclePlay className="h-4 w-4 flex-shrink-0 text-cyan-500 dark:text-cyan-400" />
              <span className="hidden lg:inline">{t('nav.tutorials')}</span>
            </Link>
          )}

          {/* Forum — visible uniquement si activé par l'admin */}
          {forumEnabled && (
            <Link
              to="/forum"
              title={t('nav.forum')}
              aria-label={t('nav.forum')}
              className={`${pillBase} ${location.pathname.startsWith('/forum') ? pillActive : pillIdle}`}
            >
              <MessagesSquare className="h-4 w-4 flex-shrink-0 text-cyan-500 dark:text-cyan-400" />
              <span className="hidden lg:inline">{t('nav.forum')}</span>
            </Link>
          )}

        </nav>

        {/* ---------- Actions desktop (droite) ---------- */}
        <div className="hidden items-center gap-2 xl:flex">
          {/* Langue */}
          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu('lang')}
              aria-haspopup="menu"
              aria-expanded={openMenu === 'lang'}
              aria-label={t('nav.chooseLanguage')}
              className="flex h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white/60 px-2.5 text-[13px] font-semibold uppercase text-slate-700 transition-colors hover:bg-slate-900/5 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10"
            >
              <LangFlag code={lang} />
              {lang}
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${openMenu === 'lang' ? 'rotate-180' : ''}`}
              />
            </button>
            {openMenu === 'lang' && (
              <div className={`${panel} w-44`} role="menu">
                {LANGUAGES.map(({ code, label }) => (
                  <button
                    key={code}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      i18n.changeLanguage(code);
                      setOpenMenu(null);
                    }}
                    className={panelItem}
                  >
                    <LangFlag code={code} />
                    <span className="flex-1 text-left">{label}</span>
                    {lang === code && <Check className="h-4 w-4 text-cyan-500" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Thème */}
          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            className={iconBtn}
            aria-label={dark ? t('nav.lightMode') : t('nav.darkMode')}
            title={dark ? t('nav.lightMode') : t('nav.darkMode')}
          >
            {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
          </button>

          {/* Devise */}
          <span
            className="flex h-9 items-center rounded-xl border border-white/10 bg-white/5 px-3 font-mono text-xs font-semibold tracking-wider text-slate-200"
            title="Devise d'affichage"
          >
            {currency}
          </span>

          <span className="mx-1 h-6 w-px bg-slate-200 dark:bg-white/10" aria-hidden="true" />

          {/* Auth */}
          {isAuthenticated ? (
            <>
              <NotificationBell />

              {/* Chip user compact avec dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => toggleMenu('user')}
                  aria-haspopup="menu"
                  aria-expanded={openMenu === 'user'}
                  className="flex h-9 items-center gap-2 rounded-xl border border-white/10 bg-white/5 pl-1.5 pr-2.5 transition-colors hover:bg-white/10"
                >
                  <span className="grid h-6 w-6 place-items-center rounded-lg bg-gradient-to-br from-cyan-400 via-blue-500 to-violet-600 text-[11px] font-bold text-white flex-shrink-0">
                    {(user?.name || user?.email || 'U').charAt(0).toUpperCase()}
                  </span>
                  <span className="max-w-[90px] truncate text-[13px] font-medium text-slate-200 hidden lg:block">
                    {user?.name || user?.email?.split('@')[0] || 'Mon compte'}
                  </span>
                  <ChevronDown className={`h-3.5 w-3.5 text-slate-400 flex-shrink-0 transition-transform ${openMenu === 'user' ? 'rotate-180' : ''}`} />
                </button>
                {openMenu === 'user' && (
                  <div className={panel} role="menu">
                    <Link to={dashboardPath} role="menuitem" className={panelItem} onClick={() => setOpenMenu(null)}>
                      <LayoutDashboard className="h-4 w-4 text-cyan-500" />
                      {t('nav.dashboard')}
                    </Link>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleLogout}
                      className={`${panelItem} text-red-400 hover:text-red-300`}
                    >
                      <LogOut className="h-4 w-4" />
                      {t('nav.logout')}
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="flex h-9 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-white/10"
              >
                <User className="h-4 w-4" />
                {t('nav.login')}
              </Link>
              <Link
                to="/register"
                className="flex h-9 items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 px-4 text-[13px] font-semibold text-white shadow-[0_8px_24px_-10px_rgba(99,102,241,0.9)] transition-transform hover:scale-[1.03]"
              >
                <UserPlus className="h-4 w-4" />
                {t('nav.register')}
              </Link>
            </>
          )}
        </div>

        {/* ---------- Hamburger mobile / tablette ---------- */}
        <div className="flex items-center gap-2 xl:hidden">
          {isAuthenticated && <NotificationBell />}
          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            className={iconBtn}
            aria-label={dark ? 'Mode clair' : 'Mode sombre'}
          >
            {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className={iconBtn}
            aria-label={t('nav.openMenu')}
          >
            <Menu className="h-5 w-5" />
          </button>
        </div>
      </div>

      <ProductTicker />

      {/* ---------- Menu mobile en overlay ---------- */}
      {mobileOpen && (
        <div className="fixed inset-0 z-[60] flex justify-end bg-black/50 backdrop-blur-sm xl:hidden">
          <div className="flex-1" onClick={() => setMobileOpen(false)} />
          <nav
            className="relative flex h-full w-72 max-w-[85vw] flex-col overflow-y-auto border-l border-white/10 bg-slate-950 shadow-2xl shadow-black/60"
            style={{ overscrollBehavior: 'contain' }}
          >

            {isAuthenticated ? (
              /* ══════════ TIROIR CONNECTÉ ══════════ */
              <>
                {/* En-tête : avatar + nom */}
                <div className="flex items-center justify-between p-4 pb-3">
                  <div className="flex items-center gap-3">
                    <div className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 via-blue-500 to-violet-600 text-sm font-bold text-white">
                      {(user?.name || user?.email || 'U').charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-white">
                        {user?.name || user?.email?.split('@')[0] || 'Mon compte'}
                      </p>
                      <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                        {t('nav.myAccount')}
                      </p>
                    </div>
                  </div>
                  <button type="button" onClick={() => setMobileOpen(false)} className={iconBtn} aria-label="Fermer">
                    <X className="h-5 w-5" />
                  </button>
                </div>

                {/* Bloc solde */}
                <div className="mx-4 mb-3 rounded-xl border border-white/10 bg-white/5 p-3">
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                    {t('nav.balanceLabel')}
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Wallet className="h-5 w-5 flex-shrink-0 text-orange-400" />
                      <span className="text-xl font-black text-white">
                        {formatBalance(user?.balance ?? 0)}
                      </span>
                    </div>
                    {(user?.balance ?? 0) < 1000 && (
                      <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-semibold text-red-400">
                        {t('nav.lowBalance')}
                      </span>
                    )}
                  </div>
                </div>

                {/* Accueil */}
                <div className="px-4 pb-1">
                  <Link
                    to="/"
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <Home className="h-4 w-4 text-cyan-500" />
                    {t('nav.home')}
                  </Link>
                </div>

                {/* Section Services */}
                {!isAdmin && (
                  <div className="px-4 pb-2">
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                      {t('nav.services')}
                    </p>
                    {CATEGORIES.map(({ key, labelKey, icon: Icon }) => (
                      <Link
                        key={key}
                        to={`/services?category=${key}`}
                        onClick={() => setMobileOpen(false)}
                        className={`${panelItem} py-2.5 ${isCategoryActive(key) ? 'bg-cyan-500/10' : ''}`}
                      >
                        <Icon className="h-4 w-4 text-cyan-500" />
                        {t(labelKey)}
                      </Link>
                    ))}
                  </div>
                )}

                {/* Tutoriels — visible uniquement si activé par l'admin */}
                {tutorialsEnabled && (
                  <div className="px-4 pb-1">
                    <Link
                      to="/tutorials"
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <CirclePlay className="h-4 w-4 text-cyan-500" />
                      {t('nav.tutorials')}
                    </Link>
                  </div>
                )}

                {/* Forum — visible uniquement si activé par l'admin */}
                {forumEnabled && (
                  <div className="px-4 pb-1">
                    <Link
                      to="/forum"
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <MessagesSquare className="h-4 w-4 text-cyan-500" />
                      {t('nav.forum')}
                    </Link>
                  </div>
                )}

                <div className="mx-4 my-2 h-px bg-white/10" />

                {/* Section Mon compte */}
                <div className="px-4 pb-2">
                  <p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                    {t('nav.myAccount')}
                  </p>
                  {[
                    { to: dashboardPath,     icon: LayoutDashboard, labelKey: 'nav.dashboard' },
                    { to: '/client/profile', icon: User,            labelKey: 'nav.myProfile' },
                    { to: '/client/orders',  icon: ShoppingBag,     labelKey: 'nav.myOrders'  },
                    { to: '/client/tickets', icon: Ticket,          labelKey: 'nav.myTickets' },
                  ].map(({ to, icon: Icon, labelKey }) => (
                    <Link
                      key={to}
                      to={to}
                      onClick={() => setMobileOpen(false)}
                      className={`${panelItem} py-2.5`}
                    >
                      <Icon className="h-4 w-4 text-slate-400" />
                      {t(labelKey)}
                    </Link>
                  ))}
                </div>

                <div className="mx-4 my-2 h-px bg-white/10" />

                {/* CTA Ajouter du solde */}
                <div className="px-4 pb-3">
                  <Link
                    to="/client/add-funds"
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center justify-between rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 p-3 font-semibold text-white shadow-lg"
                  >
                    <div className="flex items-center gap-2">
                      <Wallet className="h-5 w-5" />
                      {t('nav.addFundsLong')}
                    </div>
                    <span className="rounded-lg bg-white/20 px-2 py-0.5 text-xs font-bold">
                      {currency}
                    </span>
                  </Link>
                </div>

                {/* Footer : déconnexion + lang + thème */}
                <div className="mt-auto border-t border-white/10 px-4 py-3">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex items-center gap-2 text-sm font-semibold text-red-400 hover:text-red-300"
                    >
                      <LogOut className="h-4 w-4" />
                      {t('nav.logout')}
                    </button>
                    <div className="flex items-center gap-2">
                      {/* Langue inline */}
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => toggleMenu('mlang')}
                          className="flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2 text-[12px] font-semibold uppercase text-slate-200"
                        >
                          <LangFlag code={lang} />
                          {lang}
                          <ChevronDown className={`h-3 w-3 transition-transform ${openMenu === 'mlang' ? 'rotate-180' : ''}`} />
                        </button>
                        {openMenu === 'mlang' && (
                          <div className="absolute bottom-full right-0 mb-1 w-36 rounded-xl border border-white/10 bg-slate-900/95 p-1.5 shadow-xl">
                            {LANGUAGES.map(({ code, label }) => (
                              <button
                                key={code}
                                type="button"
                                onClick={() => { i18n.changeLanguage(code); setOpenMenu(null); }}
                                className={panelItem}
                              >
                                <LangFlag code={code} />
                                <span className="flex-1 text-left text-sm">{label}</span>
                                {lang === code && <Check className="h-3.5 w-3.5 text-cyan-500" />}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      {/* Thème */}
                      <button
                        type="button"
                        onClick={() => setDark((d) => !d)}
                        className={iconBtn}
                        aria-label="Changer le thème"
                      >
                        {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              /* ══════════ TIROIR NON CONNECTÉ ══════════ */
              <>
                {/* En-tête : logo + X */}
                <div className="flex items-center justify-between p-4 pb-3">
                  <span className="flex items-center gap-2.5 font-bold text-white">
                    <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 via-blue-500 to-violet-600 text-white">
                      <Cpu className="h-5 w-5" />
                    </span>
                    MobileUnlock<span className="bg-gradient-to-r from-cyan-400 to-violet-500 bg-clip-text text-transparent">Store</span>
                  </span>
                  <button type="button" onClick={() => setMobileOpen(false)} className={iconBtn} aria-label={t('common.close')}>
                    <X className="h-5 w-5" />
                  </button>
                </div>

                {/* Accueil */}
                <div className="px-4 pb-1">
                  <Link
                    to="/"
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <Home className="h-4 w-4 text-cyan-500" />
                    {t('nav.home')}
                  </Link>
                </div>

                {/* Services */}
                {!isAdmin && (
                  <div className="px-4 pb-2">
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">{t('nav.services')}</p>
                    {CATEGORIES.map(({ key, labelKey, icon: Icon }) => (
                      <Link
                        key={key}
                        to={`/services?category=${key}`}
                        onClick={() => setMobileOpen(false)}
                        className={`${panelItem} py-2.5`}
                      >
                        <Icon className="h-4 w-4 text-cyan-500" />
                        {t(labelKey)}
                      </Link>
                    ))}
                  </div>
                )}

                {/* Tutoriels — visible uniquement si activé par l'admin */}
                {tutorialsEnabled && (
                  <div className="px-4 pb-1">
                    <Link
                      to="/tutorials"
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <CirclePlay className="h-4 w-4 text-cyan-500" />
                      {t('nav.tutorials')}
                    </Link>
                  </div>
                )}

                {/* Forum — visible uniquement si activé par l'admin */}
                {forumEnabled && (
                  <div className="px-4 pb-2">
                    <Link
                      to="/forum"
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <MessagesSquare className="h-4 w-4 text-cyan-500" />
                      {t('nav.forum')}
                    </Link>
                  </div>
                )}

                <div className="mx-4 my-2 h-px bg-white/10" />

                {/* Langue + thème + devise */}
                <div className="flex flex-wrap items-center gap-2 px-4 py-2">
                  {LANGUAGES.map(({ code }) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => { i18n.changeLanguage(code); }}
                      className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-semibold uppercase ${
                        lang === code
                          ? 'border-cyan-500/60 bg-cyan-500/10 text-cyan-300'
                          : 'border-white/10 text-slate-300'
                      }`}
                    >
                      <LangFlag code={code} />
                      {code}
                    </button>
                  ))}
                  <button type="button" onClick={() => setDark((d) => !d)} className={iconBtn} aria-label="Changer le thème">
                    {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
                  </button>
                  <span className="flex h-8 items-center rounded-lg border border-white/10 px-2.5 font-mono text-xs font-semibold tracking-wider text-slate-200">
                    {currency}
                  </span>
                </div>

                {/* Boutons auth */}
                <div className="mt-auto flex flex-col gap-2 p-4">
                  <Link
                    to="/login"
                    onClick={() => setMobileOpen(false)}
                    className="flex h-11 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 font-semibold text-white"
                  >
                    <User className="h-5 w-5" />
                    {t('nav.login')}
                  </Link>
                  <Link
                    to="/register"
                    onClick={() => setMobileOpen(false)}
                    className="flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 font-semibold text-white"
                  >
                    <UserPlus className="h-5 w-5" />
                    {t('nav.register')}
                  </Link>
                </div>
              </>
            )}
          </nav>
        </div>
      )}
    </header>
  );
};

export default Header;