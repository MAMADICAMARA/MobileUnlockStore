// src/components/ServiceModal.jsx
import { useState, useEffect, useRef, useCallback } from 'react';
import {
  X, CreditCard, AlertCircle, CheckCircle,
  Smartphone, Key, Globe, Clock, FileText,
  HelpCircle, Info, ChevronRight, ChevronDown, ChevronUp, Loader,
  Server, Wifi, ExternalLink, Plus, Minus,
  Shield, ShieldAlert,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import serviceService from '../services/serviceService';
import orderService from '../services/orderService';
import axios from 'axios';
import { useCurrency } from '../hooks/useCurrency';
import { useOrderTracking } from '../context/OrderTrackingContext';
import { useTranslation } from 'react-i18next';
import { localizeService } from '../utils/localizeService';


const ServiceModal = ({ isOpen, onClose, service, userBalance }) => {
  const { user, updateUserBalance } = useAuth();
  const navigate = useNavigate();
  const { formatPrice, formatBalance } = useCurrency();
  const orderTracking = useOrderTracking();
  const trackOrder = orderTracking?.trackOrder;
  const { i18n } = useTranslation();
  const lang = i18n.language?.slice(0, 2) || 'fr';
  const { name: serviceName, description: serviceDescription } = localizeService(service, lang);

  const securityPath = `/${user?.role === 'utilisateur-employer' ? 'employee' : 'client'}/profile?tab=security`;

  const [serviceDetails, setServiceDetails] = useState(null);
  const [formFields, setFormFields]         = useState({});
  const [loading, setLoading]               = useState(false);
  const [fetchingDetails, setFetchingDetails] = useState(false);
  const [error, setError]                   = useState('');
  const [success, setSuccess]               = useState('');
  const [selectedFile, setSelectedFile]     = useState(null);
  const [uploadError, setUploadError]       = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [step, setStep]                     = useState(1);
  const [modalVisible, setModalVisible]     = useState(false);
  const [openGuides, setOpenGuides]         = useState({});

  const scrollRef      = useRef(null);
  const scrollTimerRef = useRef(null);
  const [canScrollDown, setCanScrollDown] = useState(false);
  const [canScrollUp, setCanScrollUp]     = useState(false);
  const [isScrolling, setIsScrolling]     = useState(false);

  useEffect(() => { setModalVisible(isOpen); }, [isOpen]);

  const checkScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollDown(el.scrollTop + el.clientHeight < el.scrollHeight - 24);
    setCanScrollUp(el.scrollTop > 24);
  }, []);

  const handleScroll = useCallback(() => {
    checkScroll();
    setIsScrolling(true);
    clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => setIsScrolling(false), 1500);
  }, [checkScroll]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener('scroll', handleScroll);
    const t = setTimeout(checkScroll, 80);
    return () => { el.removeEventListener('scroll', handleScroll); clearTimeout(t); clearTimeout(scrollTimerRef.current); };
  }, [handleScroll, checkScroll]);

  useEffect(() => { setTimeout(checkScroll, 80); }, [step, openGuides, checkScroll]);

  useEffect(() => {
    if (!service) { setServiceDetails(null); return; }

    setFetchingDetails(true);
    setError('');
    setSuccess('');
    setStep(1);
    setSelectedFile(null);
    setUploadProgress(0);

    if (service.source === 'catalog') {
      setServiceDetails(service);
      const fields = getFormFields(service);
      const initial = {};
      fields.forEach(f => {
        if (/^(quantity|qty|credits?)$/i.test(f.name) && f.min != null) {
          // Initialiser à la valeur par défaut ou au minimum configuré (jamais vide)
          initial[f.name] = f.defaultValue != null ? Number(f.defaultValue) : Number(f.min);
        } else {
          initial[f.name] = f.defaultValue ?? '';
        }
      });
      setFormFields(initial);
      setFetchingDetails(false);
      return;
    }

    serviceService.getServiceById(service._id)
      .then(res => {
        const data = res.data?.data || res.data;
        setServiceDetails(data);

        const fields = getFormFields(data);
        const initial = {};
        fields.forEach(f => {
          if (f.name?.toLowerCase() === 'quantity') {
            initial[f.name] = f.min ?? f.defaultValue ?? 1;
          } else {
            initial[f.name] = f.defaultValue ?? '';
          }
        });
        setFormFields(initial);
      })
      .catch(err => {
        console.error('Erreur chargement service:', err);
        setServiceDetails(null);
        setFormFields({});
      })
      .finally(() => setFetchingDetails(false));
  }, [service]);

  if (!isOpen || !service) return null;

  const resolveCategory = (raw = '') => {
    const c = raw.toString().trim();
    if (c.includes('IMEI'))                                                      return 'IMEI';
    if (c.includes('Server'))                                                    return 'Server';
    if (c.includes('Credit') || c.includes('License') || c.includes('Licence')) return 'Credit';
    if (c.includes('Rental'))                                                    return 'Rental';
    if (c.includes('Remote'))                                                    return 'Remote';
    return 'IMEI';
  };

  const rawCategory = serviceDetails?.category || service?.category || service?.type || 'IMEI';
  const category    = resolveCategory(rawCategory);

  const themes = {
    IMEI:   { icon: Smartphone, gradient: 'from-cyan-500 to-blue-500',     accent: 'text-cyan-400',   border: 'border-cyan-500/20',   bg: 'bg-cyan-500/10' },
    Credit: { icon: Key,        gradient: 'from-emerald-500 to-green-400', accent: 'text-emerald-400', border: 'border-emerald-500/20', bg: 'bg-emerald-500/10' },
    Server: { icon: Server,     gradient: 'from-orange-500 to-amber-400',  accent: 'text-orange-400', border: 'border-orange-500/20', bg: 'bg-orange-500/10' },
    Rental: { icon: Globe,      gradient: 'from-violet-500 to-purple-400', accent: 'text-violet-400', border: 'border-violet-500/20', bg: 'bg-violet-500/10' },
    Remote: { icon: Wifi,       gradient: 'from-indigo-500 to-cyan-400',   accent: 'text-indigo-400', border: 'border-indigo-500/20', bg: 'bg-indigo-500/10' },
  };

  const theme = themes[category] || themes.IMEI;
  const Icon  = theme.icon;

  // min/max services manuels Credit — 100 % depuis la DB, aucune valeur codée en dur
  const resolveQtyMin = () => {
    if (category !== 'Credit') return 1;
    const fromModel = serviceDetails?.minQuantity;
    return (typeof fromModel === 'number' && fromModel >= 1) ? fromModel : 1;
  };

  const resolveQtyMax = () => {
    if (category !== 'Credit') return undefined;
    const fromModel = serviceDetails?.maxQuantity;
    return (typeof fromModel === 'number' && fromModel > 0) ? fromModel : undefined;
  };

  const getFormFields = (svc) => {
    const qMin = resolveQtyMin();
    const qMax = resolveQtyMax();

    if (svc?.source === 'catalog' && Array.isArray(svc?.fields) && svc.fields.length) {
      // min/max : prendre le plus restrictif entre la config fournisseur (quantity.min/max)
      // et l'override admin (minQuantity/maxQuantity), tous deux issus de la DB
      const providerQtyMin = svc.quantity?.min != null ? Number(svc.quantity.min) : null;
      const adminQtyMin    = svc.minQuantity    != null ? Number(svc.minQuantity)    : null;
      const catalogQtyMin  = (providerQtyMin != null && adminQtyMin != null) ? Math.max(providerQtyMin, adminQtyMin)
                           : (providerQtyMin ?? adminQtyMin);

      const providerQtyMax = svc.quantity?.max != null ? Number(svc.quantity.max) : null;
      const adminQtyMax    = svc.maxQuantity    != null ? Number(svc.maxQuantity)    : null;
      const catalogQtyMax  = (providerQtyMax != null && adminQtyMax != null) ? Math.min(providerQtyMax, adminQtyMax)
                           : (providerQtyMax ?? adminQtyMax);

      return svc.fields.map(f => {
        const isQtyField = /^(quantity|qty|credits?)$/i.test(f.name);
        const resolvedMin = f.min != null ? Number(f.min) : (isQtyField && catalogQtyMin != null ? catalogQtyMin : undefined);
        const resolvedMax = f.max != null ? Number(f.max) : (isQtyField && catalogQtyMax != null ? catalogQtyMax : undefined);
        return {
          name:        f.name,
          label:       f.label || f.name,
          type:        f.type || 'text',
          required:    f.required ?? false,
          placeholder: f.regex ? `Format: ${f.regex}` : '',
          validation:  f.regex ? { pattern: f.regex, message: `Format invalide` } : null,
          ...(resolvedMin !== undefined ? { min: resolvedMin } : {}),
          ...(resolvedMax !== undefined ? { max: resolvedMax } : {}),
          ...(f.defaultValue != null ? { defaultValue: f.defaultValue } : {}),
        };
      });
    }

    if (svc?.fieldsRequired?.length) {
      return svc.fieldsRequired.map(f => {
        if (f.name?.toLowerCase() === 'quantity' && category === 'Credit') {
          // Forcer type 'number' quelle que soit la casse ou le type stocké en base
          return {
            ...f,
            type: 'number',
            min: qMin,
            max: qMax,
            defaultValue: Math.max(Number(f.defaultValue ?? 1), qMin),
          };
        }
        return f;
      });
    }

    const defaults = {
      IMEI: [
        { name: 'imei',     label: 'Numéro IMEI',            type: 'text',  required: true,  placeholder: '123456789012345', helpText: 'Composez *#06# pour obtenir votre IMEI', validation: { pattern: '^[0-9]{15}$', message: "L'IMEI doit contenir 15 chiffres" } },
        { name: 'imageUrl', label: 'Lien image (optionnel)', type: 'url',   required: false, placeholder: 'https://exemple.com/photo.jpg', helpText: "Photo de l'étiquette IMEI ou du téléphone" },
      ],
      Server: [
        { name: 'username', label: "Nom d'utilisateur (logiciel)", type: 'text',  required: true, placeholder: 'john_doe',        helpText: "Nom d'utilisateur du compte logiciel" },
        { name: 'email',    label: 'Email (compte logiciel)',       type: 'email', required: true, placeholder: 'votre@email.com', helpText: 'Email utilisé pour ouvrir le compte logiciel' },
      ],
      Credit: [
        { name: 'email',    label: 'Email de réception', type: 'email',  required: true, placeholder: 'votre@email.com', helpText: 'Les identifiants seront envoyés ici' },
        {
          name: 'quantity', label: 'Quantité', type: 'number', required: true,
          defaultValue: qMin,
          min: qMin,
          max: qMax,
          helpText: `Nombre de crédits souhaités (minimum ${qMin}${qMax ? `, maximum ${qMax}` : ''})`,
        },
      ],
      Rental: [
        { name: 'notes', label: 'Notes (optionnel)', type: 'textarea', required: false, placeholder: 'Informations complémentaires...' },
      ],
      Remote: [
        { name: 'remoteId',       label: 'ID de connexion',         type: 'text',     required: true, placeholder: 'ID AnyDesk/TeamViewer...' },
        { name: 'remotePassword', label: 'Mot de passe temporaire', type: 'password', required: true, placeholder: 'Mot de passe pour la session' },
      ],
    };

    return defaults[category] || [];
  };

  const formFieldDefs = getFormFields(serviceDetails);

  // Chercher un champ quantité pour Credit ET pour tous les produits catalogue
  const quantityFieldDef = (category === 'Credit' || service?.source === 'catalog')
    ? formFieldDefs.find(f => /^(quantity|qty|credits?)$/i.test(f.name))
    : null;
  const qtyFieldName = quantityFieldDef?.name;
  const qtyMin     = quantityFieldDef?.min ?? 1;
  const qtyMax     = quantityFieldDef?.max;
  const rawQty     = qtyFieldName ? parseInt(formFields[qtyFieldName], 10) : 1;
  // effectiveQty reflète la vraie valeur saisie (ou 0 si vide/invalide) —
  // on ne force plus le min ici pour que le message d'erreur soit cohérent avec ce que l'user voit
  const effectiveQty = qtyFieldName ? (Number.isFinite(rawQty) ? rawQty : 0) : 1;
  const unitPrice  = service.price || 0;
  const totalPrice = quantityFieldDef ? unitPrice * Math.max(effectiveQty, 1) : unitPrice;

  const currentBalance      = user?.balance ?? userBalance ?? 0;
  const isBalanceSufficient = currentBalance >= totalPrice;
  const remainingBalance    = currentBalance - totalPrice;

  // Le bouton Continuer n'est bloqué QUE par le solde insuffisant —
  // la quantité insuffisante est gérée par handleNext avec un message explicite
  const isContinueDisabled = !isBalanceSufficient;

  const handleFieldChange = (e) => {
    const { name, value } = e.target;
    const field = formFieldDefs.find(f => f.name === name);

    if (field && field.type === 'number') {
      if (value === '') { setFormFields(prev => ({ ...prev, [name]: '' })); return; }
      const numValue = parseInt(value, 10);
      if (!Number.isFinite(numValue)) return;
      const capped = field.max !== undefined && numValue > field.max ? field.max : numValue;
      setFormFields(prev => ({ ...prev, [name]: capped }));
    } else {
      setFormFields(prev => ({ ...prev, [name]: value }));
    }
  };

  const handleNumberBlur = (e) => {
    const { name } = e.target;
    const field = formFieldDefs.find(f => f.name === name);
    if (!field || field.type !== 'number') return;
    const minVal  = field.min ?? 1;
    const current = parseInt(formFields[name], 10);
    if (!Number.isFinite(current) || current < minVal) {
      setFormFields(prev => ({ ...prev, [name]: minVal }));
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setUploadError('Le fichier ne doit pas dépasser 5 Mo'); return; }
    const allowed = ['image/jpeg', 'image/png', 'image/gif', 'application/pdf'];
    if (!allowed.includes(file.type)) { setUploadError('Format accepté : JPEG, PNG, GIF, PDF'); return; }
    setSelectedFile(file);
    setUploadError('');
  };

  const validateForm = () => {
    for (const field of formFieldDefs) {
      const value = formFields[field.name]?.toString().trim() || '';
      if (field.required && !value) {
        setError(`📋 Champ requis — "${field.label}" doit être rempli.`);
        return false;
      }
      if (field.validation?.pattern && value) {
        if (!new RegExp(field.validation.pattern).test(value)) {
          setError(`❌ ${field.validation.message || `${field.label} n'est pas valide`}`);
          return false;
        }
      }
      if (field.type === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
        setError('📧 Adresse email invalide');
        return false;
      }
      if (/^(quantity|qty|credits?)$/i.test(field.name) && (field.type === 'number' || field.min != null)) {
        const n = parseInt(value, 10);
        if (!Number.isFinite(n)) {
          setError(`⚠️ "${field.label || field.name}" invalide — doit être un nombre entier.`);
          return false;
        }
        const fMin = field.min ?? 1;
        const fMax = field.max ?? null;
        if (n < fMin) {
          setError(`⚠️ Quantité minimale — La quantité minimale est ${fMin}. Vous avez saisi : ${n}.`);
          return false;
        }
        if (fMax != null && n > fMax) {
          setError(`⚠️ Quantité maximale — La quantité maximale est ${fMax}. Vous avez saisi : ${n}.`);
          return false;
        }
      }
    }
    return true;
  };

  const parseOrderError = (err) => {
    // api.js jette error.response.data directement (objet {message,success})
    // OU un Error natif (réseau coupé)
    const msg = err?.message || err?.error || '';
    if (msg && !(err instanceof Error)) {
      const m = msg.toLowerCase();
      if (m.includes('minimum'))                             return `⚠️ Quantité minimale insuffisante\n\n${msg}`;
      if (m.includes('maximum'))                             return `⚠️ Quantité maximale dépassée\n\n${msg}`;
      if (m.includes('solde') || m.includes('insuffisant')) return `💰 Solde insuffisant\n\n${msg}`;
      if (m.includes('requis'))                              return `📋 Champ obligatoire manquant\n\n${msg}`;
      if (m.includes('imei'))                                return `📱 IMEI invalide\n\n${msg}`;
      if (m.includes('email'))                               return `📧 Email invalide\n\n${msg}`;
      if (m.includes('2fa') || m.includes('facteur'))        return `🔐 2FA requis\n\n${msg}`;
      return `❌ Erreur\n\n${msg}`;
    }
    // Erreur réseau réelle (err instanceof Error sans réponse)
    if (err instanceof Error) return `🌐 Erreur de connexion\n\nVérifiez votre connexion Internet et que le serveur est démarré.`;
    return `❌ Erreur inattendue\n\nVeuillez réessayer.`;
  };

  const handleNext = () => {
    if (!isBalanceSufficient) {
      setError('💰 Solde insuffisant\n\nVeuillez recharger votre compte pour continuer.');
      return;
    }
    if (quantityFieldDef && effectiveQty < qtyMin) {
      setError(`⚠️ Quantité insuffisante — champ "${quantityFieldDef.label || 'Quantité'}"\n\nLa quantité minimale est ${qtyMin}.\nValeur actuelle : ${effectiveQty}.`);
      return;
    }
    if (validateForm()) { setError(''); setStep(2); }
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    setLoading(true);
    setError('');
    try {
      const orderPayload = service.source === 'catalog'
        ? { catalogItemId: service._id, userSubmittedData: formFields }
        : { serviceId: service._id, userSubmittedData: formFields, quantity: effectiveQty };
      const orderResponse = await orderService.placeOrder(orderPayload);
      // Manuel → data.data, Catalogue → data.order (ou data.data aussi)
      const respBody = orderResponse.data;
      const order    = respBody.data || respBody.order || {};
      if (selectedFile) {
        const formData = new FormData();
        formData.append('document', selectedFile);
        await axios.post(`/api/orders/${order._id}/upload-document`, formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
          onUploadProgress: (e) => setUploadProgress(Math.round((e.loaded * 100) / e.total)),
        });
      }
      if (updateUserBalance) updateUserBalance(respBody.newBalance);
      setSuccess('Commande confirmée avec succès !');
      setStep(3);
      if (trackOrder && order._id) {
        trackOrder({
          _id:           order._id,
          status:        order.status        || 'En cours',
          providerState: order.providerState || null,
          serviceName:   service?.name || order.serviceDetails?.name || respBody.order?.serviceName || 'Commande',
          result:        order.result        || null,
        });
      }
      setTimeout(onClose, 600);
    } catch (err) {
      setError(parseOrderError(err));
      setStep(1);
    } finally {
      setLoading(false);
    }
  };

  // ─── Rendu des champs ───────────────────────────────────────────────────────
  const inputBase = 'w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/20 transition-all text-sm';

  const renderField = (field) => {
    if (field.type === 'number' && (field.min !== undefined || field.max !== undefined)) {
      const minVal = field.min ?? 1;
      const maxVal = field.max;
      const currentValue = parseInt(formFields[field.name], 10);
      const displayValue = Number.isFinite(currentValue) ? currentValue : minVal;

      return (
        <div key={field.name} className="space-y-1.5">
          <label className="block text-sm font-medium text-slate-300">
            {field.label}
            {field.required && <span className="text-red-400 ml-1">*</span>}
            <span className="text-xs text-slate-500 font-normal ml-2">
              (min : {minVal}{maxVal !== undefined ? `, max : ${maxVal}` : ''})
            </span>
          </label>

          <div className="flex items-center gap-2">
            <button type="button"
              onClick={() => setFormFields(prev => ({ ...prev, [field.name]: Math.max(minVal, displayValue - 1) }))}
              disabled={displayValue <= minVal}
              className="flex-shrink-0 w-10 h-10 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition-all"
              title={`Minimum : ${minVal}`}
            >
              <Minus className="w-4 h-4" />
            </button>

            <input
              type="number"
              name={field.name}
              value={formFields[field.name] === '' ? '' : displayValue}
              onChange={handleFieldChange}
              onBlur={handleNumberBlur}
              min={minVal}
              max={maxVal}
              className="flex-1 text-center px-3 py-3 bg-white/5 border border-white/10 rounded-xl text-white focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/20 text-sm font-semibold"
            />

            <button type="button"
              onClick={() => {
                const newVal = maxVal !== undefined ? Math.min(maxVal, displayValue + 1) : displayValue + 1;
                setFormFields(prev => ({ ...prev, [field.name]: newVal }));
              }}
              disabled={maxVal !== undefined && displayValue >= maxVal}
              className="flex-shrink-0 w-10 h-10 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition-all"
              title={maxVal !== undefined ? `Maximum : ${maxVal}` : 'Augmenter'}
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className={`px-3 py-2 ${theme.bg} rounded-lg border ${theme.border}`}>
            <p className={`text-xs ${theme.accent}`}>
              Valeur : <span className="font-semibold">{displayValue}</span> — Plage : <span className="font-semibold">{minVal}</span> à <span className="font-semibold">{maxVal ?? '∞'}</span>
            </p>
          </div>

          {field.helpText && (
            <p className="text-xs text-slate-500 flex items-center gap-1">
              <Info className="w-3 h-3 flex-shrink-0" />{field.helpText}
            </p>
          )}
        </div>
      );
    }

    return (
      <div key={field.name} className="space-y-1.5">
        <label className="block text-sm font-medium text-slate-300">
          {field.label}
          {field.required && <span className="text-red-400 ml-1">*</span>}
        </label>
        {field.type === 'select' ? (
          <select name={field.name} value={formFields[field.name] || ''} onChange={handleFieldChange}
            className={inputBase + ' bg-slate-900'}>
            <option value="">Sélectionnez...</option>
            {field.options?.map(opt => <option key={opt.value ?? opt} value={opt.value ?? opt}>{opt.label ?? opt}</option>)}
          </select>
        ) : field.type === 'textarea' ? (
          <textarea name={field.name} value={formFields[field.name] || ''} onChange={handleFieldChange}
            placeholder={field.placeholder} rows={3}
            className={inputBase + ' resize-none'} />
        ) : (
          <div className="relative">
            <input type={field.type || 'text'} name={field.name} value={formFields[field.name] || ''}
              onChange={handleFieldChange} placeholder={field.placeholder}
              className={inputBase} />
            {field.helpText && field.name === 'imei' && (
              <HelpCircle className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500 cursor-help" title={field.helpText} />
            )}
          </div>
        )}
        {field.helpText && field.name !== 'imei' && (
          <p className="text-xs text-slate-500 flex items-center gap-1">
            <Info className="w-3 h-3 flex-shrink-0" />{field.helpText}
          </p>
        )}
      </div>
    );
  };

  const renderInstructions = (text) => {
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    return text.split(urlRegex).map((part, i) =>
      urlRegex.test(part)
        ? <a key={i} href={part} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300 underline underline-offset-2 break-all">
            {part}<ExternalLink className="w-3 h-3 flex-shrink-0" />
          </a>
        : <span key={i}>{part}</span>
    );
  };

  return (
    <div className={`fixed inset-0 z-50 flex items-center justify-center p-4 transition-all duration-300 ${
      modalVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
    }`}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />

      <div className={`relative bg-slate-900 border border-white/10 rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col transform transition-all duration-300 ${
        modalVisible ? 'scale-100 translate-y-0' : 'scale-95 translate-y-4'
      }`}>
        {/* Top gradient line */}
        <div className={`absolute top-0 left-0 right-0 h-px bg-gradient-to-r ${theme.gradient} rounded-t-3xl`} />

        <button onClick={onClose}
          className="absolute top-4 right-4 z-10 p-2 rounded-lg bg-white/5 border border-white/10 text-slate-400 hover:text-white hover:bg-white/10 transition-all">
          <X className="w-5 h-5" />
        </button>

        <div ref={scrollRef} className="overflow-y-auto flex-1 p-6 pt-7">

          {/* En-tête */}
          <div className="flex items-center gap-4 mb-5">
            <div className={`w-12 h-12 rounded-xl bg-gradient-to-r ${theme.gradient} p-0.5 flex-shrink-0`}>
              <div className="relative w-full h-full rounded-xl bg-slate-900 flex items-center justify-center overflow-hidden">
                <Icon className="w-6 h-6 text-white/80" />
                {service.imageUrl && (
                  <img
                    src={service.imageUrl}
                    alt=""
                    className="absolute inset-0 w-full h-full object-contain p-1"
                    onError={e => { e.currentTarget.style.display = 'none'; }}
                  />
                )}
              </div>
            </div>
            <div>
              <h2 className="text-xl font-bold text-white leading-tight">{serviceName}</h2>
              <p className="text-sm text-slate-500">Étape {step} sur 3</p>
            </div>
          </div>

          {/* Barre de progression */}
          <div className="flex gap-1 mb-5">
            {[1, 2, 3].map(s => (
              <div key={s} className={`flex-1 h-1 rounded-full transition-all duration-500 ${
                s <= step ? `bg-gradient-to-r ${theme.gradient}` : 'bg-white/10'
              }`} />
            ))}
          </div>

          {/* Récapitulatif service */}
          <div className={`${theme.bg} border ${theme.border} p-4 rounded-xl mb-4`}>
            <div className="flex justify-between items-start gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-white truncate">{serviceName}</p>
                <p className="text-sm text-slate-400 mt-0.5 line-clamp-2">
                  {serviceDescription}
                </p>
              </div>
              <div className="text-right flex-shrink-0">
                <span className={`text-xs ${theme.accent}`}>{quantityFieldDef ? 'Total' : 'Prix'}</span>
                <p className={`text-2xl font-bold ${theme.accent}`}>{formatPrice(totalPrice)}</p>
                {quantityFieldDef && (
                  <p className="text-xs text-slate-500">{formatPrice(unitPrice)} × {effectiveQty}</p>
                )}
              </div>
            </div>
            {service.deliveryTime && (
              <div className="flex items-center gap-1.5 mt-3 pt-3 border-t border-white/5 text-sm text-slate-400">
                <Clock className="w-4 h-4" />
                <span>Délai : {service.deliveryTime}</span>
              </div>
            )}
          </div>

          {/* Récapitulatif prix détaillé — Credit uniquement */}
          {quantityFieldDef && (
            <div className="bg-white/5 border border-white/10 rounded-xl mb-4 overflow-hidden">
              <div className="px-4 py-2.5 bg-white/5 border-b border-white/10">
                <span className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Détail du prix</span>
              </div>
              <dl className="divide-y divide-white/5 text-sm">
                <div className="flex justify-between items-center px-4 py-2.5">
                  <dt className="text-slate-400">Prix unitaire</dt>
                  <dd className={`font-semibold ${theme.accent}`}>{formatPrice(unitPrice)}</dd>
                </div>
                <div className="flex justify-between items-center px-4 py-2.5">
                  <dt className="text-slate-400">Quantité</dt>
                  <dd className="font-semibold text-white">{effectiveQty}</dd>
                </div>
                <div className="flex justify-between items-center px-4 py-2.5 bg-white/[0.03]">
                  <dt className="font-medium text-white">Total à déduire</dt>
                  <dd className={`font-bold text-lg ${theme.accent}`}>{formatPrice(totalPrice)}</dd>
                </div>
              </dl>
            </div>
          )}

          {/* Solde */}
          <div className={`rounded-xl mb-5 border overflow-hidden ${
            isBalanceSufficient
              ? 'border-emerald-500/20'
              : 'border-red-500/20'
          }`}>
            <div className={`flex items-center justify-between px-4 py-2.5 ${
              isBalanceSufficient ? 'bg-emerald-500/10' : 'bg-red-500/10'
            }`}>
              <div className="flex items-center gap-2">
                <CreditCard className={`w-4 h-4 ${isBalanceSufficient ? 'text-emerald-400' : 'text-red-400'}`} />
                <span className="text-sm font-medium text-slate-300">Solde disponible</span>
              </div>
              <span className={`font-bold ${isBalanceSufficient ? 'text-emerald-400' : 'text-red-400'}`}>
                {formatBalance(currentBalance)}
              </span>
            </div>
            {isBalanceSufficient ? (
              <div className="flex items-center justify-between px-4 py-2.5 bg-white/[0.02] border-t border-white/10">
                <span className="text-sm text-slate-400">Solde après commande</span>
                <span className="font-bold text-emerald-400">{formatBalance(remainingBalance)}</span>
              </div>
            ) : (
              <div className="px-4 py-3 bg-white/[0.02] border-t border-white/10 flex items-center justify-between gap-3">
                <p className="text-xs text-red-400">
                  Solde insuffisant — il manque <span className="font-bold">{formatBalance(totalPrice - currentBalance)}</span>
                </p>
                {user?.role !== 'utilisateur-employer' && (
                  <button
                    type="button"
                    onClick={() => { onClose(); navigate(`/client/add-funds?missing=${Math.ceil(totalPrice - currentBalance)}`); }}
                    className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-violet-600 text-white text-xs font-bold shadow hover:opacity-90 transition-opacity"
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    Recharger
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Instructions admin */}
          {serviceDetails?.instructions && (
            <div className="mb-5 rounded-xl border border-amber-500/20 overflow-hidden">
              <div className="flex items-center gap-2 px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/20">
                <FileText className="w-4 h-4 text-amber-400 flex-shrink-0" />
                <span className="text-sm font-semibold text-amber-400">Instructions</span>
              </div>
              <div className="p-4 max-h-52 overflow-y-auto bg-white/[0.02]">
                <p className="text-sm text-slate-300 whitespace-pre-wrap leading-relaxed">
                  {renderInstructions(serviceDetails.instructions)}
                </p>
              </div>
            </div>
          )}

          {fetchingDetails && (
            <div className="flex items-center justify-center py-6 text-slate-500">
              <Loader className="w-5 h-5 animate-spin mr-2" />
              <span className="text-sm">Chargement du service...</span>
            </div>
          )}

          {/* ── Étape 1 : Formulaire ── */}
          {step === 1 && !fetchingDetails && (
            <div className="space-y-4">
              {formFieldDefs.map(renderField)}

              {/* ── Guides d'utilisation ── */}
              {Array.isArray(service?.guides) && service.guides.length > 0 && (
                <div className="pt-2">
                  <div className={`flex items-center gap-2 px-3 py-2 rounded-t-xl ${theme.bg} border border-b-0 ${theme.border}`}>
                    <FileText className={`w-3.5 h-3.5 ${theme.accent} flex-shrink-0`} />
                    <span className={`text-xs font-semibold ${theme.accent} uppercase tracking-wide`}>
                      Guides d'utilisation
                    </span>
                    <span className={`ml-auto text-xs ${theme.accent} opacity-60`}>{service.guides.length}</span>
                  </div>
                  <div className={`border ${theme.border} rounded-b-xl overflow-hidden divide-y divide-white/5`}>
                    {service.guides.map((g, i) => (
                      <div key={i}>
                        <button
                          type="button"
                          onClick={() => setOpenGuides(prev => ({ ...prev, [i]: !prev[i] }))}
                          className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-white/5 transition-colors"
                        >
                          <span className={`w-6 h-6 rounded-full bg-gradient-to-br ${theme.gradient} flex items-center justify-center text-xs font-bold text-white shrink-0`}>
                            {i + 1}
                          </span>
                          <span className="text-sm font-medium text-white flex-1 leading-snug">
                            {g.title || `Guide ${i + 1}`}
                          </span>
                          <ChevronDown className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-200 ${openGuides[i] ? 'rotate-180' : ''}`} />
                        </button>
                        {openGuides[i] && (
                          <div className="px-4 pb-4 pt-1 bg-white/[0.02]">
                            <p className="text-sm text-slate-300 whitespace-pre-wrap leading-relaxed pl-9">{g.content}</p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Avertissement quantité minimale — affiché dès que la valeur passe sous le seuil */}
              {quantityFieldDef && effectiveQty < qtyMin && (
                <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-amber-300">
                      Quantité minimale non atteinte
                    </p>
                    <p className="text-xs text-amber-400/80 mt-0.5">
                      Le champ <strong>«&nbsp;{quantityFieldDef.label || 'Quantité'}&nbsp;»</strong> requiert au minimum <strong>{qtyMin}</strong>.
                      Valeur actuelle&nbsp;: <strong>{effectiveQty}</strong>.
                    </p>
                  </div>
                </div>
              )}

              {error && (
                <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
                    <div className="flex-1">
                      {error.split('\n').map((line, idx) =>
                        line.trim() && <p key={idx} className="text-sm text-red-300 font-medium mb-1">{line}</p>
                      )}
                    </div>
                  </div>
                  {error.includes('Solde insuffisant') && user?.role !== 'utilisateur-employer' && (
                    <button
                      type="button"
                      onClick={() => { onClose(); navigate(`/client/add-funds?missing=${Math.ceil(totalPrice - currentBalance)}`); }}
                      className="mt-3 w-full py-2 px-4 bg-gradient-to-r from-cyan-500 to-violet-600 hover:opacity-90 text-white rounded-lg text-xs font-semibold transition-opacity flex items-center justify-center gap-2"
                    >
                      <CreditCard className="w-3.5 h-3.5" /> Recharger le compte
                    </button>
                  )}
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button type="button" onClick={onClose}
                  className="flex-1 px-4 py-3 bg-white/5 border border-white/10 text-slate-400 rounded-xl hover:bg-white/10 hover:text-white transition-all text-sm font-medium">
                  Annuler
                </button>
                
                <button type="button" onClick={handleNext} disabled={isContinueDisabled}
                  className="flex-1 px-4 py-3 bg-gradient-to-r from-cyan-500 to-violet-600 text-white rounded-xl hover:opacity-90 disabled:opacity-30 disabled:cursor-not-allowed transition-all text-sm font-semibold flex items-center justify-center gap-2 group">
                  Continuer
                  <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </button>
              </div>
            </div>
          )}

          {/* ── Étape 2 : Confirmation ── */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="bg-white/5 border border-white/10 p-4 rounded-xl">
                <h3 className="font-semibold text-white mb-3">Récapitulatif</h3>
                <dl className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-slate-400">Service</dt>
                    <dd className="font-medium text-white">{serviceName}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-400">{quantityFieldDef ? 'Prix unitaire' : 'Prix'}</dt>
                    <dd className={`font-medium ${theme.accent}`}>{formatPrice(unitPrice)}</dd>
                  </div>
                  {formFieldDefs.map(field => {
                    const value = formFields[field.name];
                    if (!value) return null;
                    return (
                      <div key={field.name} className="flex justify-between gap-4">
                        <dt className="text-slate-400 flex-shrink-0">{field.label}</dt>
                        <dd className="font-mono text-white text-right break-all">
                          {field.type === 'password' ? '••••••••' : value}
                        </dd>
                      </div>
                    );
                  })}
                  {quantityFieldDef && (
                    <div className="flex justify-between pt-1 border-t border-dashed border-white/10">
                      <dt className="font-medium text-white">Total ({effectiveQty} × {formatPrice(unitPrice)})</dt>
                      <dd className={`font-bold ${theme.accent}`}>{formatPrice(totalPrice)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between pt-2 border-t border-white/10">
                    <dt className="font-medium text-white">Solde après commande</dt>
                    <dd className="font-bold text-emerald-400">{formatBalance(remainingBalance)}</dd>
                  </div>
                </dl>
              </div>

              <div className="flex gap-3">
                <button type="button" onClick={() => setStep(1)}
                  className="flex-1 px-4 py-3 bg-white/5 border border-white/10 text-slate-400 rounded-xl hover:bg-white/10 hover:text-white transition-all text-sm font-medium">
                  Retour
                </button>
                <button type="button" onClick={handleSubmit}
                  disabled={loading || !isBalanceSufficient}
                  className="flex-1 px-4 py-3 bg-gradient-to-r from-emerald-500 to-cyan-500 text-white rounded-xl hover:opacity-90 disabled:opacity-30 transition-all text-sm font-semibold">
                  {loading
                    ? <span className="flex items-center justify-center gap-2"><Loader className="w-4 h-4 animate-spin" /> Traitement...</span>
                    : 'Confirmer la commande'
                  }
                </button>
              </div>
            </div>
          )}

          {/* ── Étape 3 : Succès ── */}
          {step === 3 && (
            <div className="text-center py-8">
              <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-emerald-500/10 border border-emerald-500/20 mb-4">
                <CheckCircle className="w-10 h-10 text-emerald-400" />
              </div>
              <h3 className="text-xl font-bold text-white mb-2">
                {success || 'Commande confirmée !'}
              </h3>
              <p className="text-slate-400 text-sm">
                Votre commande a été traitée avec succès. Vous allez être redirigé...
              </p>
              {uploadProgress > 0 && uploadProgress < 100 && (
                <div className="mt-4">
                  <div className="w-full bg-white/10 rounded-full h-1.5">
                    <div className="bg-gradient-to-r from-cyan-500 to-violet-600 h-1.5 rounded-full transition-all duration-300" style={{ width: `${uploadProgress}%` }} />
                  </div>
                  <p className="text-sm text-slate-400 mt-2">Téléversement : {uploadProgress}%</p>
                </div>
              )}
            </div>
          )}

        </div>

        {/* ── Boutons de navigation scroll ── */}
        {(canScrollDown || canScrollUp) && (
          <div className="absolute right-4 bottom-6 z-20 flex flex-col gap-2 pointer-events-none">
            {canScrollUp && (
              <button
                type="button"
                onClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
                title="Remonter en haut"
                className={`pointer-events-auto w-9 h-9 rounded-full bg-slate-700/90 backdrop-blur-sm border border-white/20 flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-600 shadow-xl transition-all ${
                  isScrolling ? 'animate-pulse ring-2 ring-white/20' : ''
                }`}
              >
                <ChevronUp className="w-5 h-5" />
              </button>
            )}
            {canScrollDown && (
              <button
                type="button"
                onClick={() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })}
                title="Aller au bouton confirmer"
                className={`pointer-events-auto w-9 h-9 rounded-full bg-slate-700/90 backdrop-blur-sm border border-white/20 flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-600 shadow-xl transition-all ${
                  isScrolling ? 'animate-pulse ring-2 ring-white/20' : ''
                }`}
              >
                <ChevronDown className="w-5 h-5" />
              </button>
            )}
          </div>
        )}

      </div>
    </div>
  );
};

export default ServiceModal;
