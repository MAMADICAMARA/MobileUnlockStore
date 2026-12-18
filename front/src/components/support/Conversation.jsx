// Messages d'un ticket et réponse. Utilisé par le client et par l'administration.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

const when = (date, lang) => new Date(date).toLocaleString(lang === 'en' ? 'en-GB' : 'fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

/** `me` : 'client' ou 'admin'. `onReply(texte)` envoie le message ; en cas d'échec le texte reste dans le champ. */
const Conversation = ({ ticket, me, onReply }) => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.slice(0, 2);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const send = async (e) => {
    e.preventDefault();
    if (!message.trim()) return;
    setBusy(true);
    setError('');
    try {
      await onReply(message.trim());
      setMessage('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <ul className="space-y-3">
        {ticket.messages.map((m) => {
          const mine = m.sender === me;
          return (
            <li key={m._id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-2xl border px-4 py-3 ${mine ? 'border-cyan-500/30 bg-cyan-500/10' : 'border-white/10 bg-white/5'}`}>
                <p className="mb-1 text-xs text-slate-400">
                  <span className="font-semibold text-slate-200">{m.sender === 'admin' ? t('tickets.team') : t(mine ? 'tickets.you' : 'tickets.client')}</span>
                  {' · '}{when(m.date, lang)}
                </p>
                <p className="whitespace-pre-wrap break-words text-sm text-slate-100">{m.content}</p>
              </div>
            </li>
          );
        })}
      </ul>

      <form onSubmit={send} className="space-y-3">
        {me === 'client' && ticket.status === 'Fermé' && <p className="text-sm text-slate-400">{t('tickets.closedHint')}</p>}
        <label htmlFor="reply" className="block text-sm font-medium text-slate-300">{t('tickets.reply')}</label>
        <textarea id="reply" rows="4" maxLength={5000} required disabled={busy} value={message} onChange={(e) => setMessage(e.target.value)}
          className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-white focus:border-cyan-500/50 focus:outline-none focus:ring-1 focus:ring-cyan-500/50" />
        {error && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}
        <button type="submit" disabled={busy || !message.trim()} className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
          {busy ? t('tickets.submitting') : t('tickets.submit')}
        </button>
      </form>
    </div>
  );
};

export default Conversation;
