// src/components/layout/ClientLayout.jsx
import { useState, useEffect, useRef } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Cpu, Smartphone, CreditCard, Layers, ChevronDown,
  ShoppingBag, Key, Ticket, User, LayoutDashboard,
  Wallet, LogOut, Menu, X, Home, Moon, Sun, Check, Receipt,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useAuth from '../../hooks/useAuth';
import { useCurrency } from '../../hooks/useCurrency';
import NotificationBell from '../NotificationBell';
import WhatsAppButton from '../WhatsAppButton';
import ErrorBoundary from '../ErrorBoundary';
import { useAccountPath } from '../../hooks/useAccountPath';

/* ─── Données nav (définies dans le composant pour i18n) ─────────── */

/* ─── Styles ────────────────────────────────────────────────────── */

const pillBase =
  'inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-medium transition-all duration-200 whitespace-nowrap';
const pillIdle   = 'text-slate-400 hover:bg-white/8 hover:text-white';
const pillActive =
  'bg-gradient-to-r from-cyan-500/20 to-violet-500/20 text-cyan-300 ring-1 ring-cyan-500/40 shadow-[0_0_20px_-4px_rgba(34,211,238,0.6)]';

const panelCls =
  'absolute left-0 top-full z-50 mt-2 w-52 rounded-xl border border-white/10 bg-slate-900/95 backdrop-blur-xl p-1.5 shadow-xl shadow-black/40';
const panelItem =
  'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-200 transition-colors hover:bg-white/10 hover:text-white';

const iconBtn =
  'grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white';

/* ─── ClientLayout ──────────────────────────────────────────────── */

