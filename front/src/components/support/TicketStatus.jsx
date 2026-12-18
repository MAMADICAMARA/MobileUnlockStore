import { useTranslation } from 'react-i18next';

const STYLES = {
  'Ouvert':  'border-blue-500/30 bg-blue-500/15 text-blue-300',
  'Répondu': 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  'Fermé':   'border-slate-500/30 bg-slate-500/15 text-slate-300',
};

const TicketStatus = ({ status }) => {
  const { t } = useTranslation();
  return (
    <span className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold ${STYLES[status] || STYLES['Fermé']}`}>
      {t(`tickets.status.${status}`, { defaultValue: status })}
    </span>
  );
};

export default TicketStatus;
