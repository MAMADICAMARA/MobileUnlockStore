// Paiements en ligne : ce qui a été payé, ce qui a été crédité, et ce qu'un admin doit trancher.
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Eye } from 'lucide-react';
import adminService from '../../services/adminService';
import Dialog from '../../components/ui/Dialog';
import Pagination from '../../components/admin/Pagination';
import { formatMoney } from '../../utils/money';

const formatDate = (d) => (d ? new Date(d).toLocaleString('fr-FR') : '—');

const STATUS_META = {
  pending:   { label: 'En attente', color: 'bg-yellow-100 text-yellow-700' },
  completed: { label: 'Complété',   color: 'bg-green-100 text-green-700' },
  failed:    { label: 'Échoué',     color: 'bg-red-100 text-red-700' },
  cancelled: { label: 'Annulé',     color: 'bg-gray-100 text-gray-600' },
};

const needsReview = (tx) => Boolean(tx.reviewReason) && !tx.reviewClosedAt && !tx.credited;
// Sans taux de conversion, le montant en FG n'est pas connu : seule une recharge manuelle est possible.
const creditable = (tx) => Boolean(tx.exchangeRate) || /^(GNF|FG)$/.test(tx.currency);
const creditOf = (tx) => (tx.credited ? formatMoney(tx.amountCredited) : 'Non crédité');
const field = 'px-3 py-2 border border-gray-300 bg-white text-gray-900 dark:border-white/10 dark:bg-slate-800 dark:text-white rounded-lg text-sm';

