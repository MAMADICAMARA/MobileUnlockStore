// src/pages/admin/AdminSupportPage.jsx — demandes des clients : lire, répondre, fermer
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import Conversation from '../../components/support/Conversation';
import TicketStatus from '../../components/support/TicketStatus';
import Pagination from '../../components/admin/Pagination';
import adminService from '../../services/adminService';

const STATUSES = ['Ouvert', 'Répondu', 'Fermé'];
const formatDate = (date) => new Date(date).toLocaleDateString('fr-FR');
const clientOf = (ticket) => ticket.user?.name || ticket.user?.email || 'Compte supprimé';

const AdminSupportPage = () => {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const { data } = await adminService.getAllTickets({ page, ...(status ? { status } : {}) });
      setResult(data);
    } catch (err) {
      setError(err.message);
    }
  }, [page, status]);
  useEffect(() => { load(); }, [load]);

  const show = async (id) => {
    try {
      const { data } = await adminService.getTicketById(id);
      setOpen(data.data);
    } catch (err) {
      toast.error(err.message);
    }
  };
  const reply = async (message) => {
    const { data } = await adminService.replyToTicket(open._id, message);
    setOpen(data.data);
    load();
  };
  const changeStatus = async (next) => {
    try {
      const { data } = await adminService.updateTicketStatus(open._id, next);
      setOpen(data.data);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  if (open) {
    const closed = open.status === 'Fermé';
    return (
      <div className="space-y-5">
        <button type="button" onClick={() => setOpen(null)} className="text-sm text-cyan-400 hover:text-cyan-300">← Toutes les demandes</button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="break-words text-xl font-bold text-white">{open.subject}</h1>
            <p className="text-sm text-slate-400">{clientOf(open)}{open.user?.email ? ` · ${open.user.email}` : ''}</p>
          </div>
          <div className="flex items-center gap-3">
            <TicketStatus status={open.status} />
            <button type="button" onClick={() => changeStatus(closed ? 'Ouvert' : 'Fermé')} className="rounded-lg border border-white/20 px-3 py-1.5 text-sm text-slate-200 hover:bg-white/10">
              {closed ? 'Rouvrir' : 'Fermer la demande'}
            </button>
          </div>
        </div>
        <Conversation ticket={open} me="admin" onReply={reply} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white sm:text-3xl">Gestion du Support</h1>
      <select aria-label="Filtrer par statut" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}
        className="rounded-lg border border-white/10 bg-slate-900 p-2 text-sm text-white">
        <option value="">Toutes les demandes</option>
        {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>

      {error && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-300">{error}</p>}
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/5">
        {!result && !error && <p className="p-6 text-slate-400">Chargement…</p>}
        {result?.data.length === 0 && <p className="p-8 text-center text-slate-400">Aucune demande.</p>}
        <ul className="divide-y divide-white/10">
          {result?.data.map((ticket) => (
            <li key={ticket._id}>
              <button type="button" onClick={() => show(ticket._id)} className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-white/5">
                <span className="min-w-0">
                  <span className="block truncate font-medium text-white">{ticket.subject}</span>
                  <span className="block truncate text-sm text-slate-400">{clientOf(ticket)} · {formatDate(ticket.lastUpdate)}</span>
                </span>
                <TicketStatus status={ticket.status} />
              </button>
            </li>
          ))}
        </ul>
      </div>
      <Pagination info={result?.pagination} onPage={setPage} />
    </div>
  );
};

export default AdminSupportPage;
