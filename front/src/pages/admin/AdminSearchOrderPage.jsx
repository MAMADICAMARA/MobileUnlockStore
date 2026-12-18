// src/pages/admin/AdminSearchOrderPage.jsx
import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'react-toastify';
import {
  Search, Package, User, CreditCard,
  Copy, Eye, Download, AlertCircle, CheckCircle,
  Clock, XCircle, Hash, Mail, Smartphone, Key, Server, Globe
} from 'lucide-react';
import adminService from '../../services/adminService';

const AdminSearchOrderPage = () => {
  const [order, setOrder]       = useState(null);
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState('');
  const [copiedField, setCopiedField] = useState(null);
  const [searchType, setSearchType]   = useState('code');

  const { register, handleSubmit, watch } = useForm({ defaultValues: { searchTerm: '' } });

  // ─── Types de recherche ───────────────────────────────────────────────────
  const searchTypes = [
    { value: 'code',        label: 'ID Commande',    icon: Hash,       placeholder: 'ex: 6a47012dc60316f57b24d18d' },
    { value: 'transaction', label: 'ID Transaction',  icon: CreditCard, placeholder: 'ex: TXN-123456-ABC' },
    { value: 'email',       label: 'Email client',    icon: Mail,       placeholder: 'ex: client@email.com' },
    { value: 'imei',        label: 'IMEI ou n° de série',     icon: Smartphone, placeholder: 'ex: 123456789012345' },
  ];

  // ─── Formatage ────────────────────────────────────────────────────────────
  const fmtDate = (d) => d
    ? new Date(d).toLocaleString('fr-FR', { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit' })
    : '—';

  const fmtPrice = (n) =>
    (n !== undefined && n !== null)
      ? `${new Intl.NumberFormat('fr-FR').format(n)} FG`
      : '—';

  // ─── Badge statut ─────────────────────────────────────────────────────────
  const statusMap = {
    'En cours':   { bg: 'bg-yellow-100', text: 'text-yellow-800', icon: Clock,         label: 'En cours' },
    'Terminé':    { bg: 'bg-green-100',  text: 'text-green-800',  icon: CheckCircle,   label: 'Terminé' },
    'Annulé':     { bg: 'bg-red-100',    text: 'text-red-800',    icon: XCircle,       label: 'Annulé' },
    'Remboursé':  { bg: 'bg-purple-100', text: 'text-purple-800', icon: CheckCircle,   label: 'Remboursé' },
    'pending':    { bg: 'bg-blue-100',   text: 'text-blue-800',   icon: Clock,         label: 'En attente' },
    'processing': { bg: 'bg-yellow-100', text: 'text-yellow-800', icon: Clock,         label: 'En cours' },
    'completed':  { bg: 'bg-green-100',  text: 'text-green-800',  icon: CheckCircle,   label: 'Terminé' },
  };

  const getStatusBadge = (status) => {
    const c = statusMap[status] || { bg: 'bg-gray-100', text: 'text-gray-800', icon: Clock, label: status || '—' };
    const Icon = c.icon;
    return (
      <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold ${c.bg} ${c.text}`}>
        <Icon className="w-3.5 h-3.5" />
        {c.label}
      </span>
    );
  };

  const getCategoryIcon = (category) => {
    const icons = { IMEI: Smartphone, Server: Server, Rental: Globe, Credit: Key };
    const Icon = icons[category] || Package;
    return <Icon className="w-5 h-5" />;
  };

  // ─── Copier dans le presse-papier ─────────────────────────────────────────
  const handleCopy = (text, field) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
    toast.success('Copié !');
  };

  // ─── Recherche ────────────────────────────────────────────────────────────
  const searchOrder = async ({ type, term }) => {
    setLoading(true);
    setError('');
    setOrder(null);

    try {
      let response;
      switch (type) {
        case 'code':        response = await adminService.getOrderByCode(term);        break;
        case 'transaction': response = await adminService.getOrderByTransaction(term); break;
        case 'email':       response = await adminService.getOrdersByEmail(term);      break;
        case 'imei':        response = await adminService.getOrderByIMEI(term);        break;
        default:            response = await adminService.getOrderByCode(term);
      }

      const data = response.data?.data ?? response.data;

      // Recherche par email → peut retourner un tableau
      if (Array.isArray(data)) {
        if (data.length === 0) {
          setError('Aucune commande trouvée');
          toast.warning('Aucune commande trouvée');
          return;
        }
        if (data.length > 1) {
          setOrder({ multiple: true, orders: data });
          toast.info(`${data.length} commandes trouvées`);
          return;
        }
        setOrder(data[0]);
      } else {
        setOrder(data);
      }

      toast.success('Commande trouvée !');
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || 'Commande non trouvée';
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = async (data) => {
    const term = data.searchTerm?.trim();
    if (!term) { setError('Veuillez entrer un terme de recherche'); return; }

    // Le client a pu donner un IMEI (15 chiffres) ou un numéro de série.
    if (searchType === 'imei' && !/^\w{6,40}$/.test(term)) {
      setError("Entrez un IMEI ou un numéro de série, sans espace."); return;
    }
    if (searchType === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(term)) {
      setError('Format d\'email invalide'); return;
    }

    await searchOrder({ type: searchType, term });
  };

  // ─── Extraire les données d'un ordre ─────────────────────────────────────
  // ✅ La réponse backend utilise userId et serviceId (populate Mongoose)
  const getClient  = (o) => o?.userId  || {};
  const getService = (o) => o?.serviceId || {};

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto">

      {/* En-tête */}
      <div className="mb-6">
        <h1 className="text-2xl sm:text-3xl font-bold bg-gradient-to-r from-blue-600 to-purple-600 text-transparent bg-clip-text">
          Rechercher une commande
        </h1>
        <p className="text-gray-400 mt-1 text-sm">
          Recherchez par ID, transaction, email client ou numéro IMEI
        </p>
      </div>

      {/* Formulaire */}
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg p-5 border border-gray-200 dark:border-gray-700 mb-6">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {/* Types */}
          <div className="flex flex-wrap gap-2">
            {searchTypes.map(({ value, label, icon: Icon }) => (
              <button key={value} type="button" onClick={() => setSearchType(value)}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-medium transition-all ${
                  searchType === value
                    ? 'bg-gradient-to-r from-blue-500 to-purple-500 text-white shadow'
                    : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200'
                }`}>
                <Icon className="w-4 h-4" />
                {label}
              </button>
            ))}
          </div>

          {/* Champ + bouton */}
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
              <input type="text" {...register('searchTerm', { required: true })}
                placeholder={searchTypes.find(t => t.value === searchType)?.placeholder}
                className="w-full pl-9 pr-4 py-3 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 dark:text-white text-sm" />
            </div>
            <button type="submit" disabled={loading}
              className="px-6 py-3 bg-gradient-to-r from-blue-500 to-purple-600 text-white rounded-xl hover:shadow-lg disabled:opacity-50 font-medium flex items-center justify-center gap-2 min-w-[120px]">
              {loading
                ? <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> Recherche...</>
                : <><Search className="w-4 h-4" /> Rechercher</>
              }
            </button>
          </div>

          {error && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0" />
              <p className="text-red-700 dark:text-red-400 text-sm">{error}</p>
            </div>
          )}
        </form>
      </div>

      {/* Résultats multiples (email) */}
      {order?.multiple && (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow border border-gray-200 dark:border-gray-700 overflow-hidden">
          <div className="p-4 bg-gray-50 dark:bg-gray-700 border-b border-gray-200 dark:border-gray-600">
            <h3 className="font-semibold text-gray-900 dark:text-white text-sm">
              {order.orders.length} commande(s) trouvée(s)
            </h3>
          </div>
          <div className="divide-y divide-gray-200 dark:divide-gray-700">
            {order.orders.map((o) => (
              <div key={o._id} className="p-4 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-mono text-sm font-medium text-gray-900 dark:text-white">{o._id}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      {o.serviceDetails?.name || o.serviceId?.name} — {fmtPrice(o.amount)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    {getStatusBadge(o.status)}
                    <button onClick={() => setOrder(o)}
                      className="p-1.5 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-colors">
                      <Eye className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Résultat unique */}
      {order && !order.multiple && (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-gray-200 dark:border-gray-700 overflow-hidden">

          {/* Header */}
          <div className="p-5 bg-gradient-to-r from-blue-50 to-purple-50 dark:from-blue-900/20 dark:to-purple-900/20 border-b border-gray-200 dark:border-gray-700">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">ID Commande</p>
                <p className="text-lg font-bold text-gray-900 dark:text-white font-mono">
                  {order._id}
                </p>
              </div>
              {getStatusBadge(order.status)}
            </div>
          </div>

          <div className="p-5 space-y-5">

            {/* Infos générales */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <InfoBox label="ID Commande" value={order._id} mono onCopy={() => handleCopy(order._id, 'id')} copied={copiedField === 'id'} />
              <InfoBox label="Transaction"  value={order.transactionId || '—'} mono onCopy={order.transactionId ? () => handleCopy(order.transactionId, 'txn') : null} copied={copiedField === 'txn'} />
              <InfoBox label="Date"         value={fmtDate(order.createdAt)} />
            </div>

            {/* Client — ✅ order.userId (populate Mongoose) */}
            <Section title="Client" icon={<User className="w-4 h-4 text-blue-500" />}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <InfoBox label="Nom"   value={getClient(order).name  || '—'} />
                <InfoBox label="Email" value={getClient(order).email || '—'}
                  onCopy={getClient(order).email ? () => handleCopy(getClient(order).email, 'email') : null}
                  copied={copiedField === 'email'} />
              </div>
            </Section>

            {/* Service — ✅ order.serviceId (populate Mongoose) + order.serviceDetails (snapshot) */}
            <Section title="Service" icon={getCategoryIcon(order.serviceDetails?.category || getService(order).category)}>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <InfoBox label="Nom"       value={order.serviceDetails?.name     || getService(order).name     || '—'} span />
                <InfoBox label="Catégorie" value={order.serviceDetails?.category || getService(order).category || '—'} />
                <InfoBox label="Prix"      value={fmtPrice(order.amount ?? order.serviceDetails?.price ?? getService(order).price)} />
              </div>
            </Section>

            {/* Données soumises */}
            {order.userSubmittedData && Object.keys(order.userSubmittedData).length > 0 && (
              <Section title="Informations fournies" icon={<Package className="w-4 h-4 text-purple-500" />}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {Object.entries(order.userSubmittedData).map(([key, value]) => {
                    const meta = order.userSubmittedDataMetadata?.find(m => m.name === key);
                    const label = meta?.label || key.replace(/([A-Z])/g, ' $1').trim();
                    return (
                      <InfoBox key={key} label={label} value={String(value) || '—'} mono
                        onCopy={value ? () => handleCopy(String(value), key) : null}
                        copied={copiedField === key} />
                    );
                  })}
                </div>
              </Section>
            )}

            {/* Données de livraison */}
            {order.deliveryData && Object.keys(order.deliveryData).length > 0 && (
              <Section title="Données de livraison" icon={<CheckCircle className="w-4 h-4 text-green-500" />} accent="green">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {Object.entries(order.deliveryData).map(([key, value]) => (
                    <InfoBox key={key} label={key.replace(/([A-Z])/g, ' $1').trim()} value={String(value)} mono
                      onCopy={() => handleCopy(String(value), key)} copied={copiedField === key} />
                  ))}
                </div>
              </Section>
            )}

            {/* Notes admin */}
            {order.adminNotes && (
              <Section title="Notes admin" icon={<Package className="w-4 h-4 text-orange-500" />}>
                <p className="text-sm text-gray-700 dark:text-gray-300">{order.adminNotes}</p>
              </Section>
            )}

            {/* Actions */}
            <div className="flex gap-3 pt-3 border-t border-gray-200 dark:border-gray-700">
              <button onClick={() => {
                const blob = new Blob([JSON.stringify(order, null, 2)], { type: 'application/json' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `order-${order._id}.json`;
                a.click();
              }} className="px-4 py-2 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 transition-colors flex items-center gap-2 text-sm">
                <Download className="w-4 h-4" />
                Exporter JSON
              </button>
              <button onClick={() => { setOrder(null); setError(''); }}
                className="px-4 py-2 bg-gradient-to-r from-blue-500 to-purple-600 text-white rounded-lg hover:shadow-lg transition-all text-sm">
                Nouvelle recherche
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ─── Sous-composants ──────────────────────────────────────────────────────────

const InfoBox = ({ label, value, mono, onCopy, copied, span }) => (
  <div className={`bg-gray-50 dark:bg-gray-700/50 p-3 rounded-lg ${span ? 'sm:col-span-2' : ''}`}>
    <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">{label}</p>
    <div className="flex items-center justify-between gap-2">
      <p className={`text-sm font-medium text-gray-900 dark:text-white break-all ${mono ? 'font-mono' : ''}`}>
        {value}
      </p>
      {onCopy && (
        <button onClick={onCopy} className="p-1 text-gray-400 hover:text-blue-500 transition-colors flex-shrink-0">
          {copied ? <CheckCircle className="w-4 h-4 text-green-500" /> : <Copy className="w-4 h-4" />}
        </button>
      )}
    </div>
  </div>
);

const Section = ({ title, icon, children, accent }) => {
  const accents = {
    green: 'bg-green-50 dark:bg-green-900/10 border border-green-200 dark:border-green-800',
  };
  return (
    <div className={`rounded-xl overflow-hidden ${accents[accent] || 'bg-gray-50 dark:bg-gray-700/30 border border-gray-200 dark:border-gray-700'}`}>
      <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-200 dark:border-gray-700/50">
        {icon}
        <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300">{title}</h3>
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
};

export default AdminSearchOrderPage;
