// src/pages/client/SupportPage.jsx — nouvelle demande au support
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useAccountPath } from '../../hooks/useAccountPath';
import supportService from '../../services/supportService';

const inputClass = 'mt-1 block w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2.5 text-white focus:border-cyan-500/50 focus:outline-none focus:ring-1 focus:ring-cyan-500/50';

const SupportPage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const base = useAccountPath();
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await supportService.createTicket({ subject, message });
      toast.success(t('tickets.success'));
      navigate(`${base}/tickets/${data._id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl p-4 sm:p-6">
      <h1 className="mb-6 text-2xl font-bold text-white sm:text-3xl">{t('nav.support')}</h1>
      <form onSubmit={submit} className="space-y-5 rounded-2xl border border-white/10 bg-white/5 p-5 sm:p-8">
        <div>
          <label htmlFor="subject" className="block text-sm font-medium text-slate-300">{t('tickets.subject')}</label>
          <input type="text" id="subject" value={subject} onChange={(e) => setSubject(e.target.value)} required minLength={3} maxLength={200} className={inputClass} />
        </div>
        <div>
          <label htmlFor="message" className="block text-sm font-medium text-slate-300">{t('tickets.message')}</label>
          <textarea id="message" rows="6" value={message} onChange={(e) => setMessage(e.target.value)} required maxLength={5000} className={inputClass} />
        </div>
        {error && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}
        <button type="submit" disabled={busy} className="w-full rounded-xl bg-blue-600 px-4 py-3 font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
          {busy ? t('tickets.submitting') : t('tickets.submit')}
        </button>
      </form>
    </div>
  );
};

export default SupportPage;
