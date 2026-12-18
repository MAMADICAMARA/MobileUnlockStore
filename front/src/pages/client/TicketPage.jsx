// src/pages/client/TicketPage.jsx — une conversation avec le support
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import Conversation from '../../components/support/Conversation';
import TicketStatus from '../../components/support/TicketStatus';
import { useAccountPath } from '../../hooks/useAccountPath';
import supportService from '../../services/supportService';

const TicketPage = () => {
  const { t } = useTranslation();
  const { ticketId } = useParams();
  const base = useAccountPath();
  const [ticket, setTicket] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    supportService.getTicket(ticketId)
      .then(({ data }) => { if (current) setTicket(data); })
      .catch((err) => { if (current) setError(err.message); });
    return () => { current = false; };
  }, [ticketId]);

  const reply = async (message) => {
    const { data } = await supportService.replyToTicket(ticketId, message);
    setTicket(data);
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 p-4 sm:p-6">
      <Link to={`${base}/tickets`} className="text-sm text-cyan-400 hover:text-cyan-300">← {t('tickets.title')}</Link>
      {error && <p role="alert" className="rounded-2xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-300">{error}</p>}
      {!ticket && !error && <p className="text-slate-400">{t('common.loading')}</p>}
      {ticket && (
        <>
          <div className="flex items-start justify-between gap-3">
            <h1 className="min-w-0 break-words text-xl font-bold text-white sm:text-2xl">{ticket.subject}</h1>
            <TicketStatus status={ticket.status} />
          </div>
          <Conversation ticket={ticket} me="client" onReply={reply} />
        </>
      )}
    </div>
  );
};

export default TicketPage;
