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
  Home,
  HelpCircle,
  Mail,
  Check,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useAuth from '../hooks/useAuth';
import NotificationBell from './NotificationBell';

/* ------------------------------------------------------------------ */
/* Données                                                             */
/* ------------------------------------------------------------------ */

// Adapte les valeurs "category" à celles utilisées par ta page /services
const CATEGORIES = [
  { key: 'imei', label: 'Services IMEI', icon: Smartphone },
  { key: 'server', label: 'Services Serveur', icon: CreditCard },
  { key: 'rental', label: 'Location & Remote', icon: Layers },
  { key: 'credit', label: 'Crédits', icon: CreditCard },
];

const MORE_LINKS = [
  { to: '/', label: 'Accueil', icon: Home },
  { to: '/faq', label: 'FAQ', icon: HelpCircle },
  { to: '/contact', label: 'Contact', icon: Mail },
];

const LANGUAGES = [
  { code: 'fr', label: 'Français' },
  { code: 'en', label: 'English' },
];

/* ------------------------------------------------------------------ */
/* Styles réutilisables                                                */
/* ------------------------------------------------------------------ */

const pillBase =
  'inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-[13px] font-medium transition-all duration-200 whitespace-nowrap';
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
/* Header                                                              */
/* ------------------------------------------------------------------ */

