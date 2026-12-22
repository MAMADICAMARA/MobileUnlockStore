// src/pages/admin/ProviderCatalogPage.jsx
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft, RefreshCw, Search, Eye, EyeOff, Package, AlertTriangle,
  CheckCircle2, XCircle, Loader2, Save, X, Info, Tag, Clock, Hash,
  BookOpen, Plus, Trash2, Layers, Key, Upload,
} from 'lucide-react';
import adminService from '../../services/adminService';
import PricingPanel from '../../components/admin/PricingPanel';
import { initialBenefit, BLOCK_LABELS, formatMinutes } from '../../utils/pricing';
import useFinanceStatus from '../../hooks/useFinanceStatus';

// ─── Helpers ─────────────────────────────────────────────────────────────────
const PUBLISHED_CATEGORIES = ['IMEI', 'Server', 'Rental', 'Credit'];

function deriveCategory(serviceType) {
  const t = String(serviceType || '').toLowerCase();
  if (t === 'ime' || t === 'imei') return 'IMEI';
  if (t === 'server') return 'Server';
  if (t === 'remote' || t === 'rental') return 'Rental';
  return '';
}

// ─── Modal détail produit ────────────────────────────────────────────────────
const ProductModal = ({ item, providerId, providerCurrency, groups, onSaved, onClose }) => {
  const savedBenefit = initialBenefit(item.pricing);
  const [benefitMode, setBenefitMode]             = useState(savedBenefit.mode);
  const [benefitValue, setBenefitValue]           = useState(savedBenefit.value);
  const [pricingCheck, setPricingCheck]           = useState({ pricing: null, error: null });
  const [confirmed, setConfirmed]                 = useState(null); // tarif renvoyé par le serveur après enregistrement
  const [isPublished, setIsPublished]             = useState(item.isPublished ?? false);
  const [publishedCategory, setPublishedCategory] = useState(item.publishedCategory || deriveCategory(item.serviceType));
  const [publishedGroup, setPublishedGroup]       = useState(item.publishedGroup || '');
  const [imageUrl, setImageUrl]                   = useState(item.imageUrl || '');
  const [minQuantity, setMinQuantity]             = useState(item.minQuantity ?? '');
  const [maxQuantity, setMaxQuantity]             = useState(item.maxQuantity ?? '');
  const [guides, setGuides]                       = useState(item.guides || []);
  const initDur = item.licenseDuration || {};
  const [hasLicenseDuration, setHasLicenseDuration] = useState(
    !!(initDur.years || initDur.months || initDur.days || initDur.hours)
  );
  const [licDurYears,  setLicDurYears]  = useState(initDur.years  ?? 0);
  const [licDurMonths, setLicDurMonths] = useState(initDur.months ?? 0);
  const [licDurDays,   setLicDurDays]   = useState(initDur.days   ?? 0);
  const [licDurHours,  setLicDurHours]  = useState(initDur.hours  ?? 0);
  const [saving, setSaving]                       = useState(false);
  const [error, setError]                         = useState('');
  const [saved, setSaved]                         = useState(false);
  const [imageUploading, setImageUploading]       = useState(false);
  const [imageUploadError, setImageUploadError]   = useState('');
  const overlayRef = useRef(null);
  const cur = providerCurrency || item.currency || '';

  const addGuide    = () => setGuides(g => [...g, { title: '', content: '' }]);
  const removeGuide = (i) => setGuides(g => g.filter((_, idx) => idx !== i));
  const setGuideField = (i, field, val) => setGuides(g => g.map((x, idx) => idx === i ? { ...x, [field]: val } : x));

  const origHasDur = !!(item.licenseDuration?.years || item.licenseDuration?.months || item.licenseDuration?.days || item.licenseDuration?.hours);
  const benefitChanged = benefitMode !== savedBenefit.mode || String(benefitValue) !== savedBenefit.value;
  const hasBenefit = benefitValue !== '' || Boolean(item.pricing?.benefitMode);
  // Enregistrer reste désactivé tant que le calcul serveur n'a pas validé le bénéfice saisi.
  // Comme le serveur : le bénéfice est exigé pour PUBLIER ; un ancien produit déjà publié reste modifiable.
  const publishing = isPublished && !item.isPublished;
  const pricingInvalid = (benefitChanged && benefitValue !== '' && !pricingCheck.pricing) || (publishing && !hasBenefit);
  const isDirty =
    benefitChanged ||
    isPublished !== (item.isPublished ?? false) ||
    publishedCategory !== (item.publishedCategory || deriveCategory(item.serviceType)) ||
    publishedGroup !== (item.publishedGroup || '') ||
    imageUrl !== (item.imageUrl || '') ||
    String(minQuantity) !== String(item.minQuantity ?? '') ||
    String(maxQuantity) !== String(item.maxQuantity ?? '') ||
    JSON.stringify(guides) !== JSON.stringify(item.guides || []) ||
    hasLicenseDuration !== origHasDur ||
    (hasLicenseDuration && (
      Number(licDurYears)  !== (item.licenseDuration?.years  ?? 0) ||
      Number(licDurMonths) !== (item.licenseDuration?.months ?? 0) ||
      Number(licDurDays)   !== (item.licenseDuration?.days   ?? 0) ||
      Number(licDurHours)  !== (item.licenseDuration?.hours  ?? 0)
    ));

  const handleSave = async () => {
    setError('');
    if (publishing && !hasBenefit) { setError('Définissez un bénéfice avant de publier'); return; }
    if (pricingInvalid) { setError(pricingCheck.error || 'Calcul du prix en attente.'); return; }
    if (isPublished && !publishedCategory) { setError('Sélectionnez une catégorie avant de publier'); return; }
    setSaving(true);
    try {
      const payload = {
        isPublished,
        publishedCategory: publishedCategory || null,
        publishedGroup:    publishedGroup.trim() || null,
        imageUrl:          imageUrl.trim() || null,
        guides,
        licenseDuration: hasLicenseDuration
          ? { years: Number(licDurYears) || 0, months: Number(licDurMonths) || 0, days: Number(licDurDays) || 0, hours: Number(licDurHours) || 0 }
          : { years: 0, months: 0, days: 0, hours: 0 },
      };
      if (benefitChanged && benefitValue !== '') Object.assign(payload, { benefitMode, benefitValue });
      if (minQuantity !== '') payload.minQuantity = Number(minQuantity);
      if (maxQuantity !== '') payload.maxQuantity = Number(maxQuantity);
      if (minQuantity === '' && item.minQuantity != null) payload.minQuantity = null;
      if (maxQuantity === '' && item.maxQuantity != null) payload.maxQuantity = null;
      const { data } = await adminService.updateCatalogItem(providerId, item._id, payload);
      if (data.data?.pricing?.benefitMode) setConfirmed(data.data.pricing);
      setSaved(true);
      setTimeout(() => { setSaved(false); onSaved(); }, 1500);
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Erreur de sauvegarde');
    } finally {
      setSaving(false);
    }
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { setImageUploadError('Veuillez sélectionner une image valide.'); return; }
    if (file.size > 5 * 1024 * 1024) { setImageUploadError('Image trop grande (max 5 Mo).'); return; }
    setImageUploadError('');
    setImageUploading(true);
    const localUrl = URL.createObjectURL(file);
    setImageUrl(localUrl);
    setSaved(false);
    try {
      const { data } = await adminService.uploadServiceImage(file);
      URL.revokeObjectURL(localUrl);
      setImageUrl(data.url);
    } catch (err) {
      URL.revokeObjectURL(localUrl);
      setImageUrl(item.imageUrl || '');
      setImageUploadError(err?.response?.data?.message || err?.message || 'Erreur lors du téléchargement.');
      const fileInput = document.getElementById('catalogImageUploadInput');
      if (fileInput) fileInput.value = '';
    } finally {
      setImageUploading(false);
    }
  };

  const handleOverlayClick = (e) => { if (e.target === overlayRef.current) onClose(); };

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);


  return createPortal(
    <div
      ref={overlayRef}
      onClick={handleOverlayClick}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
    >
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between p-5 border-b border-gray-100 dark:border-white/10">
          <div className="flex-1 min-w-0 pr-3">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              {item.removedAt
                ? <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 dark:bg-white/10 text-gray-500">Retiré</span>
                : item.available
                  ? <span className="text-xs px-2 py-0.5 rounded-full bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-400">Disponible</span>
                  : <span className="text-xs px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-400">Indisponible</span>}
              {item.isPublished && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-400">Publié</span>
              )}
            </div>
            <h2 className="text-base font-bold text-gray-900 dark:text-white leading-snug">{item.name}</h2>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-white p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-white/10 transition shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Corps scrollable */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Infos fournisseur */}
          <div className="grid grid-cols-2 gap-3">
            {[
              { icon: Hash,    label: 'ID produit',  value: item.externalId },
              { icon: Tag,     label: 'Catégorie',   value: item.category || '—' },
              { icon: Info,    label: 'Groupe fournisseur', value: item.groupName || '—' },
              { icon: Info,    label: 'Type',        value: item.serviceType || '—' },
              { icon: Tag,     label: 'Prix coût',   value: item.price != null ? `${item.price} ${cur}` : '—' },
              { icon: Clock,   label: 'Délai',       value: item.deliveryTime || '—' },
            ].map(({ icon: Icon, label, value }) => (
              <div key={label} className="bg-gray-50 dark:bg-white/5 rounded-xl p-3">
                <p className="text-xs text-gray-400 dark:text-gray-500 flex items-center gap-1 mb-0.5">
                  <Icon className="w-3 h-3" />{label}
                </p>
                <p className="text-sm font-medium text-gray-800 dark:text-white truncate">{value}</p>
              </div>
            ))}
          </div>

          {/* Info texte */}
          {item.info && (
            <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-500/20 rounded-xl p-3">
              <p className="text-xs text-blue-600 dark:text-blue-400 font-medium mb-1">Description fournisseur</p>
              <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-line">{item.info}</p>
            </div>
          )}

          {/* Champs requis */}
          {item.fields?.length > 0 && (
            <div>
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Champs requis à la commande</p>
              <div className="flex flex-wrap gap-2">
                {item.fields.map((f, i) => (
                  <span key={i} className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border ${
                    f.required
                      ? 'bg-indigo-50 dark:bg-indigo-900/30 border-indigo-200 dark:border-indigo-500/30 text-indigo-700 dark:text-indigo-300'
                      : 'bg-gray-50 dark:bg-white/5 border-gray-200 dark:border-white/10 text-gray-500 dark:text-gray-400'
                  }`}>
                    {f.name || f.label}
                    {f.required && <span className="text-red-500 font-bold ml-0.5">*</span>}
                    <span className="text-gray-400 dark:text-gray-500 ml-0.5">({f.type})</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Séparateur */}
          <div className="border-t border-gray-100 dark:border-white/10" />

          {/* ── Catégorie publiée ── */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-200 mb-1.5">
              Catégorie <span className="text-red-500">*</span>
              <span className="font-normal text-gray-400 ml-1 text-xs">— où apparaît ce service chez le client</span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              {PUBLISHED_CATEGORIES.map(cat => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => { setPublishedCategory(cat); setSaved(false); }}
                  className={`py-2 rounded-xl text-xs font-medium border transition ${
                    publishedCategory === cat
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-slate-700 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-white/15 hover:border-indigo-400'
                  }`}
                >
                  {cat === 'IMEI' ? '📱 IMEI' : cat === 'Server' ? '🖥️ Server' : cat === 'Rental' ? '📡 Remote' : '🔑 Credit'}
                </button>
              ))}
            </div>
          </div>

          {/* ── Groupe (optionnel) ── */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-200 mb-1.5">
              <Layers className="inline w-3.5 h-3.5 mr-1" />
              Groupe <span className="font-normal text-gray-400 text-xs">— regroupe plusieurs produits sous un même nom</span>
            </label>
            {groups.length > 0 ? (
              <>
                <select
                  value={publishedGroup}
                  onChange={e => { setPublishedGroup(e.target.value); setSaved(false); }}
                  className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-slate-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                >
                  <option value="">— Aucun groupe —</option>
                  {groups.map(g => <option key={g.name} value={g.name}>{g.name}{g.imageUrl ? ' 🖼️' : ''}</option>)}
                </select>
                {/* Aperçu image du groupe sélectionné */}
                {publishedGroup && (() => {
                  const grp = groups.find(g => g.name === publishedGroup);
                  return grp?.imageUrl ? (
                    <div className="mt-2 flex items-center gap-2 p-2 bg-indigo-50 dark:bg-indigo-900/20 border border-indigo-200 dark:border-indigo-500/30 rounded-lg">
                      <img src={grp.imageUrl} alt="" className="w-8 h-8 object-contain rounded" onError={e => { e.currentTarget.style.display = 'none'; }} />
                      <p className="text-xs text-indigo-600 dark:text-indigo-400">Image héritée du groupe <strong>{grp.name}</strong></p>
                    </div>
                  ) : null;
                })()}
              </>
            ) : (
              <p className="text-xs text-gray-400 dark:text-gray-500 italic py-1">
                Aucun groupe créé — utilisez le bouton <strong>Groupes</strong> sur la page du catalogue.
              </p>
            )}
          </div>

          {/* ── Image ── */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-200 mb-1.5">
              Image <span className="font-normal text-gray-400 text-xs">— URL affichée sur la carte service</span>
            </label>
            <div className="flex gap-2">
              <input
                type="url"
                maxLength={2000}
                value={imageUploading ? '' : imageUrl}
                onChange={e => { setImageUrl(e.target.value); setImageUploadError(''); setSaved(false); }}
                placeholder="https://example.com/image.png"
                disabled={imageUploading}
                className="flex-1 px-3 py-2.5 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-slate-700 text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm disabled:opacity-50"
              />
              <input
                id="catalogImageUploadInput"
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleImageUpload}
              />
              <button
                type="button"
                onClick={() => document.getElementById('catalogImageUploadInput').click()}
                disabled={imageUploading}
                className="shrink-0 px-3 py-2.5 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-slate-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-white/10 transition text-sm flex items-center gap-1.5 disabled:opacity-50"
              >
                {imageUploading
                  ? <Loader2 className="w-4 h-4 animate-spin" />
                  : <><Upload className="w-4 h-4" /><span>Upload</span></>}
              </button>
            </div>
            {imageUploadError && (
              <p className="text-xs text-red-500 mt-1">{imageUploadError}</p>
            )}
            {imageUploading && (
              <div className="mt-2 rounded-xl border border-gray-200 dark:border-white/15 h-24 bg-gray-50 dark:bg-white/5 flex items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
              </div>
            )}
            {imageUrl && !imageUploading && (
              <div className="mt-2 rounded-xl overflow-hidden border border-gray-200 dark:border-white/15 h-24 bg-gray-50 dark:bg-white/5 flex items-center justify-center">
                <img
                  src={imageUrl}
                  alt="aperçu"
                  className="max-h-full max-w-full object-contain"
                  onError={e => { e.currentTarget.style.display = 'none'; }}
                />
              </div>
            )}
          </div>

          {/* ── Tarification : bénéfice saisi, prix de vente calculé par le serveur ── */}
          <PricingPanel
            item={{ ...item, pricing: item.pricing && { ...item.pricing, blockedReason: item.pricing.blockedReason && (BLOCK_LABELS[item.pricing.blockedReason] || item.pricing.blockedReason) } }}
            mode={benefitMode}
            value={benefitValue}
            onChange={(mode, value) => { setBenefitMode(mode); setBenefitValue(value); setConfirmed(null); setError(''); setSaved(false); }}
            onPreview={(pricing, err) => setPricingCheck({ pricing, error: err })}
            confirmed={confirmed}
          />

          {/* ── Quantité min/max ── */}
          <div>
            <p className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-1.5">
              Quantité <span className="font-normal text-gray-400 text-xs">— laisser vide = pas de limite</span>
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-gray-500 dark:text-gray-400 mb-1 block">Minimum</label>
                <input
                  type="number" min="0" step="1"
                  value={minQuantity}
                  onChange={e => { setMinQuantity(e.target.value); setSaved(false); }}
                  placeholder="ex : 1"
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-slate-700 text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-gray-500 dark:text-gray-400 mb-1 block">Maximum</label>
                <input
                  type="number" min="0" step="1"
                  value={maxQuantity}
                  onChange={e => { setMaxQuantity(e.target.value); setSaved(false); }}
                  placeholder="ex : 100"
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-slate-700 text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                />
              </div>
            </div>
          </div>

          {/* ── Guides ── */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-sm font-semibold text-gray-700 dark:text-gray-200 flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5" /> Guides d'utilisation
              </p>
              <button
                type="button"
                onClick={addGuide}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 text-xs font-medium hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition border border-indigo-200 dark:border-indigo-500/30"
              >
                <Plus className="w-3.5 h-3.5" /> Ajouter
              </button>
            </div>
            {guides.length === 0 && (
              <p className="text-xs text-gray-400 dark:text-gray-500 text-center py-2">Aucun guide — cliquez sur Ajouter</p>
            )}
            <div className="space-y-3">
              {guides.map((g, i) => (
                <div key={i} className="bg-gray-50 dark:bg-white/5 rounded-xl p-3 border border-gray-200 dark:border-white/10 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-gray-400 dark:text-gray-500 w-5 text-center">{i + 1}</span>
                    <input
                      type="text"
                      maxLength={200}
                      value={g.title}
                      onChange={e => { setGuideField(i, 'title', e.target.value); setSaved(false); }}
                      placeholder="Titre du guide…"
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-white/15 bg-white dark:bg-slate-700 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                    <button type="button" onClick={() => { removeGuide(i); setSaved(false); }}
                      className="p-1 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    maxLength={5000}
                    value={g.content}
                    onChange={e => { setGuideField(i, 'content', e.target.value); setSaved(false); }}
                    placeholder="Contenu du guide…"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-white/15 bg-white dark:bg-slate-700 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-none"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* ── Durée de la licence ── */}
          <div>
            <label className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer border transition ${
              hasLicenseDuration
                ? 'bg-violet-50 dark:bg-violet-900/20 border-violet-200 dark:border-violet-500/40'
                : 'bg-gray-50 dark:bg-white/5 border-gray-200 dark:border-white/10'
            }`}>
              <div className="relative shrink-0">
                <input
                  type="checkbox"
                  checked={hasLicenseDuration}
                  onChange={e => { setHasLicenseDuration(e.target.checked); setSaved(false); }}
                  className="sr-only"
                />
                <div className={`w-10 h-5 rounded-full transition ${hasLicenseDuration ? 'bg-violet-600' : 'bg-gray-300 dark:bg-gray-600'}`}>
                  <div className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${hasLicenseDuration ? 'translate-x-5' : 'translate-x-0'}`} />
                </div>
              </div>
              <div className="flex-1">
                <p className={`text-sm font-medium ${hasLicenseDuration ? 'text-violet-700 dark:text-violet-300' : 'text-gray-600 dark:text-gray-400'}`}>
                  Durée de la licence <span className="font-normal text-xs text-gray-400">— crée une licence à la livraison</span>
                </p>
              </div>
              <Key className={`w-4 h-4 shrink-0 ${hasLicenseDuration ? 'text-violet-500' : 'text-gray-400'}`} />
            </label>

            {hasLicenseDuration && (
              <div className="mt-2 grid grid-cols-4 gap-2">
                {[
                  { label: 'Années', value: licDurYears,  set: setLicDurYears },
                  { label: 'Mois',   value: licDurMonths, set: setLicDurMonths },
                  { label: 'Jours',  value: licDurDays,   set: setLicDurDays },
                  { label: 'Heures', value: licDurHours,  set: setLicDurHours },
                ].map(({ label, value, set }) => (
                  <div key={label}>
                    <label className="text-xs text-gray-500 dark:text-gray-400 mb-1 block">{label}</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={value}
                      onChange={e => { set(e.target.value); setSaved(false); }}
                      className="w-full px-2.5 py-2 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-slate-700 text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-violet-500 text-sm text-center"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ── Publication ── */}
          <label className={`flex items-center gap-3 p-3 rounded-xl cursor-pointer border transition ${
            isPublished
              ? 'bg-indigo-50 dark:bg-indigo-900/20 border-indigo-200 dark:border-indigo-500/40'
              : 'bg-gray-50 dark:bg-white/5 border-gray-200 dark:border-white/10'
          } ${item.removedAt ? 'opacity-50 cursor-not-allowed' : ''}`}>
            <div className="relative shrink-0">
              <input
                type="checkbox"
                checked={isPublished}
                disabled={!!item.removedAt}
                onChange={e => { setIsPublished(e.target.checked); setSaved(false); }}
                className="sr-only"
              />
              <div className={`w-10 h-5 rounded-full transition ${isPublished ? 'bg-indigo-600' : 'bg-gray-300 dark:bg-gray-600'}`}>
                <div className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${isPublished ? 'translate-x-5' : 'translate-x-0'}`} />
              </div>
            </div>
            <div className="flex-1">
              <p className={`text-sm font-medium ${isPublished ? 'text-indigo-700 dark:text-indigo-300' : 'text-gray-600 dark:text-gray-400'}`}>
                {isPublished ? 'Publié — visible par les clients' : 'Non publié — invisible côté client'}
              </p>
            </div>
            {isPublished ? <Eye className="w-4 h-4 text-indigo-500 shrink-0" /> : <EyeOff className="w-4 h-4 text-gray-400 shrink-0" />}
          </label>

          {error && (
            <p className="flex items-center gap-1.5 text-sm text-red-600 dark:text-red-400">
              <AlertTriangle className="w-4 h-4 shrink-0" />{error}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="p-5 border-t border-gray-100 dark:border-white/10 flex gap-3">
          <button
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-gray-200 dark:border-white/15 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-white/10 text-sm font-medium transition"
          >
            Fermer
          </button>
          <button
            onClick={handleSave}
            disabled={saving || (!isDirty && !saved) || pricingInvalid}
            className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition flex items-center justify-center gap-2 ${
              saved        ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-500/30' :
              isDirty && !pricingInvalid ? 'bg-indigo-600 hover:bg-indigo-700 text-white' :
                             'bg-gray-100 dark:bg-white/5 text-gray-400 cursor-not-allowed'
            } disabled:opacity-60`}
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> :
             saved   ? <><CheckCircle2 className="w-4 h-4" /> Enregistré</> :
                       <><Save className="w-4 h-4" /> Enregistrer</>}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

// ─── Modal gestion des groupes ───────────────────────────────────────────────
const GroupModal = ({ providerId, existingGroups, items, onSaved, onClose }) => {
  const [tab, setTab]               = useState('create'); // 'create' | 'manage'
  const [groupName, setGroupName]   = useState('');
  const [groupImageUrl, setGroupImageUrl] = useState('');
  const [imageUploading, setImageUploading] = useState(false);
  const [imageUploadError, setImageUploadError] = useState('');
  const [search, setSearch]         = useState('');
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [saving, setSaving]         = useState(false);
  const [error, setError]           = useState('');
  // Edition d'un groupe existant
  const [editingGroup, setEditingGroup] = useState(null); // { name, imageUrl }
  const [editImageUrl, setEditImageUrl] = useState('');
  const [editUploading, setEditUploading] = useState(false);
  const [editUploadError, setEditUploadError] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const overlayRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const filtered = useMemo(() => {
    if (!search.trim()) return items;
    const q = search.toLowerCase();
    return items.filter(i => i.name?.toLowerCase().includes(q) || i.externalId?.toString().includes(q));
  }, [items, search]);

  const toggle = (id) => setSelectedIds(prev => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });
  const toggleAll = () => {
    setSelectedIds(filtered.length > 0 && selectedIds.size === filtered.length
      ? new Set()
      : new Set(filtered.map(i => i._id)));
  };

  const handleImageUpload = async (e, setter, setUploading, setError) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Sélectionnez une image valide.'); return; }
    if (file.size > 5 * 1024 * 1024) { setError('Image trop grande (max 5 Mo).'); return; }
    setError('');
    setUploading(true);
    const localUrl = URL.createObjectURL(file);
    setter(localUrl);
    try {
      const { data } = await adminService.uploadServiceImage(file);
      URL.revokeObjectURL(localUrl);
      setter(data.url);
    } catch (err) {
      URL.revokeObjectURL(localUrl);
      setter('');
      setError(err?.response?.data?.message || err?.message || 'Erreur upload.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleConfirm = async () => {
    if (!groupName.trim()) { setError('Saisissez un nom de groupe'); return; }
    setSaving(true);
    setError('');
    try {
      await adminService.createCatalogGroup(providerId, { name: groupName.trim(), imageUrl: groupImageUrl.trim() || null });
      if (selectedIds.size > 0) {
        await adminService.bulkAssignGroup(providerId, { itemIds: [...selectedIds], publishedGroup: groupName.trim() });
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Erreur');
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (grp) => { setEditingGroup(grp); setEditImageUrl(grp.imageUrl || ''); setEditUploadError(''); };
  const handleEditSave = async () => {
    if (!editingGroup) return;
    setEditSaving(true);
    setEditUploadError('');
    try {
      await adminService.updateCatalogGroup(providerId, editingGroup.name, { imageUrl: editImageUrl.trim() || null });
      onSaved();
      setEditingGroup(null);
    } catch (err) {
      setEditUploadError(err?.response?.data?.message || err?.message || 'Erreur');
    } finally {
      setEditSaving(false);
    }
  };

  const allSelected = filtered.length > 0 && selectedIds.size === filtered.length;

  return createPortal(
    <div
      ref={overlayRef}
      onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
    >
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-lg flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-white/10">
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-indigo-500" />
            <h2 className="text-base font-bold text-gray-900 dark:text-white">Groupes de produits</h2>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-white p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-white/10 transition">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Onglets */}
        <div className="flex border-b border-gray-100 dark:border-white/10">
          {[{ key: 'create', label: 'Nouveau groupe' }, { key: 'manage', label: `Gérer (${existingGroups.length})` }].map(t => (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={`flex-1 py-2.5 text-sm font-medium transition ${tab === t.key ? 'text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-600' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'}`}>
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 min-h-0">

          {/* ── Onglet : Nouveau groupe ── */}
          {tab === 'create' && (
            <>
              <div>
                <label className="block text-sm font-semibold text-gray-700 dark:text-gray-200 mb-1.5">
                  Nom du groupe <span className="text-red-500">*</span>
                </label>
                <input
                  type="text" maxLength={100} value={groupName}
                  onChange={e => { setGroupName(e.target.value); setError(''); }}
                  placeholder="ex : UNLOCKTOOL, CHIMERATOOL…"
                  autoFocus
                  className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-slate-700 text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                />
              </div>

              {/* Image du groupe */}
              <div>
                <label className="block text-sm font-semibold text-gray-700 dark:text-gray-200 mb-1.5">
                  <Upload className="inline w-3.5 h-3.5 mr-1" />
                  Image du groupe <span className="font-normal text-gray-400 text-xs">— s'applique à tous les services du groupe</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="url" maxLength={2000}
                    value={imageUploading ? '' : groupImageUrl}
                    onChange={e => { setGroupImageUrl(e.target.value); setImageUploadError(''); }}
                    placeholder="https://example.com/image.png"
                    disabled={imageUploading}
                    className="flex-1 px-3 py-2.5 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-slate-700 text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm disabled:opacity-50"
                  />
                  <input id="grpImgInput" type="file" accept="image/*" className="hidden"
                    onChange={e => handleImageUpload(e, setGroupImageUrl, setImageUploading, setImageUploadError)} />
                  <button type="button" disabled={imageUploading}
                    onClick={() => document.getElementById('grpImgInput').click()}
                    className="shrink-0 px-3 py-2.5 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-slate-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-white/10 transition text-sm flex items-center gap-1.5 disabled:opacity-50">
                    {imageUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Upload className="w-4 h-4" /><span>Upload</span></>}
                  </button>
                </div>
                {imageUploadError && <p className="text-xs text-red-500 mt-1">{imageUploadError}</p>}
                {groupImageUrl && !imageUploading && (
                  <div className="mt-2 rounded-xl overflow-hidden border border-gray-200 dark:border-white/15 h-20 bg-gray-50 dark:bg-white/5 flex items-center justify-center">
                    <img src={groupImageUrl} alt="aperçu" className="max-h-full max-w-full object-contain"
                      onError={e => { e.currentTarget.style.display = 'none'; }} />
                  </div>
                )}
              </div>

              <div className="border-t border-gray-100 dark:border-white/10" />

              {/* Produits à assigner */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">
                    Ajouter des produits <span className="font-normal text-gray-400 text-xs">(optionnel)</span>
                  </p>
                  {selectedIds.size > 0 && (
                    <span className="text-xs text-indigo-600 dark:text-indigo-400 font-medium">{selectedIds.size} sélectionné(s)</span>
                  )}
                </div>
                <div className="relative mb-3">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input type="text" value={search} onChange={e => setSearch(e.target.value)}
                    placeholder="Rechercher par nom ou ID…"
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-slate-700 text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                  />
                </div>
                {filtered.length > 0 && (
                  <button type="button" onClick={toggleAll}
                    className="w-full text-xs text-indigo-600 dark:text-indigo-400 hover:underline text-left mb-2 font-medium">
                    {allSelected ? 'Tout désélectionner' : `Tout sélectionner (${filtered.length})`}
                  </button>
                )}
                <div className="max-h-48 overflow-y-auto rounded-xl border border-gray-200 dark:border-white/10 divide-y divide-gray-100 dark:divide-white/5">
                  {filtered.length === 0 && <p className="text-sm text-gray-400 text-center py-6">Aucun produit trouvé</p>}
                  {filtered.map(item => (
                    <label key={item._id} className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-gray-50 dark:hover:bg-white/5 transition ${selectedIds.has(item._id) ? 'bg-indigo-50 dark:bg-indigo-900/20' : ''}`}>
                      <input type="checkbox" checked={selectedIds.has(item._id)} onChange={() => toggle(item._id)}
                        className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 w-4 h-4 shrink-0" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm text-gray-900 dark:text-white truncate">{item.name}</span>
                        <span className="text-xs text-gray-400">{item.externalId} · {item.serviceType || '—'}</span>
                      </span>
                      {item.isPublished && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 shrink-0">Publié</span>}
                    </label>
                  ))}
                </div>
              </div>
              {error && <p className="flex items-center gap-1.5 text-sm text-red-600 dark:text-red-400"><AlertTriangle className="w-4 h-4 shrink-0" />{error}</p>}
            </>
          )}

          {/* ── Onglet : Gérer groupes existants ── */}
          {tab === 'manage' && (
            <>
              {existingGroups.length === 0 && (
                <p className="text-sm text-gray-400 text-center py-8">Aucun groupe — créez-en un dans l'onglet "Nouveau groupe".</p>
              )}
              <div className="space-y-3">
                {existingGroups.map(grp => (
                  <div key={grp.name} className="border border-gray-200 dark:border-white/15 rounded-xl overflow-hidden">
                    <div className="flex items-center gap-3 px-3 py-2.5 bg-gray-50 dark:bg-white/5">
                      {grp.imageUrl
                        ? <img src={grp.imageUrl} alt="" className="w-8 h-8 object-contain rounded shrink-0" onError={e => { e.currentTarget.style.display = 'none'; }} />
                        : <div className="w-8 h-8 rounded bg-gray-200 dark:bg-white/10 flex items-center justify-center shrink-0"><Layers className="w-4 h-4 text-gray-400" /></div>
                      }
                      <span className="flex-1 text-sm font-medium text-gray-900 dark:text-white truncate">{grp.name}</span>
                      <button type="button" onClick={() => editingGroup?.name === grp.name ? setEditingGroup(null) : openEdit(grp)}
                        className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline font-medium shrink-0">
                        {editingGroup?.name === grp.name ? 'Fermer' : 'Modifier image'}
                      </button>
                    </div>
                    {editingGroup?.name === grp.name && (
                      <div className="p-3 space-y-2 border-t border-gray-100 dark:border-white/10">
                        <div className="flex gap-2">
                          <input type="url" maxLength={2000} value={editUploading ? '' : editImageUrl}
                            onChange={e => { setEditImageUrl(e.target.value); setEditUploadError(''); }}
                            placeholder="https://example.com/image.png"
                            disabled={editUploading}
                            className="flex-1 px-3 py-2 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-slate-700 text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm disabled:opacity-50"
                          />
                          <input id="grpEditImgInput" type="file" accept="image/*" className="hidden"
                            onChange={e => handleImageUpload(e, setEditImageUrl, setEditUploading, setEditUploadError)} />
                          <button type="button" disabled={editUploading}
                            onClick={() => document.getElementById('grpEditImgInput').click()}
                            className="shrink-0 px-2.5 py-2 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-slate-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-white/10 transition text-sm flex items-center gap-1 disabled:opacity-50">
                            {editUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                          </button>
                        </div>
                        {editUploadError && <p className="text-xs text-red-500">{editUploadError}</p>}
                        {editImageUrl && !editUploading && (
                          <div className="rounded-lg overflow-hidden border border-gray-200 dark:border-white/15 h-16 bg-gray-50 dark:bg-white/5 flex items-center justify-center">
                            <img src={editImageUrl} alt="aperçu" className="max-h-full max-w-full object-contain"
                              onError={e => { e.currentTarget.style.display = 'none'; }} />
                          </div>
                        )}
                        <div className="flex gap-2">
                          <button type="button" onClick={() => { setEditImageUrl(''); setEditUploadError(''); }}
                            className="flex-1 py-1.5 rounded-lg border border-gray-200 dark:border-white/15 text-gray-500 dark:text-gray-400 text-xs font-medium hover:bg-gray-50 dark:hover:bg-white/5 transition">
                            Supprimer image
                          </button>
                          <button type="button" onClick={handleEditSave} disabled={editSaving}
                            className="flex-1 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold transition flex items-center justify-center gap-1">
                            {editSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                            {editSaving ? 'Sauvegarde…' : 'Enregistrer'}
                          </button>
                        </div>
                        <p className="text-xs text-gray-400 dark:text-gray-500">L'image sera appliquée aux services du groupe sans image propre.</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Footer — uniquement sur l'onglet création */}
        {tab === 'create' && (
          <div className="p-5 border-t border-gray-100 dark:border-white/10 flex gap-3">
            <button onClick={onClose}
              className="flex-1 py-2.5 rounded-xl border border-gray-200 dark:border-white/15 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-white/10 text-sm font-medium transition">
              Annuler
            </button>
            <button onClick={handleConfirm} disabled={saving || !groupName.trim()}
              className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold transition flex items-center justify-center gap-2">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              {saving ? 'Création…' : selectedIds.size > 0 ? `Créer et assigner (${selectedIds.size})` : 'Créer le groupe'}
            </button>
          </div>
        )}
        {tab === 'manage' && (
          <div className="p-5 border-t border-gray-100 dark:border-white/10">
            <button onClick={onClose}
              className="w-full py-2.5 rounded-xl border border-gray-200 dark:border-white/15 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-white/10 text-sm font-medium transition">
              Fermer
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

// ─── Page principale ─────────────────────────────────────────────────────────
const ProviderCatalogPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { status: financeStatus, settings: finance } = useFinanceStatus();

  const [provider, setProvider]       = useState(null);
  const [items, setItems]             = useState([]);
  const [sync, setSync]               = useState(null);
  const [loading, setLoading]         = useState(true);
  const [syncing, setSyncing]         = useState(false);
  const [syncResult, setSyncResult]   = useState(null);
  const [search, setSearch]           = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [showFilter, setShowFilter]   = useState('all');
  const [typeFilter, setTypeFilter]     = useState('');
  const [selected, setSelected]         = useState(null);
  const [catalogGroups, setCatalogGroups] = useState([]); // objets complets { name, imageUrl }
  const [showGroupModal, setShowGroupModal] = useState(false);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const params = { limit: 2000 };
      if (categoryFilter) params.category = categoryFilter;
      if (showFilter === 'published')   params.isPublished = true;
      if (showFilter === 'removed')     params.includeRemoved = true;
      if (typeFilter)                   params.serviceType = typeFilter;
      if (showFilter === 'unavailable') params.available = false;

      const [catRes, provRes, grpRes] = await Promise.all([
        adminService.getProviderCatalog(id, params),
        adminService.getProviderById(id),
        adminService.getCatalogGroups(id),
      ]);
      setItems(catRes.data?.data || []);
      setSync(catRes.data?.sync || null);
      setProvider(provRes.data?.data || null);
      setCatalogGroups(grpRes.data?.data || []);
    } catch (err) {
      console.error('Erreur chargement catalogue:', err);
    } finally {
      setLoading(false);
    }
  }, [id, categoryFilter, showFilter, typeFilter]);

  useEffect(() => { loadCatalog(); }, [loadCatalog]);

  const reloadProvider = useCallback(async () => {
    try { setProvider((await adminService.getProviderById(id)).data?.data || null); } catch { /* bandeau seulement */ }
  }, [id]);

  const handleSync = async (confirmMassChange = false) => {
    if (confirmMassChange && !window.confirm('Appliquer les nouveaux prix du fournisseur à tous les produits concernés ? Les prix de vente seront recalculés et les ventes reprendront.')) return;
    setSyncing(true);
    setSyncResult(null);
    try {
      const res = await adminService.syncProviderCatalog(id, { confirmMassChange });
      setSyncResult({ success: true, message: res.data?.message || 'Synchronisation terminée' });
      await loadCatalog();
    } catch (err) {
      setSyncResult({
        success: false,
        massChange: err.code === 'MASS_PRICE_CHANGE' || err.response?.data?.code === 'MASS_PRICE_CHANGE',
        message: err.response?.data?.message || err.message || 'Erreur de synchronisation',
      });
    } finally {
      setSyncing(false);
      reloadProvider();
    }
  };

  const hold = provider?.catalogSync?.pricingHold;
  const lastSync = provider?.catalogSync?.lastSuccessAt || provider?.catalogSync?.lastSyncAt;
  // Péremption lue dans les paramètres financiers (même règle que le contrôle à l'achat côté serveur).
  const stale = Boolean(finance) && (!lastSync || Date.now() - new Date(lastSync).getTime() > finance.staleAfterMinutes * 60_000);

  const categories = useMemo(() => {
    const cats = [...new Set(items.map(i => i.category).filter(Boolean))].sort();
    return cats;
  }, [items]);

  const types = useMemo(() => {
    const ts = [...new Set(items.map(i => i.serviceType).filter(Boolean))].sort();
    return ts;
  }, [items]);

  const typeCounts = useMemo(() => {
    const counts = {};
    for (const i of items) {
      if (i.serviceType) counts[i.serviceType] = (counts[i.serviceType] || 0) + 1;
    }
    return counts;
  }, [items]);

  const providerCurrency = provider?.apiConfig?.currency || '';

  const filtered = useMemo(() => {
    let list = items;
    if (showFilter === 'published')   list = list.filter(i => i.isPublished);
    if (showFilter === 'draft')       list = list.filter(i => !i.isPublished && !i.removedAt);
    if (showFilter === 'unavailable') list = list.filter(i => !i.available && !i.removedAt);
    if (showFilter === 'removed')     list = list.filter(i => i.removedAt);
    if (typeFilter === '__none__')     list = list.filter(i => !i.serviceType);
    else if (typeFilter)              list = list.filter(i => i.serviceType === typeFilter);
    if (!search.trim()) return list;
    const q = search.toLowerCase();
    return list.filter(i =>
      i.name?.toLowerCase().includes(q) ||
      i.category?.toLowerCase().includes(q) ||
      i.externalId?.toString().includes(q)
    );
  }, [items, search, showFilter, typeFilter]);

  const stats = useMemo(() => ({
    total:     items.length,
    published: items.filter(i => i.isPublished).length,
    available: items.filter(i => i.available && !i.removedAt).length,
    removed:   items.filter(i => i.removedAt).length,
  }), [items]);

  return (
    <div className="space-y-5">
      {/* En-tête */}
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={() => navigate('/admin/providers')}
          className="p-2 rounded-lg border border-white/10 hover:bg-white/10 transition">
          <ArrowLeft className="w-5 h-5 text-gray-300" />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-bold text-white truncate">
            Catalogue — {provider?.name || '…'}
          </h1>
          {sync?.lastSyncAt && (
            <p className="text-xs text-gray-400 mt-0.5">
              Dernière synchro : {new Date(sync.lastSyncAt).toLocaleString('fr-FR')}
              {sync.totalItems != null && ` · ${sync.totalItems} produits`}
            </p>
          )}
        </div>
        <button onClick={() => setShowGroupModal(true)}
          className="inline-flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-800 text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-white/15 rounded-lg hover:bg-gray-50 dark:hover:bg-white/10 transition text-sm font-medium">
          <Layers className="w-4 h-4" />
          Groupes
          {catalogGroups.length > 0 && (
            <span className="text-[10px] bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 px-1.5 py-0.5 rounded-full font-semibold leading-none">
              {catalogGroups.length}
            </span>
          )}
        </button>
        <button onClick={() => handleSync(false)} disabled={syncing}
          className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition text-sm font-medium disabled:opacity-60">
          {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          Synchroniser
        </button>
      </div>

      {/* Paramètres financiers absents : aucune vente, aucune synchronisation, aucun prix calculable */}
      {financeStatus && !financeStatus.salesOpen && (
        <div role="alert" className="flex flex-wrap items-center gap-2 p-3 rounded-lg text-sm bg-red-50 dark:bg-red-900/20 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-500/30">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="flex-1 min-w-0">Paramètres financiers non configurés : ventes, synchronisation et tarification sont suspendues.</span>
          <Link to="/admin/parametres-financiers" className="shrink-0 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold">Configurer</Link>
        </div>
      )}

      {/* Ventes suspendues : changement massif à vérifier, ou prix trop anciens */}
      {(hold?.active || stale) && (
        <div role="alert" className="flex flex-wrap items-center gap-2 p-3 rounded-lg text-sm bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="flex-1 min-w-0">
            {hold?.active
              ? <>Ventes suspendues depuis le {new Date(hold.since).toLocaleString('fr-FR')} : {hold.reason}</>
              : lastSync
                ? <>Ventes suspendues : aucune synchronisation réussie depuis le {new Date(lastSync).toLocaleString('fr-FR')} (plus de {formatMinutes(finance.staleAfterMinutes)}).</>
                : <>Ventes suspendues : ce catalogue n'a jamais été synchronisé avec succès.</>}
          </span>
          {hold?.active && (
            <button onClick={() => handleSync(true)} disabled={syncing}
              className="shrink-0 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-60">
              Vérifié : appliquer les nouveaux prix
            </button>
          )}
        </div>
      )}
      {finance && provider?.catalogSync?.nextAutoSyncAt && (
        <p className="text-xs text-gray-400">
          Synchronisation automatique toutes les {formatMinutes(finance.autoSyncIntervalMinutes)} · prochaine : {new Date(provider.catalogSync.nextAutoSyncAt).toLocaleString('fr-FR')}
        </p>
      )}

      {/* Résultat synchronisation */}
      {syncResult && (
        <div className={`flex items-center gap-2 p-3 rounded-lg text-sm ${
          syncResult.success ? 'bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-500/30'
                             : 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-500/30'
        }`}>
          {syncResult.success ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
          {syncResult.message}
          {syncResult.massChange && (
            <button onClick={() => handleSync(true)} disabled={syncing}
              className="shrink-0 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-60">
              Confirmer le changement de prix
            </button>
          )}
          <button onClick={() => setSyncResult(null)} className="ml-auto text-gray-400 hover:text-gray-600 dark:hover:text-gray-200">×</button>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Total',       value: stats.total,     color: 'text-gray-800 dark:text-white' },
          { label: 'Publiés',     value: stats.published, color: 'text-indigo-700 dark:text-indigo-400' },
          { label: 'Disponibles', value: stats.available, color: 'text-green-700 dark:text-green-400' },
          { label: 'Retirés',     value: stats.removed,   color: 'text-gray-400' },
        ].map(s => (
          <div key={s.label} className="bg-white dark:bg-slate-800 rounded-xl border border-gray-100 dark:border-white/10 px-4 py-3 shadow-sm">
            <p className={`text-2xl font-bold ${s.color}`}>{s.value}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">{s.label}</p>
          </div>
        ))}
      </div>

      {/* Filtres par type */}
      {types.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setTypeFilter('')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
              typeFilter === ''
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white dark:bg-slate-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-white/15 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400'
            }`}
          >
            Tous les types
            <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ${typeFilter === '' ? 'bg-white/25 text-white' : 'bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-gray-400'}`}>
              {items.length}
            </span>
          </button>
          {types.map(t => (
            <button
              key={t}
              onClick={() => setTypeFilter(t === typeFilter ? '' : t)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition capitalize ${
                typeFilter === t
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white dark:bg-slate-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-white/15 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400'
              }`}
            >
              {t}
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ${typeFilter === t ? 'bg-white/25 text-white' : 'bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-gray-400'}`}>
                {typeCounts[t] || 0}
              </span>
            </button>
          ))}
          {items.filter(i => !i.serviceType).length > 0 && (
            <button
              onClick={() => setTypeFilter(typeFilter === '__none__' ? '' : '__none__')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                typeFilter === '__none__'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white dark:bg-slate-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-white/15 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400'
              }`}
            >
              Sans type
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ${typeFilter === '__none__' ? 'bg-white/25 text-white' : 'bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-gray-400'}`}>
                {items.filter(i => !i.serviceType).length}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Filtres */}
      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Rechercher par nom, catégorie ou ID…"
            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 bg-white text-gray-900 dark:border-white/15 dark:bg-slate-800 dark:text-white rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
          />
        </div>
        {categories.length > 0 && (
          <select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-gray-200 bg-white text-gray-900 dark:border-white/15 dark:bg-slate-800 dark:text-white rounded-lg">
            <option value="">Toutes catégories</option>
            {categories.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
        <select value={showFilter} onChange={e => setShowFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-gray-200 bg-white text-gray-900 dark:border-white/15 dark:bg-slate-800 dark:text-white rounded-lg">
          <option value="all">Tous</option>
          <option value="published">Publiés</option>
          <option value="draft">Non publiés</option>
          <option value="unavailable">Indisponibles</option>
          <option value="removed">Retirés</option>
        </select>
      </div>

      {/* Liste */}
      {loading ? (
        <div className="py-16 flex items-center justify-center gap-2 text-gray-400">
          <Loader2 className="w-6 h-6 animate-spin" /> Chargement…
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-16 text-center space-y-3">
          <Package className="w-12 h-12 text-gray-300 dark:text-gray-600 mx-auto" />
          <p className="text-gray-500 dark:text-gray-400">
            {items.length === 0 ? 'Catalogue vide — cliquez sur « Synchroniser ».' : 'Aucun produit ne correspond.'}
          </p>
        </div>
      ) : (
        <>
          <p className="text-xs text-gray-400">{filtered.length} produit{filtered.length > 1 ? 's' : ''}</p>
          <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-100 dark:border-white/10 overflow-hidden shadow-sm">
            {filtered.map((item, idx) => (
              <button
                key={item._id}
                onClick={() => setSelected(item)}
                className={`w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-white/5 transition group ${
                  idx !== 0 ? 'border-t border-gray-100 dark:border-white/5' : ''
                }`}
              >
                {/* Indicateur publié */}
                <div className={`w-2 h-2 rounded-full shrink-0 ${
                  item.removedAt  ? 'bg-gray-300 dark:bg-gray-600' :
                  item.isPublished ? 'bg-indigo-500' :
                  item.available   ? 'bg-green-400' :
                                     'bg-red-400'
                }`} />

                {/* Nom */}
                <span className="flex-1 text-sm text-gray-800 dark:text-gray-100 truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                  {item.name}
                </span>

                {/* Badges droite */}
                <div className="flex items-center gap-2 shrink-0">
                  {item.category && (
                    <span className="hidden sm:inline text-xs text-gray-400 dark:text-gray-500 bg-gray-100 dark:bg-white/10 px-2 py-0.5 rounded-full truncate max-w-32">
                      {item.category}
                    </span>
                  )}
                  {item.isPublished && (
                    <span className="text-xs text-indigo-600 dark:text-indigo-400 font-medium">Publié</span>
                  )}
                  {item.pricing?.blockedReason && (
                    <span title={BLOCK_LABELS[item.pricing.blockedReason] || item.pricing.blockedReason}
                      className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30 px-2 py-0.5 rounded-full">
                      <AlertTriangle className="w-3 h-3" />Prix bloqué
                    </span>
                  )}
                  {item.sellingPrice > 0 && (
                    <span className="text-xs text-gray-500 dark:text-gray-400">
                      {new Intl.NumberFormat('fr-FR').format(item.sellingPrice)} FG
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      {/* Modal produit */}
      {selected && (
        <ProductModal
          item={selected}
          providerId={id}
          providerCurrency={providerCurrency}
          groups={catalogGroups}
          onSaved={() => { loadCatalog(); setSelected(prev => items.find(i => i._id === prev._id) || prev); }}
          onClose={() => setSelected(null)}
        />
      )}

      {/* Modal groupes */}
      {showGroupModal && (
        <GroupModal
          providerId={id}
          existingGroups={catalogGroups}
          items={items.filter(i => !i.removedAt)}
          onSaved={loadCatalog}
          onClose={() => setShowGroupModal(false)}
        />
      )}
    </div>
  );
};

export default ProviderCatalogPage;
