// src/components/Footer.jsx
import { Link } from 'react-router-dom';
import { Cpu, Mail, MessageCircle, Shield, Zap, Globe } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const Footer = () => {
  const { t } = useTranslation();
  const year = new Date().getFullYear();

  return (
    <footer className="relative mt-20 border-t border-white/10 bg-slate-950">
      {/* Ligne lumineuse en haut */}
      <span className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-500/50 to-transparent" />

      <div className="mx-auto max-w-7xl px-6 py-14">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-4">

          {/* Marque */}
          <div className="md:col-span-1">
            <Link to="/" className="inline-flex items-center gap-2.5 mb-4">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 via-blue-500 to-violet-600 text-white shadow-[0_0_20px_-2px_rgba(56,189,248,0.6)]">
                <Cpu className="h-5 w-5" />
              </span>
              <span className="text-lg font-bold text-white">
                MobileUnlock<span className="bg-gradient-to-r from-cyan-400 to-violet-500 bg-clip-text text-transparent">Store</span>
              </span>
            </Link>
            <p className="text-sm text-slate-400 leading-relaxed">
              {t('footer.tagline')}
            </p>
            <div className="mt-4 flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-green-500/10 border border-green-500/20 px-3 py-1 text-xs font-medium text-green-400">
                <span className="h-1.5 w-1.5 rounded-full bg-green-400 animate-pulse" />
                {t('footer.operational')}
              </span>
            </div>
          </div>

          {/* Services */}
          <div>
            <h4 className="mb-4 text-sm font-semibold text-white uppercase tracking-wider">{t('footer.services')}</h4>
            <ul className="space-y-2.5">
              {[
                { to: '/services?category=imei',   labelKey: 'footer.links.imei'   },
                { to: '/services?category=server', labelKey: 'footer.links.server' },
                { to: '/services?category=rental', labelKey: 'footer.links.rental' },
                { to: '/services?category=credit', labelKey: 'footer.links.credit' },
              ].map(({ to, labelKey }) => (
                <li key={to}>
                  <Link to={to} className="text-sm text-slate-400 hover:text-cyan-400 transition-colors">
                    {t(labelKey)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Liens */}
          <div>
            <h4 className="mb-4 text-sm font-semibold text-white uppercase tracking-wider">{t('footer.navigation')}</h4>
            <ul className="space-y-2.5">
              {[
                { to: '/',         labelKey: 'footer.links.home'    },
                { to: '/faq',      labelKey: 'footer.links.faq'     },
                { to: '/contact',  labelKey: 'footer.links.contact' },
                { to: '/login',    labelKey: 'nav.login'            },
                { to: '/register', labelKey: 'auth.register'        },
              ].map(({ to, labelKey }) => (
                <li key={to}>
                  <Link to={to} className="text-sm text-slate-400 hover:text-cyan-400 transition-colors">
                    {t(labelKey)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Contact & Garanties */}
          <div>
            <h4 className="mb-4 text-sm font-semibold text-white uppercase tracking-wider">{t('footer.contact')}</h4>
            <ul className="space-y-3">
              <li>
                <a href="mailto:support@mobileunlockstore.com" className="flex items-center gap-2 text-sm text-slate-400 hover:text-cyan-400 transition-colors">
                  <Mail className="h-4 w-4 text-cyan-500 shrink-0" />
                  support@mobileunlockstore.com
                </a>
              </li>
              <li>
                <a href="#" className="flex items-center gap-2 text-sm text-slate-400 hover:text-cyan-400 transition-colors">
                  <MessageCircle className="h-4 w-4 text-cyan-500 shrink-0" />
                  {t('footer.whatsappSupport')}
                </a>
              </li>
            </ul>

            <div className="mt-6 space-y-2">
              {[
                { icon: Shield, labelKey: 'footer.secure'   },
                { icon: Zap,    labelKey: 'footer.fast'     },
                { icon: Globe,  labelKey: 'footer.coverage' },
              ].map(({ icon: Icon, labelKey }) => (
                <div key={labelKey} className="flex items-center gap-2 text-xs text-slate-500">
                  <Icon className="h-3.5 w-3.5 text-cyan-500/70 shrink-0" />
                  {t(labelKey)}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom bar */}
        <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-8 sm:flex-row">
          <p className="text-xs text-slate-500">
            &copy; {year} MobileUnlockStore. {t('footer.allRights')}
          </p>
          <div className="flex items-center gap-6">
            <a href="/mentions-legales" className="text-xs text-slate-500 hover:text-slate-300 transition-colors">
              {t('footer.legal')}
            </a>
            <a href="/cgu" className="text-xs text-slate-500 hover:text-slate-300 transition-colors">
              {t('footer.terms')}
            </a>
            <a href="/confidentialite" className="text-xs text-slate-500 hover:text-slate-300 transition-colors">
              {t('footer.privacy')}
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
