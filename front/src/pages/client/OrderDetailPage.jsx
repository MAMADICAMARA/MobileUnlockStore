// src/pages/client/OrderDetailPage.jsx
// Page de détail d'une commande avec affichage des informations et données de livraison

import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Package,
  Calendar,
  Banknote,
  CheckCircle,
  Clock,
  AlertCircle,
  Upload,
  FileText,
  Loader,
  Copy,
  Key,
  RefreshCw,
  User,
  Lock,
  Server,
  Hash,
} from 'lucide-react';
import orderService, { formatOrderStatus } from '../../services/orderService';
import { useAuth } from '../../hooks/useAuth';
import { useCurrency } from '../../hooks/useCurrency';

const TERMINAL_STATUSES = new Set(['Terminé', 'Annulé', 'Remboursé', 'Échoué', 'Rejeté']);
const TERMINAL_PROVIDER  = new Set(['success', 'rejected', 'failed', 'not_placed', 'manual']);

/**
 * Parse le texte brut du fournisseur en champs structurés.
 * Formats reconnus :
 *  - "id✅mdp"           → Rental : identifiant + mot de passe
 *  - "id|mdp"            → Rental : identifiant | mot de passe
 *  - "Login: xxx\nPassword: yyy" → paires label: valeur
 *  - texte simple        → code unique (IMEI, NCK, etc.)
 */
const parseProviderReplay = (replay, category) => {
  if (!replay) return null;
  const text = String(replay).trim();

  // Séparateur ✅ ou ✅ (Dhru Rental) — cherche aussi en hex au cas où
  const checkMark = /✅|✅/;
  if (checkMark.test(text)) {
    const parts = text.split(checkMark).map(s => s.trim()).filter(Boolean);
    if (parts.length === 2) {
      return [
        { label: 'Identifiant', value: parts[0], icon: 'user', secret: false },
        { label: 'Mot de passe', value: parts[1], icon: 'lock', secret: true },
      ];
    }
    // Plus de 2 parties : on prend la 1ère comme identifiant, la dernière comme mdp
    if (parts.length > 2) {
      return [
        { label: 'Identifiant', value: parts[0], icon: 'user', secret: false },
        { label: 'Mot de passe', value: parts[parts.length - 1], icon: 'lock', secret: true },
      ];
    }
  }

  // Paires "Label: valeur" ou "Label | valeur" sur plusieurs lignes
  const lines = text.split(/\n|\r\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length >= 2) {
    const pairPattern = /^(.+?)\s*[:=|]\s*(.+)$/;
    const pairs = lines.map(l => l.match(pairPattern)).filter(Boolean);
    if (pairs.length >= 2 && pairs.length === lines.length) {
      return pairs.map(m => {
        const lbl = m[1].trim();
        const val = m[2].trim();
        const isPass = /pass|mdp|password|mot.de.passe/i.test(lbl);
        const isUser = /login|user|id|identif|email|mail/i.test(lbl);
        return {
          label: lbl,
          value: val,
          icon: isPass ? 'lock' : isUser ? 'user' : 'hash',
          secret: isPass,
        };
      });
    }
  }

  // Séparateur | seul sur une ligne (ex: "user@mail.com | motdepasse")
  if (/^[^|\n]+\|[^|\n]+$/.test(text)) {
    const parts = text.split('|').map(s => s.trim()).filter(Boolean);
    if (parts.length === 2) {
      return [
        { label: 'Identifiant', value: parts[0], icon: 'user', secret: false },
        { label: 'Mot de passe', value: parts[1], icon: 'lock', secret: true },
      ];
    }
  }

  // Séparateur espace simple entre email et mot de passe (ex: "user@mail.com motdepasse")
  const emailSpacePass = /^(\S+@\S+)\s+(\S+)$/;
  const emailMatch = text.match(emailSpacePass);
  if (emailMatch) {
    return [
      { label: 'Identifiant', value: emailMatch[1], icon: 'user', secret: false },
      { label: 'Mot de passe', value: emailMatch[2], icon: 'lock', secret: true },
    ];
  }

  // Fallback : code unique
  const isRental = category === 'Rental';
  return [{ label: isRental ? 'Identifiant de connexion' : 'Code de déverrouillage', value: text, icon: 'key', secret: false }];
};

