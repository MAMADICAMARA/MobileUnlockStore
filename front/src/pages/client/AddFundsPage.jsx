// src/pages/client/AddFundsPage.jsx
import { useState, useEffect, useRef, useMemo } from 'react';
import { useTranslation, Trans } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { CreditCard, Banknote, History, MessageCircle, Shield, CheckCircle, Loader2 } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import paymentService from '../../services/paymentService';
import { whatsappUrl } from '../../config/contact';

// Aucun montant ni taux écrit ici (ADR-002) : minimum, maximum et taux viennent du moyen de paiement
// enregistré en base. Un moyen de paiement incomplet n'est pas utilisable ; rien n'est deviné.
const formatFG = (n) => new Intl.NumberFormat('fr-FR').format(n || 0);
const isFG = (currency) => currency === 'FG' || currency === 'GNF';
const positive = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;

const AddFundsPage = () => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const accountRef = user?.id ? String(user.id).slice(-8) : '—';
  const [searchParams] = useSearchParams();
  const missingFromOrder = Number(searchParams.get('missing')) || 0;
  const [amount, setAmount] = useState(missingFromOrder || '');
  const [selectedMethod, setSelectedMethod] = useState('admin');
  const [submitted, setSubmitted] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState('');

  // ── Paiement automatique (chargé dynamiquement, désactivé par défaut) ──────
  const [settings, setSettings] = useState(null);
  const [providers, setProviders] = useState([]);

  useEffect(() => {
    const loadAutoPayment = async () => {
      try {
        const settingsRes = await paymentService.getSettings();
        setSettings(settingsRes.data.data);
        if (settingsRes.data.data?.automaticPaymentEnabled) {
          const providersRes = await paymentService.getProviders();
          setProviders(providersRes.data.data || []);
        }
      } catch (err) {
        setPayError(err.message);
      }
    };
    loadAutoPayment();
  }, []);

  const selectedProvider = providers.find(p => p._id === selectedMethod);

  const limits = selectedProvider?.limits;
  // Même règle que le serveur (utils/paymentHelpers.rateOf) : taux > 1, sinon taux absent.
  const rateOfLimits = (l) => (!l || isFG(l.currency) ? 1 : (positive(l.exchangeRateToProviderCurrency) && l.exchangeRateToProviderCurrency > 1 ? l.exchangeRateToProviderCurrency : null));
  const providerRate = selectedProvider ? rateOfLimits(limits) : 1;
  // Demande à l'admin (WhatsApp) : pas de minimum en base, l'admin traite la demande lui-même.
  const minAmount = selectedProvider && positive(limits?.minAmount) ? limits.minAmount : null;
  const providerReady = !selectedProvider || (providerRate !== null && minAmount !== null && positive(limits?.maxAmount));
  // Décimales autorisées, aucun pas imposé (plus de restriction aux multiples arrondis).
  const amountStep = 'any';
  const providerCurrency = selectedProvider?.limits?.currency;
  const amountCurrency = !providerCurrency || isFG(providerCurrency) ? 'FG' : providerCurrency;

  // Conversion automatique au changement de provider
  // On stocke {currency, rate} du provider précédent pour toujours avoir le taux
  const prevStateRef = useRef(undefined);
  useEffect(() => {
    const prev = prevStateRef.current;
    const prevCurrency = prev?.currency || 'FG';
    const nextCurrency = selectedProvider?.limits?.currency || 'FG';

    if (prev !== undefined && prevCurrency !== nextCurrency) {
      // Le taux est toujours côté devise étrangère ; sans taux en base, le montant est effacé (jamais converti à 1).
      const rate = isFG(prevCurrency)
        ? rateOfLimits(selectedProvider?.limits)  // FG→USD : taux du nouveau
        : prev.rate;                              // USD→FG : taux de l'ancien

      setAmount(cur => {
        if (isFG(nextCurrency) && isFG(prevCurrency)) return cur;                       // FG ↔ GNF : même monnaie
        if (cur === '' || !positive(rate) || !isFG(nextCurrency) === !isFG(prevCurrency)) return ''; // USD ↔ USDT ou taux absent
        if (isFG(prevCurrency)) {
          // FG → devise étrangère : diviser  ex: 100000 / 10000 = 10
          return Math.round((cur / rate) * 100) / 100;
        } else {
          // devise étrangère → FG : multiplier  ex: 10 * 10000 = 100000
          return Math.round(cur * rate);
        }
      });
    }

    prevStateRef.current = {
      currency: nextCurrency,
      rate: rateOfLimits(selectedProvider?.limits),
    };
  }, [selectedMethod]); // eslint-disable-line

  // Frais spécifiques au provider sélectionné (remplacent les frais globaux si définis)
  const providerFees = selectedProvider?.fees;
  const effectiveFees = providerFees?.enabled ? providerFees : settings?.fees;

  const paymentMethods = [
    { id: 'admin', slug: 'admin', name: t('addFunds.contactAdmin'), description: t('addFunds.contactAdminDesc'), icon: MessageCircle },
    ...providers.map(p => ({
      id: p._id,
      slug: p.slug,
      name: p.name,
      description: p.supportedMethods?.join(', ') || t('addFunds.onlinePayment'),
      icon: p.type === 'card' ? Shield : p.type === 'crypto' ? Banknote : CreditCard,
    })),
  ];

  const feePreview = useMemo(() => {
    const value = Number(amount);
    if (!effectiveFees?.enabled || !effectiveFees.displayToClient || !positive(value)) return null;
    const fees = effectiveFees;
    let f = 0;
    if (fees.type === 'percentage' || fees.type === 'both') f += value * (fees.percentage / 100);
    if (fees.type === 'fixed' || fees.type === 'both') f += fees.fixedAmount;
    f = amountCurrency === 'FG' ? Math.round(f) : Math.round(f * 100) / 100;
    const total = fees.appliedTo === 'client' ? value + f : value;
    return { fees: f, total };
  }, [effectiveFees, amount, amountCurrency]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setPayError('');

    const parsed = Number(amount);

    // Validation stricte frontend
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setPayError(t('addFunds.errorInvalidAmount')); return;
    }
    if (!providerReady) {
      setPayError(t('addFunds.errorProviderNotReady')); return;
    }
    if (minAmount !== null && parsed < minAmount) {
      setPayError(t('addFunds.errorMinAmount', { min: amountCurrency === 'FG' ? formatFG(minAmount) : minAmount, currency: amountCurrency })); return;
    }
    const maxAmount = selectedProvider?.limits?.maxAmount;
    if (maxAmount && parsed > maxAmount) {
      setPayError(t('addFunds.errorMaxAmount', { max: amountCurrency === 'FG' ? formatFG(maxAmount) : maxAmount, currency: amountCurrency })); return;
    }
    // Décimales autorisées, mais au plus 2 chiffres après la virgule (précision monétaire ; tolérance 1e-3 pour le bruit flottant).
    if (Math.abs(Math.round(parsed * 100) - parsed * 100) > 1e-3) {
      setPayError(t('addFunds.errorMaxDecimals')); return;
    }

    if (selectedMethod === 'admin') {
      window.open(whatsappUrl(
        `Bonjour Admin, je souhaite ajouter ${formatFG(parsed)} FG à mon compte (${user?.email}, ID : ${accountRef}). Solde actuel : ${formatFG(user?.balance)} FG.`
      ), '_blank', 'noopener');
      setSubmitted(true);
      setTimeout(() => setSubmitted(false), 3000);
      return;
    }

    // Vérifier que le provider sélectionné est bien dans la liste active
    if (!selectedProvider) {
      setPayError(t('addFunds.errorInvalidMethod')); return;
    }

    // Provider de paiement automatique sélectionné
    setPaying(true);
    try {
      const res = await paymentService.initiate({ providerId: selectedMethod, amount: parsed });
      window.location.href = res.data.paymentUrl;
    } catch (err) {
      setPayError(err.message || t('addFunds.errorInitPayment'));
      setPaying(false);
    }
  };

  return (
    <div className="w-full">
      <main className="w-full max-w-6xl mx-auto px-2 py-2 sm:px-6 sm:py-8">

        {/* En-tête */}
        <div className="text-center mb-6 sm:mb-10">
          <h1 className="text-2xl sm:text-4xl font-bold mb-2">
            <span className="bg-gradient-to-r from-blue-600 to-purple-600 text-transparent bg-clip-text">
              {t('addFunds.title')}
            </span>
          </h1>
          <p className="text-sm sm:text-lg text-gray-500 dark:text-gray-400">
            {t('addFunds.subtitle')}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6">

          {/* ── Colonne gauche ── */}
          <div className="space-y-4">

            {/* Carte solde */}
            <div className="overflow-hidden rounded-xl sm:rounded-2xl shadow sm:shadow-lg bg-gradient-to-br from-blue-500 to-purple-600 p-5 sm:p-6 text-white">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base sm:text-lg font-semibold">{t('nav.balanceLabel')}</h2>
                <CreditCard className="w-6 h-6 text-blue-100" />
              </div>
              <div className="flex items-baseline gap-1 mb-1">
                <span className="text-3xl sm:text-5xl font-black leading-none">
                  {formatFG(user?.balance)}
                </span>
                <span className="text-xl sm:text-2xl font-bold">FG</span>
              </div>
              <p className="text-blue-100 text-xs sm:text-sm mb-4">
                {t('addFunds.accountId')} #{accountRef}
              </p>
              <div className="pt-3 border-t border-white/20">
                <p className="text-xs text-blue-100">
                  {t('addFunds.creditedImmediately')}
                </p>
              </div>
            </div>

            {/* Avantages */}
            <div className="overflow-hidden rounded-xl sm:rounded-2xl shadow sm:shadow-lg bg-white dark:bg-slate-800 p-4 sm:p-5">
              <h3 className="text-base font-bold text-gray-900 dark:text-white mb-3">{t('addFunds.benefits')}</h3>
              <div className="space-y-2">
                {[
                  t('addFunds.benefit1'),
                  t('addFunds.benefit2'),
                  t('addFunds.benefit3'),
                  t('addFunds.benefit4'),
                ].map((text) => (
                  <div key={text} className="flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0" />
                    <p className="text-gray-700 dark:text-gray-300 text-sm">{text}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Historique */}
            <div className="hidden sm:block overflow-hidden rounded-xl sm:rounded-2xl shadow sm:shadow-lg bg-white dark:bg-slate-800 p-4 sm:p-5">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-blue-500 flex-shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t('addFunds.historyTitle')}</h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">{t('addFunds.historyDesc')}</p>
                </div>
              </div>
            </div>
          </div>

          {/* ── Colonne droite : formulaire ── */}
          <div className="overflow-hidden rounded-xl sm:rounded-2xl shadow sm:shadow-lg bg-white dark:bg-slate-800 p-4 sm:p-6">
            <h2 className="text-lg sm:text-2xl font-bold text-gray-900 dark:text-white mb-5">
              {t('addFunds.amountLabel')} / {t('addFunds.methodLabel')}
            </h2>

            <form onSubmit={handleSubmit} className="space-y-5">

              {/* Bandeau montant manquant */}
              {missingFromOrder > 0 && (
                <div className="flex items-center gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 text-sm text-amber-800 dark:text-amber-300">
                  <CreditCard className="w-4 h-4 shrink-0" />
                  <Trans i18nKey="addFunds.missingBanner" values={{ amount: formatFG(missingFromOrder) }} components={{ strong: <strong /> }} />
                </div>
              )}

              {/* Montant personnalisé */}
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 uppercase tracking-wide mb-2">
                  {t('addFunds.customAmount')}
                </label>
                <div className="flex items-center gap-2 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl px-4 py-2.5">
                  <input
                    type="number"
                    min={minAmount ?? undefined}
                    step={amountStep}
                    aria-label={t('addFunds.customAmount')}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value === '' ? '' : Number(e.target.value))}
                    className="flex-1 bg-transparent focus:outline-none text-gray-900 dark:text-white text-sm"
                    placeholder={t('addFunds.amountPlaceholder')}
                  />
                  <span className="font-bold text-gray-700 dark:text-white text-sm">{amountCurrency}</span>
                </div>
                {!providerReady && <p role="alert" className="mt-1.5 text-xs text-red-600 dark:text-red-400">{t('addFunds.errorProviderNotReady')}</p>}
                <p className="mt-1.5 text-xs text-gray-400 dark:text-gray-500">
                  {minAmount !== null && <>{t('addFunds.minAmount')} : {amountCurrency === 'FG' ? formatFG(minAmount) : minAmount} {amountCurrency}</>}
                  {amountCurrency !== 'FG' && providerRate !== null && (
                    <span className="ml-2 text-blue-500">
                      ≈ {formatFG(Math.round((Number(amount) || 0) * providerRate))} FG
                      &nbsp;(1 {selectedProvider.limits.currency} = {formatFG(providerRate)} FG)
                    </span>
                  )}
                </p>
              </div>

              {/* Méthode de paiement */}
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 uppercase tracking-wide mb-2">
                  {t('addFunds.methodLabel')}
                </label>
                <div className="space-y-2">
                  {paymentMethods.map((method) => {
                    const Icon = method.icon;
                    const isSelected = selectedMethod === method.id;
                    const isGsmPayme = method.slug === 'gsmpayme';
                    return (
                      <label
                        key={method.id}
                        className={`flex items-center gap-3 p-3 border-2 rounded-xl cursor-pointer transition-all ${
                          isSelected
                            ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20'
                            : 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/30'
                        }`}
                      >
                        <input type="radio" name="method" value={method.id} checked={isSelected}
                          onChange={(e) => setSelectedMethod(e.target.value)} className="w-4 h-4 flex-shrink-0" />
                        {isGsmPayme ? (
                          <div className="flex items-center gap-1 flex-shrink-0">
                            <svg width="22" height="22" viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">
                              <path d="M16 4l3.4 3.4-6.4 6.4-3.4-3.4L16 4zm5.7 5.7l3.4 3.4-12.8 12.8-3.4-3.4 12.8-12.8zm-14.3 4l3.4 3.4-3.4 3.4-3.4-3.4 3.4-3.4zm17.1 0l3.4 3.4-3.4 3.4-3.4-3.4 3.4-3.4zm-8.5 8.6l3.4 3.4-3.4 3.4-3.4-3.4 3.4-3.4z" fill="#F3BA2F"/>
                            </svg>
                            <svg width="22" height="22" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                              <circle cx="12" cy="12" r="12" fill="#26A17B"/>
                              <path d="M13.4 10.6V9H16.8V7H7.2V9H10.6V10.6C8 10.7 6 11.2 6 11.8s2 1.1 4.6 1.2V18h2.8v-5C16 12.9 18 12.4 18 11.8s-2-1.1-4.6-1.2zM12 12.4c-2.8 0-5-.5-5-1.1s2.2-1.1 5-1.1 5 .5 5 1.1-2.2 1.1-5 1.1z" fill="white"/>
                            </svg>
                          </div>
                        ) : (
                          <Icon className={`w-5 h-5 flex-shrink-0 ${isSelected ? 'text-blue-500' : 'text-gray-400'}`} />
                        )}
                        <div className="min-w-0">
                          <p className="font-medium text-gray-900 dark:text-white text-sm break-words">
                            {isGsmPayme ? 'Binance Pay / USDT' : method.name}
                          </p>
                          <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-2 break-words">{method.description}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Résumé */}
              {feePreview ? (
                <div className="bg-blue-50 dark:bg-blue-900/20 rounded-xl p-3 space-y-1 shadow-sm text-sm">
                  <div className="flex justify-between text-gray-600 dark:text-gray-300">
                    <span>{t('addFunds.desiredAmount')}</span><span className="font-medium">{amountCurrency === 'FG' ? formatFG(amount) : amount} {amountCurrency}</span>
                  </div>
                  <div className="flex justify-between text-gray-600 dark:text-gray-300">
                    <span>{t('addFunds.fees')}</span><span className="font-medium">{amountCurrency === 'FG' ? formatFG(feePreview.fees) : feePreview.fees} {amountCurrency}</span>
                  </div>
                  <div className="flex justify-between text-blue-700 dark:text-blue-300 font-bold pt-1 border-t border-blue-200 dark:border-blue-800">
                    <span>{t('addFunds.total')}</span><span>{amountCurrency === 'FG' ? formatFG(feePreview.total) : feePreview.total} {amountCurrency}</span>
                  </div>
                </div>
              ) : (
                <div className="bg-blue-50 dark:bg-blue-900/20 rounded-xl p-3 flex items-baseline justify-between min-w-0 shadow-sm">
                  <span className="text-sm text-gray-600 dark:text-gray-300 font-medium">{t('addFunds.amountLabel')}</span>
                  <span className="flex items-baseline gap-1 text-lg font-black text-blue-600 dark:text-blue-400 min-w-0 break-words">
                    {amountCurrency === 'FG' ? formatFG(amount) : amount}
                    <span className="text-sm font-semibold">{amountCurrency}</span>
                  </span>
                </div>
              )}

              {/* Succès */}
              {submitted && (
                <div className="p-3 bg-green-50 dark:bg-green-900/20 border border-green-200 rounded-xl flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 text-green-500 flex-shrink-0" />
                  <p className="text-sm text-green-700 dark:text-green-400">{t('addFunds.success')} {t('addFunds.adminWillContact')}</p>
                </div>
              )}

              {/* Erreur paiement */}
              {payError && (
                <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 rounded-xl">
                  <p className="text-sm text-red-700 dark:text-red-400">{payError}</p>
                </div>
              )}

              {/* Bouton */}
              <button
                type="submit"
                disabled={paying || !providerReady}
                className="w-full py-3 px-6 bg-gradient-to-r from-blue-500 to-purple-600 text-white rounded-xl hover:shadow-lg font-bold transition-all flex items-center justify-center gap-2 text-sm disabled:opacity-60"
              >
                {paying ? <Loader2 className="w-5 h-5 animate-spin" /> : <Banknote className="w-5 h-5" />}
                {paying ? t('addFunds.redirecting') : `${t('addFunds.recharge')} ${amountCurrency === 'FG' ? formatFG(amount) : amount} ${amountCurrency}`}
              </button>
            </form>

            <p className="mt-4 text-xs text-gray-400 dark:text-gray-500 text-center">
              {t('addFunds.termsNotice')}
            </p>
          </div>
        </div>
      </main>
    </div>
  );
};

export default AddFundsPage;