const PaymentTransactionsPage = () => {
  const [result, setResult] = useState({ data: [], stats: [], toReview: 0, pagination: null });
  const [providers, setProviders] = useState([]);
  const [filters, setFilters] = useState({ providerId: '', status: '', review: '', page: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== ''));
      const { data } = await adminService.getAllPaymentTransactions({ ...params, limit: 50 });
      setResult(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    adminService.getPaymentProviders().then((res) => setProviders(res.data?.data || [])).catch((err) => setError(err.message));
  }, []);

  const filterBy = (change) => setFilters((f) => ({ ...f, ...change, page: 1 }));
  const statOf = (status) => result.stats.find((s) => s._id === status) || { count: 0, amount: 0 };
  const total = result.stats.reduce((n, s) => n + s.count, 0);

  const onReviewed = (message) => {
    setSelected(null);
    setNotice(message);
    load();
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl sm:text-3xl font-bold text-white">Historique des transactions</h1>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <StatCard label="Total" value={total} />
        <StatCard label="Complétées" value={statOf('completed').count} />
        <StatCard label="Échouées" value={statOf('failed').count} />
        <StatCard label="Crédité aux clients" value={formatMoney(result.stats.reduce((n, s) => n + s.amount, 0))} />
      </div>

      {result.toReview > 0 && !filters.review && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle className="h-5 w-5 flex-shrink-0" />
          <p className="min-w-0 flex-1">{result.toReview} paiement(s) reçu(s) mais non crédité(s) : une vérification est nécessaire.</p>
          <button type="button" onClick={() => setFilters({ providerId: '', status: '', review: '1', page: 1 })}
            className="rounded-lg bg-amber-600 px-3 py-1.5 font-medium text-white hover:bg-amber-700">Voir</button>
        </div>
      )}
      {notice && <p role="status" className="rounded-xl bg-green-50 p-4 text-sm text-green-700 dark:bg-green-500/10 dark:text-green-300">{notice}</p>}

      <div className="flex flex-wrap gap-3">
        <select aria-label="Service de paiement" className={field} value={filters.providerId} onChange={(e) => filterBy({ providerId: e.target.value })}>
          <option value="">Tous les services de paiement</option>
          {providers.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
        </select>
        <select aria-label="Statut" className={field} value={filters.status} onChange={(e) => filterBy({ status: e.target.value })}>
          <option value="">Tous les statuts</option>
          {Object.entries(STATUS_META).map(([value, meta]) => <option key={value} value={value}>{meta.label}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-gray-300">
          <input type="checkbox" checked={filters.review === '1'} onChange={(e) => filterBy({ review: e.target.checked ? '1' : '' })} />
          À vérifier ({result.toReview})
        </label>
      </div>

      <div className="bg-white dark:bg-slate-800 shadow-md rounded-xl overflow-hidden border border-gray-100 dark:border-white/10">
        {loading ? (
          <p className="p-12 text-center text-gray-500 dark:text-gray-400">Chargement…</p>
        ) : error ? (
          <div className="space-y-3 p-12 text-center">
            <p role="alert" className="text-red-600 dark:text-red-400">{error}</p>
            <button type="button" onClick={load} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">Réessayer</button>
          </div>
        ) : result.data.length === 0 ? (
          <p className="p-12 text-center text-gray-500 dark:text-gray-400">Aucune transaction à afficher.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 dark:divide-white/10">
              <thead className="bg-gray-50 dark:bg-white/5">
                <tr>
                  {['Date', 'Client', 'Service', 'Payé', 'Crédité', 'Statut', 'Référence', 'Actions'].map((h) => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-white/10">
                {result.data.map((tx) => (
                  <tr key={tx._id} className="hover:bg-gray-50 dark:hover:bg-white/5 transition">
                    <td className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">{formatDate(tx.createdAt)}</td>
                    <td className="px-4 py-3 text-sm text-gray-800 dark:text-gray-200">{tx.userId?.name || '—'}</td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300">{tx.providerId?.name || '—'}</td>
                    <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-white whitespace-nowrap">{formatMoney(tx.amountCharged, tx.currency)}</td>
                    <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 whitespace-nowrap">{creditOf(tx)}</td>
                    <td className="px-4 py-3"><StatusBadge tx={tx} /></td>
                    <td className="px-4 py-3 text-xs font-mono text-gray-500 dark:text-gray-400">{tx.internalRef}</td>
                    <td className="px-4 py-3">
                      <button type="button" onClick={() => setSelected(tx)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-blue-600 bg-blue-50 rounded-lg hover:bg-blue-100 transition">
                        <Eye className="w-3.5 h-3.5" /> Voir
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Pagination info={result.pagination} onPage={(page) => setFilters((f) => ({ ...f, page }))} />

      {selected && <TransactionDialog tx={selected} onClose={() => setSelected(null)} onReviewed={onReviewed} />}
    </div>
  );
};

const TransactionDialog = ({ tx, onClose, onReviewed }) => {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const close = async (credit) => {
    const question = credit
      ? `Créditer ${formatMoney(tx.amountCredited)} au client ?\nVérifiez d'abord chez ${tx.providerId?.name || 'le service de paiement'} que l'argent a bien été reçu.`
      : 'Classer ce paiement sans créditer le client ?';
    if (!window.confirm(question)) return;
    setSaving(true);
    setError('');
    try {
      const { data } = await adminService.closePaymentReview(tx._id, credit);
      onReviewed(data.message);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Dialog title="Détail de la transaction" onClose={onClose} className="w-[calc(100%-2rem)] sm:w-[32rem]">
      <div className="p-5 space-y-3 text-sm">
        <Row label="Référence interne" value={tx.internalRef} mono />
        <Row label="Référence du service" value={tx.providerRef || '—'} mono />
        <Row label="Client" value={tx.userId ? `${tx.userId.name} (${tx.userId.email})` : '—'} />
        <Row label="Service de paiement" value={tx.providerId?.name || '—'} />
        <Row label="Montant demandé" value={formatMoney(tx.amountRequested, tx.currency)} />
        <Row label="Frais" value={formatMoney(tx.fees?.amount ?? 0, tx.currency)} />
        <Row label="Montant payé" value={formatMoney(tx.amountCharged, tx.currency)} />
        {tx.exchangeRate && <Row label="Taux appliqué" value={`1 ${tx.currency} = ${formatMoney(tx.exchangeRate)}`} />}
        <Row label="Montant crédité" value={creditOf(tx)} />
        <Row label="Statut" value={STATUS_META[tx.status]?.label || tx.status} />
        <Row label="Créé le" value={formatDate(tx.createdAt)} />
        <Row label="Crédité le" value={formatDate(tx.creditedAt)} />
        {tx.reviewReason && (
          <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <p>{tx.reviewMessage || tx.reviewReason}</p>
            {needsReview(tx) && (
              <div className="flex flex-wrap gap-2">
                {creditable(tx) ? (
                  <button type="button" disabled={saving} onClick={() => close(true)}
                    className="rounded-lg bg-green-600 px-3 py-2 font-medium text-white hover:bg-green-700 disabled:opacity-50">Créditer {formatMoney(tx.amountCredited)}</button>
                ) : (
                  <p className="w-full">Montant en FG inconnu : si l'argent est bien reçu, utilisez « Recharger un client », puis classez ce paiement.</p>
                )}
                <button type="button" disabled={saving} onClick={() => close(false)}
                  className="rounded-lg border border-current px-3 py-2 font-medium hover:bg-black/5 disabled:opacity-50">Classer sans créditer</button>
              </div>
            )}
          </div>
        )}
        {error && <p role="alert" className="text-red-600 dark:text-red-400">{error}</p>}
      </div>
    </Dialog>
  );
};

const StatusBadge = ({ tx }) => {
  const meta = needsReview(tx)
    ? { label: 'À vérifier', color: 'bg-amber-100 text-amber-800' }
    : STATUS_META[tx.status] || { label: tx.status, color: 'bg-gray-100 text-gray-600' };
  return <span className={`inline-flex whitespace-nowrap px-2.5 py-1 rounded-full text-xs font-medium ${meta.color}`}>{meta.label}</span>;
};

const StatCard = ({ label, value }) => (
  <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-100 dark:border-white/10 p-4 shadow-sm">
    <p className="text-2xl font-bold text-gray-800 dark:text-white break-words">{value}</p>
    <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
  </div>
);

const Row = ({ label, value, mono = false }) => (
  <div className="flex justify-between gap-4">
    <span className="text-gray-500 dark:text-gray-400">{label}</span>
    <span className={`text-right text-gray-800 dark:text-gray-100 break-all ${mono ? 'font-mono text-xs' : ''}`}>{value}</span>
  </div>
);

export default PaymentTransactionsPage;