const CopyableField = ({ label, value, icon, secret }) => {
  const [copied, setCopied] = useState(false);
  const [shown, setShown]   = useState(!secret);

  const copy = () => {
    navigator.clipboard.writeText(value).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const IconEl = icon === 'lock' ? Lock : icon === 'user' ? User : icon === 'key' ? Key : Hash;

  return (
    <div className="rounded-xl border border-green-200 dark:border-green-700/50 bg-white dark:bg-gray-800/60 overflow-hidden">
      {/* label */}
      <div className="flex items-center gap-2 px-4 py-2 bg-green-50 dark:bg-green-900/20 border-b border-green-200 dark:border-green-700/50">
        <IconEl className="w-3.5 h-3.5 text-green-600 dark:text-green-400 flex-shrink-0" />
        <span className="text-xs font-semibold text-green-700 dark:text-green-300 uppercase tracking-wide">
          {label}
        </span>
      </div>
      {/* value + actions — empilé sur mobile, inline sur desktop */}
      <div className="px-4 py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <code
          className={`flex-1 text-sm sm:text-base font-mono font-bold break-all transition-all ${
            shown
              ? 'text-gray-900 dark:text-white'
              : 'blur-sm text-gray-900 dark:text-white select-none cursor-pointer'
          }`}
          onClick={() => !shown && setShown(true)}
          title={!shown ? 'Cliquez pour révéler' : undefined}
        >
          {value}
        </code>
        <div className="flex items-center gap-2 flex-shrink-0">
          {secret && (
            <button
              onClick={() => setShown(v => !v)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors text-xs"
              title={shown ? 'Masquer' : 'Révéler'}
            >
              {shown
                ? <><svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 4.411m0 0L21 21" /></svg> Masquer</>
                : <><svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg> Révéler</>
              }
            </button>
          )}
          <button
            onClick={copy}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300 hover:bg-green-200 dark:hover:bg-green-900/60 transition-colors text-xs font-semibold"
          >
            <Copy className="w-3.5 h-3.5" />
            {copied ? 'Copié !' : 'Copier'}
          </button>
        </div>
      </div>
    </div>
  );
};

const OrderDetailPage = () => {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { formatPrice } = useCurrency();

  // État pour la commande et le chargement
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // État pour l'upload et les actions
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadError, setUploadError] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [copied, setCopied] = useState(false);

  // Récupère les détails de la commande au chargement
  useEffect(() => {
    const fetchOrder = async () => {
      setLoading(true);
      setError('');
      try {
        const response = user?.role === 'admin'
          ? await orderService.getAdminOrderById(orderId)
          : await orderService.getOrderById(orderId);
        const o = response.data?.data || response.data;
        if (o?._id) setOrder(o);
        else setError('Commande non trouvée.');
      } catch (err) {
        console.error('❌ Erreur lors du chargement de la commande:', err);
        setError('Impossible de charger les détails de la commande. Vérifiez votre connexion.');
      } finally {
        setLoading(false);
      }
    };

    if (orderId) fetchOrder();
  }, [orderId, user?.role]);

  // Polling auto (toutes les 8s) tant que la commande n'est pas terminale
  useEffect(() => {
    if (!order?._id || !orderId) return;
    if (TERMINAL_STATUSES.has(order.status) || TERMINAL_PROVIDER.has(order.providerState)) return;

    const poll = async () => {
      try {
        const response = user?.role === 'admin'
          ? await orderService.getAdminOrderById(orderId)
          : await orderService.getOrderById(orderId);
        const o = response.data?.data || response.data;
        if (o?._id) setOrder(o);
      } catch { /* silent */ }
    };

    const id = setInterval(poll, 8000);
    return () => clearInterval(id);
  }, [order?.status, order?.providerState, orderId, user?.role]);

  /**
   * Formate une date pour l'affichage (format français)
   */
  const formatDate = (dateString) => {
    if (!dateString) return '—';
    const date = new Date(dateString);
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(date);
  };

  /**
   * Formate un montant en euros
   */

  /**
   * Gère la sélection d'un fichier pour l'upload
   */
  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validation de la taille (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      setUploadError('Le fichier ne doit pas dépasser 5MB');
      return;
    }

    // Validation du type
    const allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'application/pdf'];
    if (!allowedTypes.includes(file.type)) {
      setUploadError('Format accepté : JPEG, PNG, GIF, PDF');
      return;
    }

    setUploadFile(file);
    setUploadError('');
  };

  /**
   * Gère l'upload du document
   */
  const handleUploadDocument = async () => {
    if (!uploadFile) {
      setUploadError('Veuillez sélectionner un fichier');
      return;
    }

    setUploading(true);
    setUploadError('');

    try {
      // Uploader le document via orderService
      await orderService.uploadDocument(orderId, uploadFile);
      setUploadFile(null);
      setUploadProgress(0);
      alert('Document uploadé avec succès !');
      const response = await orderService.getOrderById(orderId);
      const o = response.data?.data || response.data;
      if (o?._id) setOrder(o);
    } catch (err) {
      console.error('❌ Erreur lors de l\'upload:', err);
      setUploadError('Erreur lors de l\'upload du document. Réessayez.');
    } finally {
      setUploading(false);
    }
  };

  /**
   * Copie le texte dans le presse-papiers
   */
  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (loading) {
    return (
      <div className="w-full py-20 flex flex-col items-center justify-center">
        <div className="relative">
          <div className="w-16 h-16 border-4 border-gray-200 dark:border-gray-700 border-t-blue-500 rounded-full animate-spin"></div>
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader className="w-6 h-6 text-blue-500 animate-pulse" />
          </div>
        </div>
        <p className="mt-4 text-gray-500 dark:text-gray-400">Chargement de la commande...</p>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="max-w-4xl mx-auto p-6">
        <button
          onClick={() => navigate('/client/orders')}
          className="flex items-center gap-2 text-blue-500 hover:text-blue-600 mb-6"
        >
          <ArrowLeft className="w-5 h-5" />
          Retour à l'historique
        </button>

        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl p-8 text-center">
          <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
          <p className="text-red-600 dark:text-red-400 mb-4">{error || 'Commande non trouvée'}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-6 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition-colors"
          >
            Réessayer
          </button>
        </div>
      </div>
    );
  }

  // Récupérer les informations de la commande avec fallbacks
  const serviceName = order?.serviceDetails?.name || 'Service inconnu';
  const serviceCategory = order?.serviceDetails?.category || 'Inconnu';
  const status = order?.status || 'pending';
  const statusConfig = formatOrderStatus(status);
  const userSubmittedData = order?.userSubmittedData || {};

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-5">
      {/* Bouton Retour */}
      <button
        onClick={() => navigate('/client/orders')}
        className="flex items-center gap-2 text-blue-500 hover:text-blue-600"
      >
        <ArrowLeft className="w-5 h-5" />
        Retour à l'historique
      </button>

      {/* En-tête avec statut */}
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg p-6 border border-gray-100 dark:border-gray-700">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-4">
            {/* Icône service */}
            <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-blue-500 to-purple-500 flex items-center justify-center">
              <Package className="w-8 h-8 text-white" />
            </div>

            <div>
              {/* Titre et catégorie */}
              <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white leading-tight">
                {serviceName}
              </h1>
              <p className="text-gray-500 dark:text-gray-400">
                Catégorie: {serviceCategory}
              </p>
            </div>
          </div>

          {/* Badge de statut */}
          <div className={`inline-flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-semibold border ${statusConfig.color} ${statusConfig.bgColor} ${statusConfig.borderColor}`}>
            {/* Afficher un icône basé sur le statut */}
            {status === 'completed' && <CheckCircle className="w-5 h-5" />}
            {status === 'processing' && <Clock className="w-5 h-5" />}
            {status === 'pending' && <AlertCircle className="w-5 h-5" />}
            <span>{statusConfig.label}</span>
          </div>
        </div>
      </div>

      {/* Grille d'informations principales */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Référence de commande */}
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg p-6 border border-gray-100 dark:border-gray-700">
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">Numéro de commande</p>
          <div className="flex items-center gap-2">
            <span className="text-lg font-mono font-bold text-gray-900 dark:text-white">
              #{order._id?.slice(-12)}
            </span>
            <button
              onClick={() => copyToClipboard(order._id)}
              className="p-2 text-gray-400 hover:text-blue-500 transition-colors"
            >
              <Copy className="w-4 h-4" />
            </button>
          </div>
          {copied && <p className="text-xs text-green-500 mt-2">✅ Copié !</p>}
        </div>

        {/* Date de création */}
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg p-6 border border-gray-100 dark:border-gray-700">
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">Date de commande</p>
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-gray-400" />
            <span className="text-lg font-bold text-gray-900 dark:text-white">
              {formatDate(order?.createdAt)}
            </span>
          </div>
        </div>

        {/* Montant */}
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg p-6 border border-gray-100 dark:border-gray-700">
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">Montant</p>
          <div className="flex items-center gap-2">
            <Banknote className="w-5 h-5 text-green-500" />
            <span className="text-lg font-bold text-green-600 dark:text-green-400">
              {formatPrice(order?.amount)}
            </span>
          </div>
        </div>
      </div>

      {/* Données soumises par l'utilisateur */}
      {Object.keys(userSubmittedData).length > 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg p-6 border border-gray-100 dark:border-gray-700">
          <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
            <FileText className="w-5 h-5 text-blue-500" />
            Informations soumises
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Afficher chaque champ soumis */}
            {Object.entries(userSubmittedData).map(([key, value]) => (
              <div key={key} className="bg-gray-50 dark:bg-gray-700/50 rounded-lg p-4">
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-1 uppercase">
                  {key.replace(/([A-Z])/g, ' $1').trim()}
                </p>
                <p className="text-lg font-mono font-bold text-gray-900 dark:text-white break-all">
                  {String(value)}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Données de retour du fournisseur */}
      {order?.providerReplay && (() => {
        const fields = parseProviderReplay(order.providerReplay, order?.serviceDetails?.category);
        const isRental = order?.serviceDetails?.category === 'Rental';
        const title = isRental ? 'Accès à votre service' : 'Résultat du traitement';
        const subtitle = isRental
          ? 'Utilisez ces identifiants pour vous connecter à votre service de location.'
          : 'Code fourni automatiquement par notre partenaire.';
        return (
          <div className="bg-green-50 dark:bg-green-900/20 rounded-xl shadow-lg p-6 border border-green-300 dark:border-green-700">
            <h2 className="text-xl font-bold text-green-900 dark:text-green-100 mb-1 flex items-center gap-2">
              <Key className="w-5 h-5 text-green-600 dark:text-green-400" />
              {title}
            </h2>
            <p className="text-sm text-green-700 dark:text-green-400 mb-4">{subtitle}</p>

            <div className="space-y-3">
              {fields.map((f, i) => (
                <CopyableField key={i} {...f} />
              ))}
            </div>
          </div>
        );
      })()}

      {/* Données de livraison manuelles (si disponibles) */}
      {order?.deliveryData && Object.keys(order.deliveryData).length > 0 && (
        <div className="bg-green-50 dark:bg-green-900/20 rounded-xl shadow-lg p-6 border border-green-200 dark:border-green-700">
          <h2 className="text-xl font-bold text-green-900 dark:text-green-100 mb-1 flex items-center gap-2">
            <CheckCircle className="w-5 h-5 text-green-500" />
            Informations de livraison
          </h2>
          <p className="text-sm text-green-700 dark:text-green-400 mb-4">
            Votre commande a été traitée. Voici les informations fournies.
          </p>

          <div className="space-y-3">
            {Object.entries(order.deliveryData).map(([key, value]) => {
              const lbl = key.replace(/([A-Z])/g, ' $1').trim();
              const isPass = /pass|mdp|password|mot.de.passe/i.test(key);
              const isUser = /login|user|id|identif|email|mail/i.test(key);
              return (
                <CopyableField
                  key={key}
                  label={lbl}
                  value={String(value)}
                  icon={isPass ? 'lock' : isUser ? 'user' : 'hash'}
                  secret={isPass}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Section d'upload de documents */}
      {!order?.deliveryData || Object.keys(order.deliveryData).length === 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-lg p-6 border border-gray-100 dark:border-gray-700">
          <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
            <Upload className="w-5 h-5 text-blue-500" />
            Uploader un document supplémentaire
          </h2>

          <div className="space-y-4">
            {/* Zone de drop / sélection de fichier */}
            <div className="relative">
              <input
                type="file"
                id="document-upload"
                onChange={handleFileChange}
                accept=".pdf,image/*"
                className="hidden"
              />
              <label
                htmlFor="document-upload"
                className="flex flex-col items-center justify-center w-full px-6 py-8 border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-xl cursor-pointer hover:border-blue-500 dark:hover:border-blue-400 transition-colors"
              >
                <Upload className="w-12 h-12 text-gray-400 mb-2" />
                <span className="text-sm text-gray-500 dark:text-gray-400 text-center">
                  {uploadFile 
                    ? uploadFile.name 
                    : 'Cliquez pour téléverser un fichier (PDF, JPEG, PNG, GIF)'}
                </span>
              </label>
            </div>

            {/* Message d'erreur d'upload */}
            {uploadError && (
              <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
                <p className="text-sm text-red-600 dark:text-red-400 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4" />
                  {uploadError}
                </p>
              </div>
            )}

            {/* Barre de progression (optionnel) */}
            {uploadProgress > 0 && uploadProgress < 100 && (
              <div className="space-y-2">
                <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                  <div 
                    className="bg-blue-500 h-2 rounded-full transition-all duration-300"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  Téléversement: {uploadProgress}%
                </p>
              </div>
            )}

            {/* Bouton d'upload */}
            <button
              onClick={handleUploadDocument}
              disabled={!uploadFile || uploading}
              className="w-full px-6 py-3 bg-gradient-to-r from-blue-500 to-purple-600 text-white rounded-xl hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2"
            >
              {uploading ? (
                <>
                  <Loader className="w-5 h-5 animate-spin" />
                  Chargement...
                </>
              ) : (
                <>
                  <Upload className="w-5 h-5" />
                  Uploader le document
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Informations utiles */}
      <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-xl p-6">
        <h3 className="text-lg font-bold text-blue-900 dark:text-blue-100 mb-3 flex items-center gap-2">
          <AlertCircle className="w-5 h-5 text-blue-600" />
          Besoin d'aide ?
        </h3>
        <ul className="space-y-2 text-sm text-blue-800 dark:text-blue-200">
          <li>• Si votre commande est en cours, l'admin travaille à son traitement.</li>
          <li>• Les données de livraison s'afficheront ici une fois votre commande terminée.</li>
          <li>• Vous pouvez téléverser des documents supplémentaires si nécessaire.</li>
          <li>• <a href="/support" className="underline hover:no-underline">Contactez le support</a> pour toute question.</li>
        </ul>
      </div>
    </div>
  );
};

export default OrderDetailPage;
