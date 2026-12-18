// src/pages/auth/LoginPage.jsx
import { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Eye, EyeOff, LogIn, Shield, KeyRound, Smartphone, ArrowLeft, Mail, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../hooks/useAuth';
import api from '../../services/api';
import systemService from '../../services/systemService';

const LoginPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  // Service que le visiteur voulait commander avant de se connecter.
  const from = location.state?.from;
  const clientDest = typeof from === 'string' && from.startsWith('/services?') ? from : '/services';
  const { login, isAuthenticated, user } = useAuth();
  const { t } = useTranslation();

  const [formData, setFormData]                     = useState({ email: '', password: '' });
  const [twoFactorCode, setTwoFactorCode]           = useState('');
  const [emailOtp, setEmailOtp]                     = useState('');
  const [showPassword, setShowPassword]             = useState(false);
  const [loading, setLoading]                       = useState(false);
  const [error, setError]                           = useState('');
  const [twoFactorRequired, setTwoFactorRequired]   = useState(false); // compte avec 2FA
  const [emailOtpRequired, setEmailOtpRequired]     = useState(false); // étape « code reçu par email »
  const [resendIn, setResendIn]                     = useState(0);     // secondes avant « Renvoyer un code »
  const [info, setInfo]                             = useState('');    // ex. « Nouveau code envoyé »
  const [locked, setLocked]                         = useState(false); // 5 codes faux → bloqué 15 min

  // Compte à rebours du bouton « Renvoyer un code »
  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const id = setTimeout(() => setResendIn(s => s - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  useEffect(() => {
    if (isAuthenticated && user) {
      const dest = user.role === 'admin' || user.role === 'utilisateur-employer'
        ? '/admin/dashboard'
        : clientDest;
      navigate(dest, { replace: true });
    }
  }, [isAuthenticated, user, navigate, clientDest]);

  const handleChange = (e) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
    setError('');
  };

  // resend = true : « Renvoyer un code » ou « Confirmer par email » (même appel, sans le code saisi).
  const runLogin = async ({ resend = false } = {}) => {
    setLoading(true);
    setError('');
    setInfo('');

    try {
      const payload = {
        email:    formData.email.trim(),
        password: formData.password,
      };

      if (resend) {
        if (twoFactorRequired) payload.sendEmailCode = true; // avec 2FA, l'email n'est envoyé que sur demande
      } else if (emailOtpRequired) {
        payload.emailOtp = emailOtp.trim();
      } else if (twoFactorRequired) {
        payload.twoFactorCode = twoFactorCode.trim();
      }

      const response = await api.post('/api/auth/login', payload);
      const data = response.data;

      if (data.emailOtpRequired) {
        setEmailOtpRequired(true);
        setEmailOtp('');
        setLocked(false);
        setResendIn(Number(data.resendIn) || 60);
        if (resend && !data.codeSent) {
          setInfo(t('auth.codeStillValid', 'Le dernier code envoyé est encore valable.'));
        } else if (resend && emailOtpRequired) {
          setInfo(t('auth.codeResent', 'Nouveau code envoyé. Vérifiez votre boîte mail.'));
        }
        setLoading(false);
        return;
      }

      if (data.twoFactorRequired) {
        setTwoFactorRequired(true);
        setLoading(false);
        return;
      }

      const role = (data.role || '').toLowerCase();
      const isAdmin = role === 'admin';
      const isMaintenanceAllowed = !!data.isMaintenanceAllowed;

      if (!isAdmin && !isMaintenanceAllowed) {
        try {
          const sysRes = await systemService.getStatus();
          if (sysRes.data?.maintenanceMode) {
            setError('Le site est en maintenance. Veuillez réessayer plus tard.');
            setLoading(false);
            return;
          }
        } catch {
          // Si l'API système est inaccessible, on laisse passer
        }
      }

      login({ ...data, role });

      const dest = isAdmin || role === 'utilisateur-employer'
        ? '/admin/dashboard'
        : clientDest;
      navigate(dest, { replace: true });

    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || 'Erreur lors de la connexion.';
      setError(msg);
      if (err?.code === 'ACCOUNT_LOCKED') setLocked(true);
      // Code faux : le modal reste ouvert, champ vidé pour la tentative suivante.
      if (emailOtpRequired) setEmailOtp('');
      if (!twoFactorRequired) setTwoFactorRequired(false);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    runLogin();
  };

  const backToLogin = () => {
    setTwoFactorRequired(false);
    setEmailOtpRequired(false);
    setTwoFactorCode('');
    setEmailOtp('');
    setError('');
    setInfo('');
    setLocked(false);
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col px-4 relative overflow-hidden">
      {/* Orbes décoratifs */}
      <div className="absolute top-1/4 -left-32 w-96 h-96 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 -right-32 w-96 h-96 bg-violet-500/10 rounded-full blur-3xl pointer-events-none" />

      {/* Header minimal */}
      <nav className="relative z-10 flex items-center justify-between py-5 max-w-6xl mx-auto w-full">
        <Link to="/" className="flex items-center gap-2 group">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-500/20 to-violet-500/20 border border-white/10 flex items-center justify-center shadow-[0_0_15px_-3px_rgba(34,211,238,0.3)]">
            <Smartphone className="w-4 h-4 text-cyan-400" />
          </div>
          <span className="font-black text-lg text-white tracking-tight">
            GSM<span className="bg-gradient-to-r from-cyan-400 to-violet-500 bg-clip-text text-transparent">FACILE</span>
          </span>
        </Link>
        <Link to="/" className="flex items-center gap-1.5 text-sm text-slate-400 hover:text-white transition-colors">
          <ArrowLeft className="w-4 h-4" />
          {t('common.backHome', 'Accueil')}
        </Link>
      </nav>

      <div className="flex-1 flex items-center justify-center py-8">
      <div className="w-full max-w-md relative">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-violet-500/20 border border-white/10 mb-5 shadow-[0_0_30px_-5px_rgba(34,211,238,0.3)]">
            <Smartphone className="w-8 h-8 text-cyan-400" />
          </div>
          <h1 className="text-3xl font-black text-white tracking-tight">
            GSM<span className="bg-gradient-to-r from-cyan-400 to-violet-500 bg-clip-text text-transparent">FACILE</span>
          </h1>
          <p className="text-slate-400 text-sm mt-2">
            {emailOtpRequired
              ? t('auth.emailOtpSubtitle', 'Vérification par email')
              : twoFactorRequired
                ? t('auth.twoFactorSubtitle')
                : t('auth.subtitle')}
          </p>
        </div>

        {/* Carte principale */}
        <div className="bg-white/5 backdrop-blur-xl border border-white/10 rounded-3xl p-8 shadow-2xl">

          {/* Étape Email OTP */}
          {emailOtpRequired && (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="flex flex-col items-center gap-3 p-5 bg-cyan-500/10 rounded-2xl border border-cyan-500/20 text-center">
                <div className="w-12 h-12 rounded-xl bg-cyan-500/20 flex items-center justify-center">
                  <Mail className="w-6 h-6 text-cyan-400" />
                </div>
                <p className="text-sm text-slate-300">
                  {t('auth.emailOtpInstructions', 'Un code de vérification a été envoyé à votre adresse email. Saisissez-le ci-dessous.')}
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">
                  {t('auth.emailOtpCode', 'Code reçu par email')}
                </label>
                <div className="relative">
                  <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                  <input
                    type="text" value={emailOtp}
                    onChange={e => { setEmailOtp(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); setInfo(''); }}
                    placeholder="000000" maxLength={6} autoFocus inputMode="numeric"
                    disabled={locked}
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/20 text-2xl tracking-[0.5em] font-mono text-center transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </div>
              </div>

              {error && (
                <div role="alert" className="bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl px-4 py-3 text-sm">
                  {error}
                </div>
              )}

              {info && !error && (
                <div role="status" className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 rounded-xl px-4 py-3 text-sm">
                  {info}
                </div>
              )}

              <button
                type="submit" disabled={loading || locked || emailOtp.length !== 6}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 text-white font-bold text-base hover:from-cyan-400 hover:to-violet-500 transition-all duration-300 shadow-[0_0_25px_-5px_rgba(34,211,238,0.4)] hover:shadow-[0_0_35px_-5px_rgba(34,211,238,0.6)] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {loading
                  ? <><span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" /> {t('auth.verifying')}</>
                  : <><Shield className="w-5 h-5" /> {t('auth.verifyCode')}</>}
              </button>

              <button
                type="button"
                onClick={() => runLogin({ resend: true })}
                disabled={loading || locked || resendIn > 0}
                className="w-full py-2.5 rounded-xl border border-cyan-500/30 text-cyan-300 hover:text-white hover:border-cyan-400/60 text-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                {resendIn > 0
                  ? t('auth.resendCodeIn', { s: resendIn, defaultValue: 'Renvoyer un code ({{s}} s)' })
                  : t('auth.resendCode', 'Renvoyer un code')}
              </button>

              <button
                type="button"
                onClick={backToLogin}
                className="w-full py-2.5 rounded-xl border border-white/10 text-slate-400 hover:text-white hover:border-white/20 text-sm transition-all"
              >
                {t('auth.backToLogin')}
              </button>
            </form>
          )}

          {/* Étape 1 — Email + mot de passe */}
          {!twoFactorRequired && !emailOtpRequired && (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">
                  {t('auth.email')}
                </label>
                <input
                  type="email" name="email" value={formData.email}
                  onChange={handleChange} required autoComplete="email"
                  placeholder={t('auth.emailPlaceholder')}
                  className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/20 transition-all"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">
                  {t('auth.password')}
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'} name="password"
                    value={formData.password} onChange={handleChange} required
                    autoComplete="current-password" placeholder="••••••••"
                    className="w-full px-4 py-3 pr-12 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/20 transition-all"
                  />
                  <button
                    type="button" onClick={() => setShowPassword(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
                <p className="mt-2 text-right text-sm">
                  <Link to="/forgot-password" className="text-cyan-400 hover:text-cyan-300 transition-colors">{t('auth.forgotPassword')}</Link>
                </p>
              </div>

              {error && (
                <div className="bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl px-4 py-3 text-sm">
                  {error}
                </div>
              )}

              <button
                type="submit" disabled={loading}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 text-white font-bold text-base hover:from-cyan-400 hover:to-violet-500 transition-all duration-300 shadow-[0_0_25px_-5px_rgba(34,211,238,0.4)] hover:shadow-[0_0_35px_-5px_rgba(34,211,238,0.6)] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {loading
                  ? <><span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" /> {t('auth.signingIn')}</>
                  : <><LogIn className="w-5 h-5" /> {t('auth.loginBtn')}</>}
              </button>

              <p className="text-center text-sm text-slate-400">
                {t('auth.noAccount')}{' '}
                <Link to="/register" state={location.state} className="text-cyan-400 hover:text-cyan-300 transition-colors font-medium">
                  {t('auth.register')}
                </Link>
              </p>
            </form>
          )}

          {/* Étape 2 — Code 2FA */}
          {twoFactorRequired && !emailOtpRequired && (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="flex flex-col items-center gap-3 p-5 bg-cyan-500/10 rounded-2xl border border-cyan-500/20 text-center">
                <div className="w-12 h-12 rounded-xl bg-cyan-500/20 flex items-center justify-center">
                  <Shield className="w-6 h-6 text-cyan-400" />
                </div>
                <p className="text-sm text-slate-300">
                  {t('auth.twoFactorInstructions')}
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">
                  {t('auth.verificationCode')}
                </label>
                <div className="relative">
                  <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                  <input
                    type="text" value={twoFactorCode}
                    onChange={e => { setTwoFactorCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
                    placeholder="000000" maxLength={6} autoFocus inputMode="numeric"
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/20 text-2xl tracking-[0.5em] font-mono text-center transition-all"
                  />
                </div>
              </div>

              {error && (
                <div className="bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl px-4 py-3 text-sm">
                  {error}
                </div>
              )}

              <button
                type="submit" disabled={loading || twoFactorCode.length !== 6}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 text-white font-bold text-base hover:from-cyan-400 hover:to-violet-500 transition-all duration-300 shadow-[0_0_25px_-5px_rgba(34,211,238,0.4)] hover:shadow-[0_0_35px_-5px_rgba(34,211,238,0.6)] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {loading
                  ? <><span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" /> {t('auth.verifying')}</>
                  : <><Shield className="w-5 h-5" /> {t('auth.verifyCode')}</>}
              </button>

              <button
                type="button"
                onClick={() => runLogin({ resend: true })}
                disabled={loading || locked}
                className="w-full py-2.5 rounded-xl border border-cyan-500/30 text-cyan-300 hover:text-white hover:border-cyan-400/60 text-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                <Mail className="w-4 h-4" />
                {t('auth.confirmByEmail', 'Confirmer par email')}
              </button>

              <button
                type="button"
                onClick={backToLogin}
                className="w-full py-2.5 rounded-xl border border-white/10 text-slate-400 hover:text-white hover:border-white/20 text-sm transition-all"
              >
                {t('auth.backToLogin')}
              </button>
            </form>
          )}
        </div>

        {/* Footer minimal */}
        <p className="text-center text-xs text-slate-600 mt-6">
          © {new Date().getFullYear()} GSMFACILE — {t('auth.secureService')}
        </p>
      </div>
      </div>
    </div>
  );
};

export default LoginPage;
