// src/components/ServiceModal.jsx
import { useState, useEffect, useRef, useCallback } from 'react';
import {
  X, CreditCard, AlertCircle, CheckCircle,
  Smartphone, Key, Globe, Clock, FileText,
  Info, ChevronRight, ChevronDown, ChevronUp, Loader,
  Server, Wifi, ExternalLink, Plus, Minus,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import serviceService from '../services/serviceService';
import orderService from '../services/orderService';
import { formError, initialValues, isSecretField, orderForm } from '../utils/orderForm';
import { useRequestKey } from '../hooks/useRequestKey';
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
  const requestKey = useRequestKey('order');
  const { i18n } = useTranslation();
  const lang = i18n.language?.slice(0, 2) || 'fr';
  const { name: serviceName, description: serviceDescription } = localizeService(service, lang);


  const [serviceDetails, setServiceDetails] = useState(null);
  const [formFields, setFormFields]         = useState({});
  const [loading, setLoading]               = useState(false);
  const [fetchingDetails, setFetchingDetails] = useState(false);
  const [error, setError]                   = useState('');
  const [success, setSuccess]               = useState('');
  const [quantity, setQuantity]             = useState(1);
  const [step, setStep]                     = useState(1);
  const [modalVisible, setModalVisible]     = useState(false);
  const [openGuides, setOpenGuides]         = useState({});
  const [priceUpdate, setPriceUpdate]       = useState(null); // nouveau prix annoncé par le serveur, à confirmer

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

  // Fermeture : un prix corrigé par le serveur ne survit pas à la fenêtre qui l'a reçu.
  useEffect(() => { if (!isOpen) setPriceUpdate(null); }, [isOpen]);

  useEffect(() => {
    if (!service) { setServiceDetails(null); return undefined; }

    setError('');
    setSuccess('');
    setStep(1);
    setPriceUpdate(null); // un prix corrigé par le serveur ne vaut que pour le produit qui l'a reçu

    const show = (product) => {
      const form = orderForm(product);
      setServiceDetails(product);
      setFormFields(initialValues(form));
      setQuantity(form.quantity?.min ?? 1);
    };
    if (service.source === 'catalog') { show(service); return undefined; }

    let current = true;
    setServiceDetails(null);
    setFetchingDetails(true);
    serviceService.getServiceById(service._id)
      .then(res => { if (current) show(res.data?.data || res.data); })
      .catch(err => { if (current) setError(err.message); })
      .finally(() => { if (current) setFetchingDetails(false); });
    return () => { current = false; };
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

  const form       = orderForm(serviceDetails);
  const unitPrice  = priceUpdate ?? serviceDetails?.price ?? service.price ?? 0;
  const billedQty  = form.quantity ? (Number.isInteger(quantity) ? Math.max(quantity, 1) : 1) : 1;
  const totalPrice = unitPrice * billedQty;

  const currentBalance      = user?.balance ?? userBalance ?? 0;
  const isBalanceSufficient = currentBalance >= totalPrice;
  const remainingBalance    = currentBalance - totalPrice;

  // Continuer reste possible avec un champ incomplet : le message dit lequel.
  const isContinueDisabled = !isBalanceSufficient || !serviceDetails;

  const handleFieldChange = (e) => {
    const { name, value } = e.target;
    setFormFields(prev => ({ ...prev, [name]: value }));
  };

  const handleNext = () => {
    const problem = formError(form, formFields, quantity);
    setError(problem);
    if (!problem) setStep(2);
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    setLoading(true);
    setError('');
    try {
      const request = {
        ...(service.source === 'catalog' ? { catalogItemId: service._id } : { serviceId: service._id }),
        userSubmittedData: formFields,
        quantity: form.quantity ? quantity : 1,
        expectedUnitPrice: unitPrice, // prix vu par le client : s'il a changé, rien n'est débité
      };
      const { data: respBody } = await orderService.placeOrder({ ...request, idempotencyKey: requestKey.keyFor(request) });
      requestKey.settle();

      const order = respBody.data || {};
      if (updateUserBalance) updateUserBalance(respBody.newBalance);
      setSuccess('Commande confirmée avec succès !');
      setStep(3);
      if (trackOrder && order._id) {
        trackOrder({
          _id:           order._id,
          status:        order.status        || 'En cours',
          providerState: order.providerState || null,
          serviceName:   service.name || order.serviceDetails?.name || 'Commande',
        });
      }
      setTimeout(onClose, 600);
    } catch (err) {
      requestKey.settle(err);
      if (err.code === 'PRICE_CHANGED' && Number.isFinite(err.currentUnitPrice)) {
        setPriceUpdate(err.currentUnitPrice); // le récapitulatif affiche le nouveau prix ; « Confirmer » commande à ce prix
        setError(err.message);
        return;
      }
      // Sans réponse du serveur, on reste sur « Confirmer » : renvoyer la même commande ne la passe pas deux fois.
      setError(err.isNetworkError || err.httpStatus >= 500
        ? `${err.message}\nVotre commande a peut-être été enregistrée. Cliquez de nouveau sur « Confirmer la commande » : elle ne sera pas passée deux fois.`
        : [err.message, ...(Array.isArray(err.errors) ? err.errors : [])].join('\n'));
      if (!err.isNetworkError && err.httpStatus < 500) setStep(1);
    } finally {
      setLoading(false);
    }
  };

  const inputBase = 'w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/20 transition-all text-sm';

  const stepQuantity = (delta) => setQuantity(prev => {
    const next = (Number.isInteger(prev) ? prev : form.quantity.min) + delta;
    return Math.max(form.quantity.min, form.quantity.max === null ? next : Math.min(next, form.quantity.max));
  });
  const stepButton = 'flex-shrink-0 w-10 h-10 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-40 transition-colors';

  const renderQuantity = ({ label, min, max }) => (
    <div className="space-y-1.5">
      <label htmlFor="order-quantity" className="block text-sm font-medium text-slate-300">
        {label}<span className="text-red-400 ml-1">*</span>
        <span className="text-xs text-slate-500 font-normal ml-2">(min : {min}{max !== null ? `, max : ${max}` : ''})</span>
      </label>
      <div className="flex items-center gap-2">
        <button type="button" aria-label="Diminuer la quantité" onClick={() => stepQuantity(-1)} disabled={quantity <= min} className={stepButton}>
          <Minus className="w-4 h-4" />
        </button>
        <input
          id="order-quantity" type="number" inputMode="numeric" step="1" min={min} max={max ?? undefined} value={quantity}
          onChange={e => setQuantity(/^\d+$/.test(e.target.value) ? Number(e.target.value) : '')}
          className="flex-1 min-w-0 text-center px-3 py-3 bg-white/5 border border-white/10 rounded-xl text-white focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/30 text-sm"
        />
        <button type="button" aria-label="Augmenter la quantité" onClick={() => stepQuantity(1)} disabled={max !== null && quantity >= max} className={stepButton}>
          <Plus className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  const INPUT_TYPES = { email: 'email', number: 'number', date: 'date', password: 'password', url: 'url' };
  const renderField = (field, i) => {
    const common = { id: `order-field-${i}`, name: field.name, value: formFields[field.name] ?? '', onChange: handleFieldChange };
    return (
      <div key={field.name} className="space-y-1.5">
        <label htmlFor={common.id} className="block text-sm font-medium text-slate-300">
          {field.label}
          {field.required && <span className="text-red-400 ml-1">*</span>}
        </label>
        {field.options.length > 0 ? (
          <select {...common} className={inputBase + ' bg-slate-900'}>
            <option value="">Sélectionnez...</option>
            {field.options.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
          </select>
        ) : field.type === 'textarea' ? (
          <textarea {...common} placeholder={field.placeholder} rows={3} className={inputBase + ' resize-none'} />
        ) : (
          <input {...common} type={INPUT_TYPES[field.type] || 'text'} step={field.type === 'number' ? 'any' : undefined}
            placeholder={field.placeholder} autoComplete={isSecretField(field) ? 'off' : undefined} className={inputBase} />
        )}
        {field.help && (
          <p className="text-xs text-slate-500 flex items-center gap-1">
            <Info className="w-3 h-3 flex-shrink-0" />{field.help}
          </p>
        )}
      </div>
    );
  };

  const recharge = () => { onClose(); navigate(`/client/add-funds?missing=${Math.ceil(totalPrice - currentBalance)}`); };
  const errorBox = error && (
    <div role="alert" className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl">
      <div className="flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          {error.split('\n').map((line, idx) => line.trim() && <p key={idx} className="text-sm text-red-300 font-medium mb-1 break-words">{line}</p>)}
        </div>
      </div>
    </div>
  );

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
                <span className={`text-xs ${theme.accent}`}>{form.quantity ? 'Total' : 'Prix'}</span>
                <p className={`text-2xl font-bold ${theme.accent}`}>{formatPrice(totalPrice)}</p>
                {form.quantity && (
                  <p className="text-xs text-slate-500">{formatPrice(unitPrice)} × {billedQty}</p>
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
          {form.quantity && (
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
                  <dd className="font-semibold text-white">{billedQty}</dd>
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
                    onClick={recharge}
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
              {form.quantity && renderQuantity(form.quantity)}
              {form.fields.map(renderField)}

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

              {errorBox}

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
                    <dt className="text-slate-400">{form.quantity ? 'Prix unitaire' : 'Prix'}</dt>
                    <dd className={`font-medium ${theme.accent}`}>{formatPrice(unitPrice)}</dd>
                  </div>
                  {form.fields.map(field => {
                    const value = formFields[field.name];
                    if (!value) return null;
                    return (
                      <div key={field.name} className="flex justify-between gap-4">
                        <dt className="text-slate-400 flex-shrink-0">{field.label}</dt>
                        <dd className="font-mono text-white text-right break-all">
                          {isSecretField(field) ? '••••••••' : value}
                        </dd>
                      </div>
                    );
                  })}
                  {form.quantity && (
                    <div className="flex justify-between pt-1 border-t border-dashed border-white/10">
                      <dt className="font-medium text-white">Total ({billedQty} × {formatPrice(unitPrice)})</dt>
                      <dd className={`font-bold ${theme.accent}`}>{formatPrice(totalPrice)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between pt-2 border-t border-white/10">
                    <dt className="font-medium text-white">Solde après commande</dt>
                    <dd className="font-bold text-emerald-400">{formatBalance(remainingBalance)}</dd>
                  </div>
                </dl>
              </div>

              {errorBox}

              <div className="flex gap-3">
                <button type="button" onClick={() => { setError(''); setStep(1); }}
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
