// src/pages/admin/Providers.jsx
import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Zap, Pencil, Trash2, Globe2, Radio, CheckCircle2, XCircle, Loader2, Package, Bot, BotOff, X, AlertTriangle } from 'lucide-react';
import adminService from '../../services/adminService';

const StatusBadge = ({ isActive }) => (
  <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium ${
    isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-600'
  }`}>
    <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-gray-400'}`} />
    {isActive ? 'Actif' : 'Inactif'}
  </span>
);

const AutoBadge = ({ enabled }) => (
  <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium ${
    enabled ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-500'
  }`}>
    {enabled ? <Bot className="w-3 h-3" /> : <BotOff className="w-3 h-3" />}
    {enabled ? 'Auto ON' : 'Auto OFF'}
  </span>
);

const CONFIRMATIONS = [
  { key: 'balanceChecked',    label: 'J\'ai vérifié le solde du compte fournisseur et il est suffisant.' },
  { key: 'productsChecked',   label: 'J\'ai vérifié les produits associés (catalogue synchronisé, sellingPrice défini, isPublished activé).' },
  { key: 'mappingChecked',    label: 'J\'ai vérifié la correspondance des champs entre les services et les produits fournisseur.' },
  { key: 'timeoutUnderstood', label: 'Je comprends qu\'une commande sans réponse (timeout) n\'est JAMAIS renvoyée automatiquement.' },
];

const MODE_LABELS = { webhook: 'Webhook', polling: 'Polling', both: 'Les deux' };

const EMPTY_CONFIRMATIONS = Object.fromEntries(CONFIRMATIONS.map(c => [c.key, false]));

const Providers = () => {
  const navigate = useNavigate();
  const [providers, setProviders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [testingId, setTestingId] = useState(null);
  const [testResults, setTestResults] = useState({});
  const [autoModal, setAutoModal] = useState(null); // provider object or null
  const [confirmations, setConfirmations] = useState(EMPTY_CONFIRMATIONS);
  const [autoLoading, setAutoLoading] = useState(false);
  const [autoResult, setAutoResult] = useState(null); // { success, message, missing }

  const fetchProviders = async () => {
    setLoading(true);
    try {
      const res = await adminService.getAllProviders();
      setProviders(res.data?.data || []);
    } catch (err) {
      console.error('Erreur chargement fournisseurs:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchProviders(); }, []);

  const handleTest = async (id) => {
    setTestingId(id);
    setTestResults(prev => ({ ...prev, [id]: null }));
    try {
      const res = await adminService.testProviderConnection(id);
      setTestResults(prev => ({ ...prev, [id]: res.data }));
    } catch (err) {
      setTestResults(prev => ({ ...prev, [id]: { success: false, message: err.message || 'Erreur de connexion' } }));
    } finally {
      setTestingId(null);
    }
  };

  const handleToggleActive = async (provider) => {
    try {
      const res = await adminService.updateProvider(provider._id, { isActive: !provider.isActive });
      setProviders(prev => prev.map(p => p._id === provider._id ? { ...p, isActive: res.data.data.isActive } : p));
    } catch (err) {
      alert(err.message || 'Erreur lors du changement de statut.');
    }
  };

  const handleDelete = async (provider) => {
    if (!window.confirm(`Supprimer le fournisseur "${provider.name}" ?`)) return;
    try {
      await adminService.deleteProvider(provider._id);
      setProviders(prev => prev.filter(p => p._id !== provider._id));
    } catch (err) {
      alert(err.message || 'Impossible de supprimer ce fournisseur.');
    }
  };

  const openAutoModal = (provider) => {
    setAutoModal(provider);
    setConfirmations(EMPTY_CONFIRMATIONS);
    setAutoResult(null);
  };

  const closeAutoModal = () => {
    setAutoModal(null);
    setAutoResult(null);
  };

  const handleSetAutomation = async (enabled) => {
    if (!autoModal) return;
    setAutoLoading(true);
    setAutoResult(null);
    try {
      const payload = enabled
        ? { enabled: true, confirmations }
        : { enabled: false };
      const res = await adminService.setProviderAutomation(autoModal._id, payload);
      const updated = res.data?.data;
      if (updated) {
        setProviders(prev => prev.map(p => p._id === autoModal._id ? { ...p, automationEnabled: updated.automationEnabled } : p));
      }
      setAutoResult({ success: true, message: res.data?.message || 'Automatisation mise à jour.' });
    } catch (err) {
      const data = err.response?.data;
      setAutoResult({
        success: false,
        message: data?.message || err.message || 'Erreur lors de la mise à jour.',
        missing: data?.missing || [],
      });
    } finally {
      setAutoLoading(false);
    }
  };

  return (
    <>
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-800 dark:text-white">Fournisseurs API</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">Gérez les fournisseurs de déblocage automatique.</p>
        </div>
        <button
          onClick={() => navigate('/admin/providers/new')}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition font-medium text-sm">
          <Plus className="w-4 h-4" /> Ajouter un fournisseur
        </button>
      </div>

      <div className="bg-white dark:bg-slate-800 shadow-md rounded-xl overflow-hidden border border-gray-100 dark:border-white/10">
        {loading ? (
          <div className="p-12 text-center text-gray-500">Chargement...</div>
        ) : providers.length === 0 ? (
          <div className="p-12 text-center text-gray-500">
            Aucun fournisseur configuré. Les commandes seront traitées manuellement.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 dark:divide-white/10">
              <thead className="bg-gray-50 dark:bg-white/5">
                <tr>
                  {['Fournisseur', 'Environnement', 'Statut', 'Automatisation', 'Mode suivi', 'Services liés', 'Actions'].map(h => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-slate-800 divide-y divide-gray-200 dark:divide-white/10">
                {providers.map(provider => (
                  <tr key={provider._id} className="hover:bg-gray-50 dark:hover:bg-white/5 transition">
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-blue-500 to-purple-500 flex items-center justify-center flex-shrink-0 overflow-hidden">
                          {provider.logoUrl
                            ? <img src={provider.logoUrl} alt="" className="w-full h-full object-cover" />
                            : <Globe2 className="w-5 h-5 text-white" />}
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium text-gray-900 dark:text-white truncate">{provider.name}</p>
                          <p className="text-xs text-gray-400 truncate">{provider.slug}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${
                        provider.apiConfig?.environment === 'production' ? 'bg-purple-100 text-purple-700' : 'bg-amber-100 text-amber-700'
                      }`}>
                        {provider.apiConfig?.environment === 'production' ? 'Production' : 'Sandbox'}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <button onClick={() => handleToggleActive(provider)}>
                        <StatusBadge isActive={provider.isActive} />
                      </button>
                    </td>
                    <td className="px-4 py-4">
                      <button onClick={() => openAutoModal(provider)}>
                        <AutoBadge enabled={provider.automationEnabled} />
                      </button>
                    </td>
                    <td className="px-4 py-4 text-sm text-gray-600 dark:text-gray-300">
                      <span className="inline-flex items-center gap-1">
                        <Radio className="w-3.5 h-3.5" /> {MODE_LABELS[provider.trackingConfig?.mode] || '—'}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-center">
                      <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-blue-100 text-blue-700 text-sm font-bold">
                        {provider.linkedServices ?? 0}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          onClick={() => handleTest(provider._id)}
                          disabled={testingId === provider._id}
                          title="Tester la connexion"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-indigo-600 bg-indigo-50 rounded-lg hover:bg-indigo-100 transition disabled:opacity-50">
                          {testingId === provider._id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
                          Tester
                        </button>
                        <Link to={`/admin/providers/${provider._id}/catalog`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-emerald-600 bg-emerald-50 rounded-lg hover:bg-emerald-100 transition">
                          <Package className="w-3.5 h-3.5" /> Catalogue
                        </Link>
                        <Link to={`/admin/providers/${provider._id}/edit`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-blue-600 bg-blue-50 rounded-lg hover:bg-blue-100 transition">
                          <Pencil className="w-3.5 h-3.5" /> Modifier
                        </Link>
                        <button onClick={() => openAutoModal(provider)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg transition ${
                            provider.automationEnabled
                              ? 'text-blue-600 bg-blue-50 hover:bg-blue-100'
                              : 'text-gray-500 bg-gray-50 hover:bg-gray-100'
                          }`}>
                          {provider.automationEnabled ? <Bot className="w-3.5 h-3.5" /> : <BotOff className="w-3.5 h-3.5" />}
                          Auto
                        </button>
                        <button onClick={() => handleDelete(provider)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-red-600 bg-red-50 rounded-lg hover:bg-red-100 transition">
                          <Trash2 className="w-3.5 h-3.5" /> Supprimer
                        </button>
                      </div>
                      {testResults[provider._id] && (
                        <p className={`mt-1.5 text-xs flex items-center gap-1 ${testResults[provider._id].success ? 'text-emerald-600' : 'text-red-600'}`}>
                          {testResults[provider._id].success ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                          {testResults[provider._id].message}
                        </p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>

    {/* ── Modal automatisation ───────────────────────────────────── */}
    {autoModal && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-lg border border-gray-200 dark:border-white/10">
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 dark:border-white/10">
            <div className="flex items-center gap-2">
              {autoModal.automationEnabled
                ? <BotOff className="w-5 h-5 text-red-500" />
                : <Bot className="w-5 h-5 text-blue-500" />}
              <h2 className="text-base font-semibold text-gray-900 dark:text-white">
                {autoModal.automationEnabled ? 'Désactiver' : 'Activer'} l&apos;automatisation
              </h2>
            </div>
            <button onClick={closeAutoModal} className="p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-white/10 transition">
              <X className="w-4 h-4 text-gray-500" />
            </button>
          </div>

          <div className="px-6 py-5 space-y-4 max-h-[70vh] overflow-y-auto">
            <p className="text-sm text-gray-600 dark:text-gray-300">
              Fournisseur : <span className="font-semibold text-gray-900 dark:text-white">{autoModal.name}</span>
            </p>

            {/* ── Activation ── */}
            {!autoModal.automationEnabled && !autoResult && (
              <>
                {/* Prérequis de configuration (bloquants côté serveur) */}
                <div className="rounded-lg border border-blue-200 dark:border-blue-700 bg-blue-50 dark:bg-blue-900/20 p-4 space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" /> Prérequis serveur (vérifiés automatiquement)
                  </p>
                  <ul className="space-y-1.5">
                    {[
                      'Avoir cliqué "Tester la connexion" avec succès (état santé : ok).',
                      'Avoir au moins une association active : un service du site lié à un produit de ce fournisseur (via le Catalogue).',
                      'Avoir un moyen de suivi configuré : endpoint de statut (polling) ou secret webhook.',
                    ].map((req, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm text-blue-800 dark:text-blue-200">
                        <span className="mt-0.5 w-4 h-4 rounded-full bg-blue-200 dark:bg-blue-700 text-blue-700 dark:text-blue-200 flex items-center justify-center text-xs font-bold flex-shrink-0">{i + 1}</span>
                        {req}
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Confirmations manuelles (checkboxes) */}
                <div className="space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                    Confirmez également les 4 points suivants :
                  </p>
                  {CONFIRMATIONS.map(c => (
                    <label key={c.key} className="flex items-start gap-3 cursor-pointer group">
                      <input
                        type="checkbox"
                        checked={confirmations[c.key]}
                        onChange={e => setConfirmations(prev => ({ ...prev, [c.key]: e.target.checked }))}
                        className="mt-0.5 w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500 flex-shrink-0"
                      />
                      <span className="text-sm text-gray-700 dark:text-gray-300 group-hover:text-gray-900 dark:group-hover:text-white transition leading-snug">
                        {c.label}
                      </span>
                    </label>
                  ))}
                </div>
              </>
            )}

            {/* ── Désactivation ── */}
            {autoModal.automationEnabled && !autoResult && (
              <div className="flex items-start gap-3 p-3 bg-amber-50 dark:bg-amber-900/20 rounded-lg border border-amber-200 dark:border-amber-500/30">
                <AlertTriangle className="w-5 h-5 text-amber-500 flex-shrink-0 mt-0.5" />
                <p className="text-sm text-amber-800 dark:text-amber-300">
                  Les nouvelles commandes de ce fournisseur passeront en traitement manuel. Les commandes déjà en cours ne sont pas affectées.
                </p>
              </div>
            )}

            {/* ── Résultat succès ── */}
            {autoResult?.success && (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30">
                <CheckCircle2 className="w-5 h-5 flex-shrink-0 mt-0.5" />
                <p className="text-sm font-medium">{autoResult.message}</p>
              </div>
            )}

            {/* ── Résultat erreur avec prérequis manquants ── */}
            {autoResult && !autoResult.success && (
              <div className="space-y-3">
                <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-700">
                  <XCircle className="w-5 h-5 text-red-500 flex-shrink-0" />
                  <p className="text-sm font-semibold text-red-700 dark:text-red-300">{autoResult.message}</p>
                </div>
                {autoResult.missing?.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wider text-red-600 dark:text-red-400">
                      Actions à effectuer avant de réessayer :
                    </p>
                    {autoResult.missing.map((m, i) => (
                      <div key={i} className="flex items-start gap-3 p-3 bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-800 rounded-lg">
                        <span className="mt-0.5 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center text-xs font-bold flex-shrink-0">{i + 1}</span>
                        <p className="text-sm text-red-800 dark:text-red-200 leading-snug">{m}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-gray-100 dark:border-white/10">
            <button onClick={closeAutoModal}
              className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/10 rounded-lg transition">
              Fermer
            </button>
            {/* Réessayer après erreur */}
            {autoResult && !autoResult.success && (
              <button
                onClick={() => setAutoResult(null)}
                className="px-4 py-2 text-sm font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg border border-blue-200 dark:border-blue-700 transition">
                Réessayer
              </button>
            )}
            {/* Bouton principal : visible uniquement si pas encore soumis ou déjà success */}
            {!autoResult && (
              <button
                onClick={() => handleSetAutomation(!autoModal.automationEnabled)}
                disabled={autoLoading || (!autoModal.automationEnabled && !CONFIRMATIONS.every(c => confirmations[c.key]))}
                className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white rounded-lg transition disabled:opacity-50 disabled:cursor-not-allowed ${
                  autoModal.automationEnabled
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}>
                {autoLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                {autoModal.automationEnabled ? 'Désactiver' : 'Activer l\'automatisation'}
              </button>
            )}
          </div>
        </div>
      </div>
    )}
    </>
  );
};

export default Providers;