const Header = () => {
  const { isAuthenticated, user, logout } = useAuth();
  const { i18n } = useTranslation();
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

  const [lang, setLang] = useState(() => {
    try {
      return localStorage.getItem('lang') || 'fr';
    } catch {
      return 'fr';
    }
  });

  const currency = 'GNF';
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

  // Langue
  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem('lang', lang);
    } catch {
      /* ignore */
    }
  }, [lang]);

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
        className="relative mx-auto flex w-full max-w-[1600px] items-center justify-between gap-2 rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 shadow-lg shadow-black/40 backdrop-blur-xl"
      >
        {/* Fine ligne lumineuse en bas de la barre */}
        <span className="pointer-events-none absolute inset-x-10 -bottom-px h-px bg-gradient-to-r from-transparent via-cyan-400/70 to-transparent" />

        {/* ---------- Logo ---------- */}
        <Link to="/" className="flex shrink-0 items-center gap-2.5" aria-label="MobileUnlockStore, accueil">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 via-blue-500 to-violet-600 text-white shadow-[0_0_20px_-2px_rgba(56,189,248,0.7)]">
            <Cpu className="h-5 w-5" />
          </span>
          <span className="hidden text-lg font-bold tracking-tight text-white sm:block">
            MobileUnlock<span className="bg-gradient-to-r from-cyan-400 to-violet-500 bg-clip-text text-transparent">Store</span>
          </span>
        </Link>

        {/* ---------- Navigation desktop : catégories ---------- */}
        <nav className="hidden items-center gap-1.5 xl:flex" aria-label="Catégories de services">
          {!isAdmin &&
            CATEGORIES.map(({ key, label, icon: Icon }) => (
              <Link
                key={key}
                to={`/services?category=${key}`}
                title={label}
                aria-label={label}
                className={`${pillBase} ${isCategoryActive(key) ? pillActive : pillIdle}`}
              >
                <Icon className="h-4 w-4 text-cyan-500 dark:text-cyan-400" />
                <span className="hidden xl:inline">{label}</span>
              </Link>
            ))}

          {/* Menu "Plus" : Accueil, FAQ, Contact */}
          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu('more')}
              aria-haspopup="menu"
              aria-expanded={openMenu === 'more'}
              className={`${pillBase} ${openMenu === 'more' ? pillActive : pillIdle}`}
            >
              Plus
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${openMenu === 'more' ? 'rotate-180' : ''}`}
              />
            </button>
            {openMenu === 'more' && (
              <div className={`${panel} left-0 right-auto`} role="menu">
                {MORE_LINKS.map(({ to, label, icon: Icon }) => (
                  <Link key={to} to={to} role="menuitem" className={panelItem}>
                    <Icon className="h-4 w-4 text-cyan-500" />
                    {label}
                  </Link>
                ))}
              </div>
            )}
          </div>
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
              aria-label="Choisir la langue"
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
                      setLang(code);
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
            aria-label={dark ? 'Activer le mode clair' : 'Activer le mode sombre'}
            title={dark ? 'Mode clair' : 'Mode sombre'}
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
              <Link
                to={dashboardPath}
                className="flex h-9 items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 px-4 text-[13px] font-semibold text-white shadow-[0_8px_24px_-10px_rgba(99,102,241,0.9)] transition-transform hover:scale-[1.03]"
              >
                <LayoutDashboard className="h-4 w-4" />
                Profil
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className={`${iconBtn} hover:!text-red-500`}
                aria-label="Se déconnecter"
                title="Se déconnecter"
              >
                <LogOut className="h-[18px] w-[18px]" />
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="flex h-9 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-white/10"
              >
                <User className="h-4 w-4" />
                Connexion
              </Link>
              <Link
                to="/register"
                className="flex h-9 items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 px-4 text-[13px] font-semibold text-white shadow-[0_8px_24px_-10px_rgba(99,102,241,0.9)] transition-transform hover:scale-[1.03]"
              >
                <UserPlus className="h-4 w-4" />
                Inscription
              </Link>
            </>
          )}
        </div>

        {/* ---------- Hamburger mobile / tablette ---------- */}
        <div className="flex items-center gap-2 xl:hidden">
          {isAuthenticated && <NotificationBell />}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className={iconBtn}
            aria-label="Ouvrir le menu"
          >
            <Menu className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* ---------- Menu mobile en overlay ---------- */}
      {mobileOpen && (
        <div className="fixed inset-0 z-[60] flex justify-end bg-black/50 backdrop-blur-sm xl:hidden">
          <div className="flex-1" onClick={() => setMobileOpen(false)} />
          <nav
            className="relative flex h-full w-72 max-w-[85vw] flex-col gap-1 overflow-y-auto border-l border-white/10 bg-slate-950 p-5 shadow-2xl shadow-black/60"
            style={{ overscrollBehavior: 'contain' }}
          >
            <div className="mb-4 flex items-center justify-between">
              <span className="flex items-center gap-2.5 font-bold text-white">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 via-blue-500 to-violet-600 text-white">
                  <Cpu className="h-5 w-5" />
                </span>
                MobileUnlock<span className="bg-gradient-to-r from-cyan-400 to-violet-500 bg-clip-text text-transparent">Store</span>
              </span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className={iconBtn}
                aria-label="Fermer le menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Services — toujours visibles */}
            {!isAdmin &&
              CATEGORIES.map(({ key, label, icon: Icon }) => (
                <Link
                  key={key}
                  to={`/services?category=${key}`}
                  className={`${panelItem} py-3 text-base ${isCategoryActive(key) ? 'bg-cyan-500/10' : ''}`}
                >
                  <Icon className="h-5 w-5 text-cyan-500" />
                  {label}
                </Link>
              ))}

            <div className="my-2 h-px bg-white/10" />

            {/* Navigation — uniquement si connecté */}
            {isAuthenticated &&
              MORE_LINKS.map(({ to, label, icon: Icon }) => (
                <Link key={to} to={to} className={`${panelItem} py-3 text-base`}>
                  <Icon className="h-5 w-5 text-cyan-400" />
                  {label}
                </Link>
              ))}

            <div className="my-2 h-px bg-white/10" />

            {/* Langue + thème + devise */}
            <div className="flex items-center gap-2 px-1 py-2">
              {LANGUAGES.map(({ code }) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => { setLang(code); i18n.changeLanguage(code); }}
                  className={`flex h-9 items-center gap-2 rounded-xl border px-3 text-[13px] font-semibold uppercase ${
                    lang === code
                      ? 'border-cyan-500/60 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                      : 'border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300'
                  }`}
                >
                  <LangFlag code={code} />
                  {code}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setDark((d) => !d)}
                className={iconBtn}
                aria-label={dark ? 'Activer le mode clair' : 'Activer le mode sombre'}
              >
                {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
              </button>
              <span className="flex h-9 items-center rounded-xl border border-slate-200 px-3 font-mono text-xs font-semibold tracking-wider text-slate-700 dark:border-white/10 dark:text-slate-200">
                {currency}
              </span>
            </div>

            <div className="mt-auto flex flex-col gap-2 pt-4">
              {isAuthenticated ? (
                <>
                  <Link
                    to={dashboardPath}
                    className="flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 font-semibold text-white"
                  >
                    <LayoutDashboard className="h-5 w-5" />
                    Profil
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex h-11 items-center justify-center gap-2 rounded-xl border border-red-500/40 font-semibold text-red-500"
                  >
                    <LogOut className="h-5 w-5" />
                    Se déconnecter
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="flex h-11 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 font-semibold text-white"
                  >
                    <User className="h-5 w-5" />
                    Connexion
                  </Link>
                  <Link
                    to="/register"
                    className="flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 font-semibold text-white"
                  >
                    <UserPlus className="h-5 w-5" />
                    Inscription
                  </Link>
                </>
              )}
            </div>
          </nav>
          <div className="flex-1" onClick={() => setMobileOpen(false)} />
        </div>
      )}
    </header>
  );
};

export default Header;