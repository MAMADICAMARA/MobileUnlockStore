// Licences délivrées aux clients.
import { useCallback, useEffect, useState } from 'react';
import adminService from '../../services/adminService';
import Pagination from '../../components/admin/Pagination';

const formatDate = (d) => new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const isExpired = (license) => Boolean(license.expiryDate) && new Date(license.expiryDate) < new Date();

const AdminLicensesPage = () => {
  const [licenses, setLicenses] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await adminService.getAllLicenses({ page });
      setLicenses(data.data || []);
      setPagination(data.pagination);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      <h1 className="text-2xl font-bold text-white sm:text-3xl">Licences délivrées</h1>
      <div className="overflow-hidden rounded-xl border border-gray-100 bg-white shadow-md dark:border-white/10 dark:bg-slate-800">
        {loading ? (
          <p className="p-12 text-center text-gray-500 dark:text-gray-400">Chargement…</p>
        ) : error ? (
          <div className="space-y-3 p-12 text-center">
            <p role="alert" className="text-red-600 dark:text-red-400">{error}</p>
            <button type="button" onClick={load} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">Réessayer</button>
          </div>
        ) : licenses.length === 0 ? (
          <p className="p-12 text-center text-gray-500 dark:text-gray-400">Aucune licence délivrée pour le moment.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-left text-sm dark:divide-white/10">
              <thead className="bg-gray-50 text-xs uppercase tracking-wider text-gray-500 dark:bg-white/5 dark:text-gray-400">
                <tr>{['Client', 'Produit', 'Clé', 'Expiration'].map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-gray-200 text-gray-800 dark:divide-white/10 dark:text-gray-200">
                {licenses.map((license) => (
                  <tr key={license._id}>
                    <td className="px-4 py-3">{license.user?.name || license.user?.email || 'Compte supprimé'}</td>
                    <td className="px-4 py-3">{license.productName}</td>
                    <td className="break-all px-4 py-3 font-mono text-xs">{license.key}</td>
                    <td className={`px-4 py-3 ${isExpired(license) ? 'text-red-600 dark:text-red-400' : ''}`}>
                      {license.expiryDate ? `${formatDate(license.expiryDate)}${isExpired(license) ? ' (expirée)' : ''}` : 'Sans limite'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Pagination info={pagination} onPage={setPage} />
    </div>
  );
};

export default AdminLicensesPage;
