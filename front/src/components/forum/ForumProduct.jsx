// Service de la boutique sous une publication : image, nom, prix et bouton « Commander ».
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Package, ShoppingCart } from 'lucide-react';
import { useCurrency } from '../../hooks/useCurrency';
import { getServiceField } from '../../utils/localizeService';

const ForumProduct = ({ product }) => {
  const { i18n } = useTranslation();
  const { formatPrice } = useCurrency();
  const [imageFailed, setImageFailed] = useState(false);
  const name = getServiceField(product, 'name', i18n.language?.slice(0, 2) || 'fr');

  return (
    <div className="mx-4 my-3 p-3 flex flex-wrap items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.07]">
      <div className="w-12 h-12 flex-shrink-0 rounded-lg bg-white/10 flex items-center justify-center overflow-hidden">
        {product.imageUrl && !imageFailed
          ? <img src={product.imageUrl} alt="" loading="lazy" onError={() => setImageFailed(true)} className="w-full h-full object-contain" />
          : <Package className="w-6 h-6 text-emerald-400" />}
      </div>
      <div className="flex-1 min-w-[9rem]">
        <p className="text-sm font-semibold text-white leading-snug break-words line-clamp-2">{name}</p>
        <p className="text-sm font-bold text-emerald-400">{formatPrice(product.price)}</p>
      </div>
      {/* La page Services ouvre la fenêtre de commande de ce service. */}
      <Link
        to={`/services?serviceId=${product._id}`}
        aria-label={`Commander ${name}`}
        className="w-full sm:w-auto min-h-[44px] px-5 inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-sm font-semibold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
      >
        <ShoppingCart className="w-4 h-4" /> Commander
      </Link>
    </div>
  );
};

export default ForumProduct;
