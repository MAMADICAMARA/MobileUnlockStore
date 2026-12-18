// src/pages/client/TicketsPage.jsx — liste des demandes au support
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import TicketStatus from '../../components/support/TicketStatus';
import { useAccountPath } from '../../hooks/useAccountPath';
import supportService from '../../services/supportService';

const TicketsPage = () => {
  const { t, i18n } = useTranslation();
  const base = useAccountPath();
  const [tickets, setTickets] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const { data } = await supportService.getTickets();
      setTickets(data);
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const formatDate = (date) => new Date(date).toLocaleDateString(i18n.language?.startsWith('en') ? 'en-GB' : 'fr-FR');

  return (
    <div className="mx-auto w-full max-w-4xl p-4 sm:p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-white sm:text-3xl">{t('tickets.title')}</h1>
        <Link to={`${base}/support`} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">{t('tickets.createBtn')}</Link>
      </div>

      {error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-300">
          {error}
          <button type="button" onClick={load} className="rounded-lg border border-red-400/30 px-3 py-1.5 hover:bg-red-500/10">{t('common.retry')}</button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/5">
          {tickets === null && <p className="p-6 text-slate-400">{t('common.loading')}</p>}
          {tickets?.length === 0 && <p className="p-8 text-center text-slate-400">{t('tickets.empty')}</p>}
          <ul className="divide-y divide-white/10">
            {tickets?.map((ticket) => (
              <li key={ticket._id}>
                <Link to={`${base}/tickets/${ticket._id}`} className="flex items-center justify-between gap-3 p-4 hover:bg-white/5">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-white">{ticket.subject}</span>
                    <span className="block text-sm text-slate-400">{t('tickets.updated', { date: formatDate(ticket.lastUpdate) })}</span>
                  </span>
                  <TicketStatus status={ticket.status} />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export default TicketsPage;
