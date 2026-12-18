// Mot de passe oublié, en deux pages :
//  - /forgot-password      : demander le lien ;
//  - /reset-password#jeton : choisir le nouveau mot de passe. Le jeton est après « # » : il n'est envoyé
//    à aucun serveur avec l'adresse de la page, et il est retiré de la barre d'adresse dès l'ouverture.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SitePage from '../../components/layout/SitePage';
import authService from '../../services/authService';

const MIN_LENGTH = 6;
const inputClass = 'mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-gray-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60 dark:border-white/20 dark:bg-slate-900 dark:text-white';
const buttonClass = 'w-full rounded-lg bg-blue-600 px-4 py-2.5 font-medium text-white hover:bg-blue-700 disabled:opacity-60';

const Field = ({ id, label, ...input }) => (
  <div>
    <label htmlFor={id} className="block text-sm font-medium text-gray-700 dark:text-gray-200">{label}</label>
    <input id={id} required className={inputClass} {...input} />
  </div>
);

const ResetPasswordPage = ({ withToken = false }) => {
  const { t } = useTranslation();
  const [token] = useState(() => (withToken ? window.location.hash.slice(1) : ''));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (withToken) window.history.replaceState(window.history.state, '', window.location.pathname);
  }, [withToken]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (withToken && password !== confirmation) { setError(t('reset.mismatch')); return; }
    setBusy(true);
    try {
      if (withToken) await authService.resetPassword(token, password);
      else await authService.forgotPassword(email.trim());
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const linkMissing = withToken && !token;
  return (
    <SitePage>
    <div className="flex items-center justify-center px-4 py-16">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-gray-200 bg-white p-6 shadow-lg dark:border-white/10 dark:bg-slate-800 sm:p-8">
        <h1 className="text-center text-2xl font-bold text-gray-900 dark:text-white">{t(withToken ? 'reset.newTitle' : 'reset.title')}</h1>

        {(error || linkMissing) && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300">
            {error || t('reset.linkMissing')}
          </p>
        )}

        {done ? (
          <p role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800 dark:border-green-800 dark:bg-green-900/20 dark:text-green-300">
            {t(withToken ? 'reset.changed' : 'reset.sent')}
          </p>
        ) : !linkMissing && (
          <form onSubmit={submit} className="space-y-5">
            {withToken ? (
              <>
                <Field id="new-password" type="password" label={t('reset.newPassword')} autoComplete="new-password" minLength={MIN_LENGTH}
                  value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} />
                <Field id="confirm-password" type="password" label={t('reset.confirm')} autoComplete="new-password" minLength={MIN_LENGTH}
                  value={confirmation} onChange={(e) => setConfirmation(e.target.value)} disabled={busy} />
              </>
            ) : (
              <>
                <p className="text-sm text-gray-600 dark:text-gray-300">{t('reset.explain')}</p>
                <Field id="email" type="email" label={t('reset.email')} autoComplete="email"
                  value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy} />
              </>
            )}
            <button type="submit" disabled={busy} className={buttonClass}>
              {busy ? t('reset.wait') : t(withToken ? 'reset.save' : 'reset.send')}
            </button>
          </form>
        )}

        <p className="space-x-4 text-center text-sm">
          {withToken && !done && <Link to="/forgot-password" className="font-medium text-blue-600 hover:underline dark:text-cyan-400">{t('reset.again')}</Link>}
          <Link to="/login" className="font-medium text-blue-600 hover:underline dark:text-cyan-400">{t('reset.back')}</Link>
        </p>
      </div>
    </div>
    </SitePage>
  );
};

export default ResetPasswordPage;
