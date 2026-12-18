// src/pages/auth/RegisterPage.jsx
import { useState, useRef, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Eye, EyeOff, UserPlus, Smartphone, User, Mail, Lock, CheckCircle2, Phone, Globe, ArrowLeft, ShieldCheck, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import authService from '../../services/authService';
import { useNotification } from '../../context/NotificationContext';
import CountrySelector from '../../components/ui/CountrySelector';

const RegisterPage = () => {
  const navigate = useNavigate();
  const location = useLocation(); // service à commander, transmis à la page de connexion
  const { showNotification } = useNotification();
  const { t, i18n } = useTranslation();

  const [name, setName]                             = useState('');
  const [email, setEmail]                           = useState('');
  const [password, setPassword]                     = useState('');
  const [confirmPassword, setConfirmPassword]       = useState('');
  const [phone, setPhone]                           = useState('');
  const [country, setCountry]                       = useState('');
  const [language, setLanguage]                     = useState(i18n.language === 'en' ? 'en' : 'fr');
  const [showPassword, setShowPassword]             = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError]                           = useState('');
  const [success, setSuccess]                       = useState('');
  const [loading, setLoading]                       = useState(false);

  // Vérification email
  const [verifyStep, setVerifyStep]   = useState(false); // modal visible
  const [verificationId, setVerificationId] = useState(null);
  const [verifyCode, setVerifyCode]   = useState('');
  const [verifyError, setVerifyError] = useState('');
  const [verifyLoading, setVerifyLoading]   = useState(false);
  const [resendLoading, setResendLoading]   = useState(false);
  const verifyInputRef = useRef(null);

  const validateEmail = (v) => /.+@.+\..+/.test(v);
  const validatePassword = (v) => ({
    length:    v.length >= 6,
    uppercase: /[A-Z]/.test(v),
    number:    /[0-9]/.test(v),
    match:     v === confirmPassword && v !== '',
  });

  // Auto-focus sur le champ code quand le modal s'ouvre
  useEffect(() => {
    if (verifyStep && verifyInputRef.current) {
      setTimeout(() => verifyInputRef.current?.focus(), 100);
    }
  }, [verifyStep]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      if (!validateEmail(email)) throw new Error(t('auth.invalidEmail'));

      const v = validatePassword(password);
      if (!v.length || !v.uppercase || !v.number)
        throw new Error(t('auth.weakPassword'));

      if (password !== confirmPassword)
        throw new Error(t('auth.passwordMismatch'));

      const res = await authService.register({ name, email, password, phone: phone || undefined, country: country || undefined, language });

      if (res.data?.emailVerificationRequired) {
        setVerificationId(res.data.verificationId);
        setVerifyCode('');
        setVerifyError('');
        setVerifyStep(true);
      }
    } catch (err) {
      const msg = err.response?.data?.message || err.message || "Erreur lors de l'inscription.";
      setError(msg);
      showNotification('error', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    if (verifyCode.length !== 6) return;
    setVerifyError('');
    setVerifyLoading(true);
    try {
      await authService.verifyEmail(verificationId, verifyCode);
      setSuccess(t('auth.emailVerifySuccess'));
      showNotification('success', t('auth.registerSuccess'));
      setVerifyStep(false);
      setTimeout(() => navigate('/login', { state: location.state }), 1500);
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Code invalide.';
      setVerifyError(msg);
    } finally {
      setVerifyLoading(false);
    }
  };

  const handleResend = async () => {
    setResendLoading(true);
    setVerifyError('');
    try {
      const res = await authService.register({ name, email, password, phone: phone || undefined, country: country || undefined, language });
      // Chaque envoi crée un nouvel identifiant : l'ancien ne marche plus.
      if (res.data?.verificationId) setVerificationId(res.data.verificationId);
      showNotification('success', 'Nouveau code envoyé !');
      setVerifyCode('');
    } catch (err) {
      setVerifyError(err.response?.data?.message || err.message || 'Erreur lors du renvoi.');
    } finally {
      setResendLoading(false);
    }
  };

  const passwordValidation = validatePassword(password);
  const checks = [
    { labelKey: 'auth.check6chars',    ok: passwordValidation.length },
    { labelKey: 'auth.checkUppercase', ok: passwordValidation.uppercase },
    { labelKey: 'auth.checkNumber',    ok: passwordValidation.number },
  ];

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col px-4 relative overflow-hidden">

      {/* ── Modal vérification email ── */}
      {verifyStep && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-sm bg-slate-900 border border-white/10 rounded-3xl shadow-2xl p-8 relative">

            {/* Icône */}
            <div className="flex justify-center mb-5">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-violet-500/20 border border-white/10 flex items-center justify-center">
                <ShieldCheck className="w-7 h-7 text-cyan-400" />
              </div>
            </div>

            <h2 className="text-xl font-bold text-white text-center mb-1">
              {t('auth.emailVerifyTitle')}
            </h2>
            <p className="text-sm text-slate-400 text-center mb-1">
              {t('auth.emailVerifySubtitle')}
            </p>
            <p className="text-sm text-cyan-400 font-medium text-center mb-5 break-all">{email}</p>
            <p className="text-xs text-slate-500 text-center mb-6">
              {t('auth.emailVerifyInstructions')}
            </p>

            <form onSubmit={handleVerify} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">
                  {t('auth.emailVerifyCode')}
                </label>
                <input
                  ref={verifyInputRef}
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={verifyCode}
                  onChange={e => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder={t('auth.emailVerifyCodePlaceholder')}
                  disabled={verifyLoading}
                  className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white text-center text-2xl font-bold tracking-[0.5em] placeholder:text-slate-600 placeholder:text-base placeholder:tracking-normal focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/20 disabled:opacity-50 transition-all"
                />
              </div>

              {verifyError && (
                <div className="bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl px-4 py-2.5 text-sm">
                  {verifyError}
                </div>
              )}

              <button
                type="submit"
                disabled={verifyLoading || verifyCode.length !== 6}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 text-white font-bold text-base hover:from-cyan-400 hover:to-violet-500 transition-all duration-300 shadow-[0_0_25px_-5px_rgba(34,211,238,0.4)] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {verifyLoading
                  ? <><span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" /> {t('auth.emailVerifying')}</>
                  : <><CheckCircle2 className="w-5 h-5" /> {t('auth.emailVerifyBtn')}</>}
              </button>
            </form>

            <button
              onClick={handleResend}
              disabled={resendLoading}
              className="mt-4 w-full flex items-center justify-center gap-2 text-sm text-slate-400 hover:text-cyan-400 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${resendLoading ? 'animate-spin' : ''}`} />
              {resendLoading ? t('auth.emailVerifyResending') : t('auth.emailVerifyResend')}
            </button>
          </div>
        </div>
      )}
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
          <p className="text-slate-400 text-sm mt-2">{t('auth.register')}</p>
        </div>

        {/* Carte principale */}
        <div className="bg-white/5 backdrop-blur-xl border border-white/10 rounded-3xl p-8 shadow-2xl">

          {/* Badge */}
          <div className="flex items-center justify-center mb-6">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/10 text-cyan-400 text-xs font-medium border border-cyan-500/20">
              <UserPlus className="w-3.5 h-3.5" /> {t('auth.newAccount')}
            </span>
          </div>

          {error && (
            <div className="bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl px-4 py-3 text-sm mb-5">
              {error}
            </div>
          )}

          {success && (
            <div className="bg-green-500/10 border border-green-500/20 text-green-400 rounded-xl px-4 py-3 text-sm mb-5 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {success}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Nom */}
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">{t('auth.fullName')}</label>
              <div className="relative group">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 group-focus-within:text-cyan-400 transition-colors pointer-events-none" />
                <input
                  type="text" value={name} onChange={e => setName(e.target.value)}
                  placeholder="Jean Dupont" required disabled={loading || !!success}
                  className="w-full pl-10 pr-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/20 disabled:opacity-50 transition-all"
                />
              </div>
            </div>

            {/* Téléphone */}
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">{t('auth.phone')}</label>
              <div className="relative group">
                <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 group-focus-within:text-cyan-400 transition-colors pointer-events-none" />
                <input
                  type="tel" value={phone} onChange={e => setPhone(e.target.value)}
                  placeholder="+33 6 12 34 56 78" disabled={loading || !!success}
                  className="w-full pl-10 pr-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/20 disabled:opacity-50 transition-all"
                />
              </div>
            </div>

            {/* Pays */}
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">
                <Globe className="inline w-3.5 h-3.5 mr-1 text-slate-400" />{t('auth.country')}
              </label>
              <CountrySelector
                value={country}
                onChange={setCountry}
                placeholder={t('auth.searchCountry')}
                lang={i18n.language === 'en' ? 'en' : 'fr'}
              />
            </div>

            {/* Langue */}
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">{t('auth.language')}</label>
              <div className="flex gap-2">
                {[
                  { code: 'fr', label: 'Français', flag: '🇫🇷' },
                  { code: 'en', label: 'English',  flag: '🇬🇧' },
                ].map(({ code, label, flag }) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => { setLanguage(code); i18n.changeLanguage(code); }}
                    disabled={loading || !!success}
                    className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl border text-sm font-medium transition-all ${
                      language === code
                        ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-400'
                        : 'bg-white/5 border-white/10 text-slate-400 hover:border-white/20 hover:text-white'
                    }`}
                  >
                    <span>{flag}</span> {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Email */}
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">{t('auth.email')}</label>
              <div className="relative group">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 group-focus-within:text-cyan-400 transition-colors pointer-events-none" />
                <input
                  type="email" value={email} onChange={e => setEmail(e.target.value)}
                  placeholder="exemple@email.com" required disabled={loading || !!success}
                  className="w-full pl-10 pr-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/20 disabled:opacity-50 transition-all"
                />
              </div>
            </div>

            {/* Mot de passe */}
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">{t('auth.password')}</label>
              <div className="relative group">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 group-focus-within:text-cyan-400 transition-colors pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'} value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••" required disabled={loading || !!success}
                  className="w-full pl-10 pr-12 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/20 disabled:opacity-50 transition-all"
                />
                <button type="button" onClick={() => setShowPassword(v => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white transition-colors">
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            {/* Confirmer mot de passe */}
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">{t('auth.confirmPassword')}</label>
              <div className="relative group">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 group-focus-within:text-cyan-400 transition-colors pointer-events-none" />
                <input
                  type={showConfirmPassword ? 'text' : 'password'} value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  placeholder="••••••••" required disabled={loading || !!success}
                  className="w-full pl-10 pr-12 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/20 disabled:opacity-50 transition-all"
                />
                <button type="button" onClick={() => setShowConfirmPassword(v => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white transition-colors">
                  {showConfirmPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            {/* Checklist mot de passe */}
            {password && (
              <div className="p-3 bg-white/3 rounded-xl border border-white/10 space-y-1.5">
                <p className="text-xs text-slate-500 mb-2">{t('auth.passwordRequirements')}</p>
                {checks.map(({ labelKey, ok }) => (
                  <div key={labelKey} className="flex items-center gap-2">
                    <span className={`w-1.5 h-1.5 rounded-full transition-colors ${ok ? 'bg-cyan-400' : 'bg-slate-600'}`} />
                    <span className={`text-xs transition-colors ${ok ? 'text-cyan-400' : 'text-slate-500'}`}>{t(labelKey)}</span>
                  </div>
                ))}
              </div>
            )}

            <button
              type="submit" disabled={loading || !!success}
              className="w-full py-3.5 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 text-white font-bold text-base hover:from-cyan-400 hover:to-violet-500 transition-all duration-300 shadow-[0_0_25px_-5px_rgba(34,211,238,0.4)] hover:shadow-[0_0_35px_-5px_rgba(34,211,238,0.6)] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 mt-2"
            >
              {loading
                ? <><span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" /> {t('auth.creating')}</>
                : <><UserPlus className="w-5 h-5" /> {t('auth.registerBtn')}</>}
            </button>
          </form>

          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-white/10" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="px-4 bg-transparent text-slate-500">{t('auth.or')}</span>
            </div>
          </div>

          <p className="text-center text-sm text-slate-400">
            {t('auth.hasAccount')}{' '}
            <Link to="/login" state={location.state} className="text-cyan-400 hover:text-cyan-300 transition-colors font-medium">
              {t('auth.loginBtn')}
            </Link>
          </p>
        </div>

        <p className="text-center text-xs text-slate-600 mt-6">
          © {new Date().getFullYear()} GSMFACILE — {t('auth.secureService')}
        </p>
      </div>
      </div>
    </div>
  );
};

export default RegisterPage;
