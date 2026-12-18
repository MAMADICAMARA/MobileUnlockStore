// Choix d'un service de la boutique à attacher à une publication.
import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, X } from 'lucide-react';
import serviceService from '../../services/serviceService';
import { useCurrency } from '../../hooks/useCurrency';
import { getServiceField } from '../../utils/localizeService';

const ProductPicker = ({ id, value, onChange, disabled = false }) => {
  const { i18n } = useTranslation();
  const lang = i18n.language?.slice(0, 2) || 'fr';
  const { formatPrice } = useCurrency();
  const [products, setProducts] = useState(null); // null = chargement
  const [search, setSearch]     = useState('');

  useEffect(() => {
    Promise.allSettled([serviceService.getServices(), serviceService.getPublishedCatalog({ lang })])
      .then(results => setProducts(results
        .flatMap(r => (r.status === 'fulfilled' && r.value.data?.data) || [])
        .filter(p => typeof p.price === 'number')));
  }, [lang]);

  const nameOf = (p) => getServiceField(p, 'name', lang);

  if (value) return (
    <div className="flex items-center gap-2 pl-3 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.07]">
      <span className="flex-1 min-w-0 py-2 text-sm text-gray-100 break-words">
        {nameOf(value)} · <span className="font-semibold text-emerald-400">{formatPrice(value.price)}</span>
      </span>
      <button type="button" onClick={() => onChange(null)} disabled={disabled} aria-label="Retirer le service" className="w-11 h-11 flex-shrink-0 flex items-center justify-center text-gray-400 hover:text-white">
        <X className="w-5 h-5" />
      </button>
    </div>
  );

  const query = search.trim().toLowerCase();
  const found = (products || []).filter(p => nameOf(p).toLowerCase().includes(query));

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 pointer-events-none" />
        <input
          id={id}
          type="search"
          value={search}
          onChange={e => setSearch(e.target.value)}
          // Dans le formulaire de publication, Entrée ne doit pas publier.
          onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
          placeholder="Rechercher un service…"
          aria-label="Rechercher un service"
          className="w-full min-h-[44px] pl-9 pr-3 rounded-lg text-sm bg-white/5 border border-white/10 text-gray-200 placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50"
        />
      </div>
      <ul className="max-h-56 overflow-y-auto rounded-lg border border-white/10 divide-y divide-white/5">
        {found.map(p => (
          <li key={p._id}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(p)}
              className="w-full min-h-[44px] px-3 py-2 flex items-center justify-between gap-3 text-left text-sm text-gray-200 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:bg-white/10 disabled:opacity-60"
            >
              <span className="min-w-0 break-words">{nameOf(p)}</span>
              <span className="flex-shrink-0 font-semibold text-emerald-400">{formatPrice(p.price)}</span>
            </button>
          </li>
        ))}
        {found.length === 0 && (
          <li className="px-3 py-3 text-sm text-gray-400">{products ? 'Aucun service trouvé.' : 'Chargement des services…'}</li>
        )}
      </ul>
    </div>
  );
};

export default ProductPicker;