const ClientLayout = () => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.slice(0, 2) || 'fr';
  const LANGUAGES = [{ code: 'fr', label: 'FR' }, { code: 'en', label: 'EN' }];
  const { user, logout } = useAuth();
  const { formatBalance, currency } = useCurrency();
  const location = useLocation();
  const navigate = useNavigate();

  const [mobileOpen, setMobileOpen]   = useState(false);
  const [openMenu, setOpenMenu]       = useState(null);  // desktop dropdowns
  const [mobileGroup, setMobileGroup] = useState(null);  // accordion mobile
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem('theme') === 'dark'; } catch { return false; }
  });
  const wrapRef   = useRef(null);
  const scrollRef = useRef(0);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch { /* ignore */ }
  }, [dark]);

  const isEmployee = user?.role === 'utilisateur-employer';
  const base = useAccountPath();

  /* Fermer menus au changement de route */
  useEffect(() => {
    setOpenMenu(null);
    setMobileGroup(null);
    setMobileOpen(false);
  }, [location.pathname, location.search]);

  /* Clic extérieur + Échap */
  useEffect(() => {
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpenMenu(null);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { setOpenMenu(null); setMobileOpen(false); }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  /* iOS scroll-lock */
  useEffect(() => {
    if (mobileOpen) {
      scrollRef.current = window.scrollY;
      document.body.style.cssText = `position:fixed;top:-${scrollRef.current}px;width:100%`;
    } else {
      document.body.style.cssText = '';
      window.scrollTo(0, scrollRef.current);
    }
    return () => { document.body.style.cssText = ''; };
  }, [mobileOpen]);

  const CATEGORIES = [
    { key: 'imei',   label: t('nav.serviceImei'),   icon: Smartphone },
    { key: 'server', label: t('nav.serviceServer'),  icon: CreditCard },
    { key: 'rental', label: t('nav.serviceRental'),  icon: Layers     },
    { key: 'credit', label: t('nav.serviceCredit'),  icon: CreditCard },
  ];

  const COMPTE_LINKS = [
    { to: `${base}/dashboard`, icon: LayoutDashboard, label: t('nav.dashboard') },
    { to: `${base}/orders`,    icon: ShoppingBag,     label: t('nav.myOrders')  },
    { to: `${base}/payments-history`, icon: Receipt,  label: t('nav.paymentsHistory') },
    { to: `${base}/licenses`,  icon: Key,             label: t('nav.licenses')  },
    { to: `${base}/tickets`,   icon: Ticket,          label: t('nav.myTickets') },
    { to: `${base}/profile`,   icon: User,            label: t('nav.myProfile') },
  ];

  const handleLogout = () => { setMobileOpen(false); logout(); navigate('/'); };
  const toggle = (name) => setOpenMenu((cur) => (cur === name ? null : name));
  const isActive = (path) => location.pathname === path || location.pathname.startsWith(path + '/');
  const initials = (user?.name || user?.email || 'U').charAt(0).toUpperCase();
  const displayName = user?.name || user?.email?.split('@')[0] || t('nav.myAccount');

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col">

      {/* ══════════════════════════════════════════
          HEADER TOP
      ══════════════════════════════════════════ */}
      <header className="sticky top-0 z-50 w-full px-3 pt-3 pb-3">
        <div
          ref={wrapRef}
          className={`relative mx-auto flex w-full max-w-[1600px] items-center justify-between gap-2 rounded-2xl border px-3 py-2 shadow-lg backdrop-blur-xl transition-colors duration-500 ${dark ? 'bg-black/[0.92] border-white/[0.045] shadow-black/60' : 'bg-slate-950/80 border-white/10 shadow-black/40'}`}
        >
          {/* Ligne lumineuse bas */}
          <span className="pointer-events-none absolute inset-x-10 -bottom-px h-px bg-gradient-to-r from-transparent via-cyan-400/70 to-transparent" />

          {/* Logo */}
          <Link to="/" className="flex shrink-0 items-center gap-2.5" aria-label={t('nav.home')}>
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 via-blue-500 to-violet-600 text-white shadow-[0_0_20px_-2px_rgba(56,189,248,0.7)]">
              <Cpu className="h-5 w-5" />
            </span>
            <span className="hidden text-lg font-bold tracking-tight text-white sm:block">
              MobileUnlock<span className="bg-gradient-to-r from-cyan-400 to-violet-500 bg-clip-text text-transparent">Store</span>
            </span>
          </Link>

          {/* ── Nav desktop ── */}
          <nav className="hidden min-w-0 items-center gap-1 xl:flex" aria-label="Navigation client">

            {/* Accueil */}
            <Link
              to="/"
              title={t('nav.home')}
              aria-label={t('nav.home')}
              className={`${pillBase} ${location.pathname === '/' ? pillActive : pillIdle}`}
            >
              <Home className="h-4 w-4 flex-shrink-0 text-cyan-500" />
              <span className="hidden 2xl:inline">{t('nav.home')}</span>
            </Link>

            {/* Commander (dropdown) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => toggle('commander')}
                aria-haspopup="menu"
                aria-expanded={openMenu === 'commander'}
                className={`${pillBase} ${openMenu === 'commander' ? pillActive : pillIdle}`}
              >
                <ShoppingBag className="h-4 w-4 text-cyan-500 flex-shrink-0" />
                {t('nav.orderBtn')}
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${openMenu === 'commander' ? 'rotate-180' : ''}`} />
              </button>
              {openMenu === 'commander' && (
                <div className={panelCls} role="menu">
                  {CATEGORIES.map(({ key, label, icon: Icon }) => (
                    <Link
                      key={key}
                      to={`/services?category=${key}`}
                      role="menuitem"
                      className={panelItem}
                      onClick={() => setOpenMenu(null)}
                    >
                      <Icon className="h-4 w-4 text-cyan-500" />
                      {label}
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {/* Liens directs */}
            {COMPTE_LINKS.slice(1).map(({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                title={label}
                aria-label={label}
                className={`${pillBase} ${isActive(to) ? pillActive : pillIdle}`}
              >
                <Icon className="h-4 w-4 flex-shrink-0 text-cyan-500" />
                <span className="hidden 2xl:inline">{label}</span>
              </Link>
            ))}
          </nav>

          {/* ── Droite desktop ── */}
          <div className="hidden items-center gap-2 xl:flex">

            {/* Solde */}
            <div className="flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3">
              <Wallet className="h-4 w-4 text-orange-400 flex-shrink-0" />
              <span className="text-[13px] font-bold text-white">{formatBalance(user?.balance ?? 0)}</span>
            </div>

            <NotificationBell />

            {/* Langue */}
            <div className="relative">
              <button
                type="button"
                onClick={() => toggle('lang')}
                aria-haspopup="menu"
                aria-expanded={openMenu === 'lang'}
                className="flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-2.5 text-[12px] font-semibold uppercase text-slate-200 hover:bg-white/10 transition-colors"
              >
                {lang}
                <ChevronDown className={`h-3 w-3 transition-transform ${openMenu === 'lang' ? 'rotate-180' : ''}`} />
              </button>
              {openMenu === 'lang' && (
                <div className="absolute right-0 top-full z-50 mt-2 w-36 rounded-xl border border-white/10 bg-slate-900/95 backdrop-blur-xl p-1.5 shadow-xl" role="menu">
                  {LANGUAGES.map(({ code, label }) => (
                    <button
                      key={code}
                      type="button"
                      role="menuitem"
                      onClick={() => { i18n.changeLanguage(code); setOpenMenu(null); }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <span className="flex-1 text-left">{code === 'fr' ? 'Français' : 'English'}</span>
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
              aria-label={dark ? t('nav.lightMode') : t('nav.darkMode')}
              title={dark ? t('nav.lightMode') : t('nav.darkMode')}
            >
              {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </button>

            {/* User dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => toggle('user')}
                aria-haspopup="menu"
                aria-expanded={openMenu === 'user'}
                className="flex h-9 items-center gap-2 rounded-xl border border-white/10 bg-white/5 pl-1.5 pr-2.5 transition-colors hover:bg-white/10"
              >
                <span className="grid h-6 w-6 place-items-center rounded-lg bg-gradient-to-br from-cyan-400 via-blue-500 to-violet-600 text-[11px] font-bold text-white flex-shrink-0">
                  {initials}
                </span>
                <span className="max-w-[90px] truncate text-[13px] font-medium text-slate-200 hidden lg:block">
                  {displayName}
                </span>
                <ChevronDown className={`h-3.5 w-3.5 text-slate-400 flex-shrink-0 transition-transform ${openMenu === 'user' ? 'rotate-180' : ''}`} />
              </button>
              {openMenu === 'user' && (
                <div className="absolute right-0 top-full z-50 mt-2 w-52 rounded-xl border border-white/10 bg-slate-900/95 backdrop-blur-xl p-1.5 shadow-xl shadow-black/40" role="menu">
                  <Link to={`${base}/dashboard`} role="menuitem" className={panelItem} onClick={() => setOpenMenu(null)}>
                    <LayoutDashboard className="h-4 w-4 text-cyan-500" />
                    {t('nav.dashboard')}
                  </Link>
                  {!isEmployee && (
                    <Link to="/client/add-funds" role="menuitem" className={panelItem} onClick={() => setOpenMenu(null)}>
                      <Wallet className="h-4 w-4 text-orange-400" />
                      {t('nav.addFundsLong')}
                    </Link>
                  )}
                  <div className="my-1 h-px bg-white/10" />
                  <button type="button" role="menuitem" onClick={handleLogout} className={`${panelItem} text-red-400 hover:text-red-300`}>
                    <LogOut className="h-4 w-4" />
                    {t('nav.logout')}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* ── Hamburger mobile ── */}
          <div className="flex items-center gap-2 xl:hidden">
            <NotificationBell />
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              className={iconBtn}
              aria-label={dark ? t('nav.lightMode') : t('nav.darkMode')}
            >
              {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </button>
            <button type="button" onClick={() => setMobileOpen(true)} className={iconBtn} aria-label={t('nav.openMenu')}>
              <Menu className="h-5 w-5" />
            </button>
          </div>
        </div>
      </header>

      {/* ── Contenu ── */}
      <main className="flex-1">
        <ErrorBoundary resetKey={location.pathname}><Outlet /></ErrorBoundary>
      </main>

      {/* ══════════════════════════════════════════
          DRAWER MOBILE
      ══════════════════════════════════════════ */}
      {mobileOpen && (
        <div className="fixed inset-0 z-[60] flex justify-end bg-black/50 backdrop-blur-sm xl:hidden">
          <div className="flex-1" onClick={() => setMobileOpen(false)} />
          <nav
            className="relative flex h-full w-72 max-w-[85vw] flex-col overflow-y-auto border-l border-white/10 bg-slate-950 shadow-2xl shadow-black/60"
            style={{ overscrollBehavior: 'contain' }}
          >
            {/* En-tête avatar */}
            <div className="flex items-center justify-between p-4 pb-3">
              <div className="flex items-center gap-3">
                <div className="grid h-10 w-10 flex-shrink-0 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 via-blue-500 to-violet-600 text-sm font-bold text-white">
                  {initials}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-white">{displayName}</p>
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                    {isEmployee ? t('nav.employee') : t('nav.client')}
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setMobileOpen(false)} className={iconBtn} aria-label={t('common.close')}>
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Bloc solde */}
            <div className="mx-4 mb-3 rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">{t('nav.balanceLabel')}</p>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wallet className="h-5 w-5 flex-shrink-0 text-orange-400" />
                  <span className="text-xl font-black text-white">{formatBalance(user?.balance ?? 0)}</span>
                </div>
                {(user?.balance ?? 0) < 1000 && (
                  <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-semibold text-red-400">
                    {t('nav.lowBalance')}
                  </span>
                )}
              </div>
            </div>

            {/* Lien Accueil */}
            <div className="px-4 pb-2">
              <Link
                to="/"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
              >
                <Home className="h-4 w-4 text-cyan-500" />
                {t('nav.home')}
              </Link>
            </div>

            <div className="mx-4 my-1 h-px bg-white/10" />

            {/* Groupe Commander */}
            <div className="px-4 pb-1">
              <button
                type="button"
                onClick={() => setMobileGroup(g => g === 'commander' ? null : 'commander')}
                className="flex w-full items-center justify-between py-2 text-[10px] font-bold uppercase tracking-widest text-slate-500 hover:text-slate-300 transition-colors"
              >
                {t('nav.orderBtn')}
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${mobileGroup === 'commander' ? 'rotate-180' : ''}`} />
              </button>
              {mobileGroup === 'commander' && (
                <div className="space-y-0.5 pb-1">
                  {CATEGORIES.map(({ key, label, icon: Icon }) => (
                    <Link
                      key={key}
                      to={`/services?category=${key}`}
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <Icon className="h-4 w-4 text-cyan-500" />
                      {label}
                    </Link>
                  ))}
                </div>
              )}
            </div>

            <div className="mx-4 my-1 h-px bg-white/10" />

            {/* Groupe Mon compte */}
            <div className="px-4 pb-1">
              <button
                type="button"
                onClick={() => setMobileGroup(g => g === 'compte' ? null : 'compte')}
                className="flex w-full items-center justify-between py-2 text-[10px] font-bold uppercase tracking-widest text-slate-500 hover:text-slate-300 transition-colors"
              >
                {t('nav.myAccount')}
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${mobileGroup === 'compte' ? 'rotate-180' : ''}`} />
              </button>
              {mobileGroup === 'compte' && (
                <div className="space-y-0.5 pb-1">
                  {COMPTE_LINKS.map(({ to, icon: Icon, label }) => (
                    <Link
                      key={to}
                      to={to}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm transition-colors hover:bg-white/10 hover:text-white ${
                        isActive(to) ? 'bg-cyan-500/10 text-cyan-300' : 'text-slate-200'
                      }`}
                    >
                      <Icon className={`h-4 w-4 ${isActive(to) ? 'text-cyan-400' : 'text-slate-400'}`} />
                      {label}
                    </Link>
                  ))}
                </div>
              )}
            </div>

            <div className="mx-4 my-1 h-px bg-white/10" />

            {/* CTA Ajouter du solde */}
            {!isEmployee && (
              <div className="px-4 pb-3 pt-1">
                <Link
                  to="/client/add-funds"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center justify-between rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 p-3 font-semibold text-white shadow-lg transition-opacity hover:opacity-90"
                >
                  <div className="flex items-center gap-2">
                    <Wallet className="h-5 w-5" />
                    {t('nav.addFundsLong')}
                  </div>
                  <span className="rounded-lg bg-white/20 px-2 py-0.5 text-xs font-bold">{currency}</span>
                </Link>
              </div>
            )}

            {/* Footer déconnexion + langue */}
            <div className="mt-auto border-t border-white/10 px-4 py-4 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleLogout}
                className="flex items-center gap-2 text-sm font-semibold text-red-400 transition-colors hover:text-red-300"
              >
                <LogOut className="h-4 w-4" />
                {t('nav.logout')}
              </button>
              <div className="flex items-center gap-1.5">
                {LANGUAGES.map(({ code, label }) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => { i18n.changeLanguage(code); }}
                    className={`flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold uppercase transition-colors ${
                      lang === code
                        ? 'border-cyan-500/60 bg-cyan-500/10 text-cyan-300'
                        : 'border-white/10 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {label}
                    {lang === code && <Check className="h-3 w-3" />}
                  </button>
                ))}
              </div>
            </div>
          </nav>
        </div>
      )}

      <WhatsAppButton />
    </div>
  );
};

export default ClientLayout;
