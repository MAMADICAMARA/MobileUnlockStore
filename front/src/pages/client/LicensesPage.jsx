// src/pages/client/LicensesPage.jsx
import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Check, ChevronDown, ChevronUp, Key, Package } from 'lucide-react';
import licenseService from '../../services/licenseService';

const formatDate = (d) =>
  d ? new Date(d).toLocaleDateString('fr-FR', { year: 'numeric', month: 'long', day: 'numeric' }) : '—';

const StatusBadge = ({ expiryDate }) => {
  const { t } = useTranslation();
  if (!expiryDate) return (
    <span className="px-2 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-800">
      {t('licenses.status.active')}
    </span>
  );
  const isExpired = new Date(expiryDate) < new Date();
  return (
    <span className={`px-2 py-1 rounded-full text-xs font-semibold ${isExpired ? 'bg-red-100 text-red-800' : 'bg-green-100 text-green-800'}`}>
      {isExpired ? t('licenses.status.expired') : t('licenses.status.active')}
    </span>
  );
};

const CopyBtn = ({ value }) => {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    navigator.clipboard.writeText(String(value)).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button
      onClick={handleCopy}
      className="ml-1.5 inline-flex items-center p-1 rounded text-gray-400 hover:text-blue-600 hover:bg-blue-50 transition-colors"
      title="Copier"
    >
      {copied ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
};

const DeliveryFields = ({ fields }) => {
  const entries = Object.entries(fields || {}).filter(([, v]) => v !== null && v !== undefined && v !== '');
  if (!entries.length) return <span className="text-gray-400 italic text-xs">—</span>;

  if (entries.length === 1) {
    const [, value] = entries[0];
    return (
      <span className="inline-flex items-center font-mono text-xs text-gray-800 dark:text-gray-200 break-all">
        {String(value)}
        <CopyBtn value={value} />
      </span>
    );
  }

  return (
    <div className="space-y-1">
      {entries.map(([k, v]) => (
        <div key={k} className="flex items-center gap-1 text-xs">
          <span className="text-gray-400 shrink-0">{k}:</span>
          <span className="font-mono text-gray-800 dark:text-gray-200 break-all">{String(v)}</span>
          <CopyBtn value={v} />
        </div>
      ))}
    </div>
  );
};

const ResultRow = ({ item }) => {
  const [expanded, setExpanded] = useState(false);
  const { t } = useTranslation();
  const entries = Object.entries(item.deliveryData || {}).filter(([, v]) => v !== null && v !== undefined && v !== '');
  const hasMany = entries.length > 1;

  return (
    <tr className="hover:bg-gray-50 dark:hover:bg-slate-700/40 transition-colors">
      {/* Produit */}
      <td className="px-4 py-3">
        <div className="flex items-center gap-2">
          <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${item.isOrderResult ? 'bg-blue-100 dark:bg-blue-900/40' : 'bg-violet-100 dark:bg-violet-900/40'}`}>
            {item.isOrderResult
              ? <Package className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              : <Key className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />}
          </div>
          <span className="text-sm font-medium text-gray-900 dark:text-white">{item.productName}</span>
        </div>
      </td>

      {/* Données livrées */}
      <td className="px-4 py-3">
        {hasMany ? (
          <div>
            <div className="flex items-center gap-1 text-xs">
              <span className="text-gray-400 shrink-0">{entries[0][0]}:</span>
              <span className="font-mono text-gray-800 dark:text-gray-200 break-all">{String(entries[0][1])}</span>
              <CopyBtn value={entries[0][1]} />
            </div>
            {expanded && (
              <div className="mt-1 space-y-1 border-t border-gray-100 dark:border-slate-600 pt-1">
                {entries.slice(1).map(([k, v]) => (
                  <div key={k} className="flex items-center gap-1 text-xs">
                    <span className="text-gray-400 shrink-0">{k}:</span>
                    <span className="font-mono text-gray-800 dark:text-gray-200 break-all">{String(v)}</span>
                    <CopyBtn value={v} />
                  </div>
                ))}
              </div>
            )}
            <button
              onClick={() => setExpanded(v => !v)}
              className="mt-1 inline-flex items-center gap-0.5 text-xs text-blue-500 hover:text-blue-700"
            >
              {expanded
                ? <><ChevronUp className="w-3 h-3" /> Masquer</>
                : <><ChevronDown className="w-3 h-3" /> +{entries.length - 1} champ{entries.length > 2 ? 's' : ''}</>}
            </button>
          </div>
        ) : (
          <DeliveryFields fields={item.deliveryData} />
        )}
      </td>

      {/* Statut */}
      <td className="px-4 py-3 whitespace-nowrap">
        <StatusBadge expiryDate={item.expiryDate} />
      </td>

      {/* Activation */}
      <td className="px-4 py-3 text-sm text-gray-500 whitespace-nowrap">
        {formatDate(item.activatedAt)}
      </td>

      {/* Expiration */}
      <td className="px-4 py-3 text-sm text-gray-500 whitespace-nowrap">
        {item.expiryDate ? formatDate(item.expiryDate) : '—'}
      </td>
    </tr>
  );
};

const LicensesPage = () => {
  const { t } = useTranslation();
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    licenseService.getResults()
      .then(res => setResults(res.data || []))
      .catch(() => setError(t('common.error')))
      .finally(() => setLoading(false));
  }, [t]);

  return (
    <div>
      <h1 className="text-3xl font-bold text-blue-700 mb-6">{t('licenses.title')}</h1>

      <div className="bg-white dark:bg-slate-800 shadow-md rounded-lg overflow-hidden">
        {loading && <p className="p-4 text-sm text-gray-500">{t('common.loading')}</p>}
        {error  && <p className="p-4 text-sm text-red-500">{error}</p>}

        {!loading && !error && results.length === 0 && (
          <div className="p-8 text-center">
            <Key className="w-10 h-10 text-gray-300 mx-auto mb-3" />
            <p className="text-sm text-gray-400">{t('licenses.empty')}</p>
          </div>
        )}

        {!loading && !error && results.length > 0 && (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 dark:divide-slate-600">
              <thead className="bg-gray-50 dark:bg-slate-700">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{t('licenses.product')}</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{t('licenses.deliveryData')}</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{t('orders.statusLabel')}</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{t('licenses.activatedAt')}</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">{t('licenses.expiry')}</th>
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-slate-800 divide-y divide-gray-200 dark:divide-slate-700">
                {results.map(item => (
                  <ResultRow key={item._id} item={item} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default LicensesPage;
