'use strict';
// Ce que le public voit des produits en vente (services manuels et produits des fournisseurs).
// Liste blanche : coût d'achat, fournisseur, identifiants externes et notes internes n'y figurent pas.

const Service = require('../models/Service');
const ProviderCatalogItem = require('../models/ProviderCatalogItem');
const { fieldsOfService } = require('./orderInput');

const CATEGORIES = Object.freeze(['IMEI', 'Server', 'Rental', 'Credit']);
const ON_SALE_SERVICE = Object.freeze({ active: { $ne: false } });
const ON_SALE_ITEM = Object.freeze({ isPublished: true, available: true, removedAt: null, sellingPrice: { $ne: null } });

const TYPE_TO_CATEGORY = Object.freeze({
  0: 'IMEI', imei: 'IMEI', imei_service: 'IMEI', ime: 'IMEI',
  1: 'Server', server: 'Server', server_service: 'Server',
  2: 'Rental', remote: 'Rental', rental: 'Rental',
});

/** Catégorie du site : le choix de l'admin, sinon le type annoncé par le fournisseur, sinon le nom de sa catégorie. */
function categoryOf(item) {
  if (item.publishedCategory) return item.publishedCategory;
  const byType = TYPE_TO_CATEGORY[String(item.serviceType || '').toLowerCase().trim()];
  if (byType) return byType;
  const name = String(item.category || '').toLowerCase();
  if (name.includes('imei')) return 'IMEI';
  if (name.includes('server') || name.includes('serveur')) return 'Server';
  if (/remote|rental|location/.test(name)) return 'Rental';
  return 'IMEI';
}

const pick = (source, keys) => Object.fromEntries(keys.filter((key) => source[key] !== undefined).map((key) => [key, source[key]]));
const FIELD_KEYS = ['name', 'label', 'type', 'required', 'options', 'regex', 'validation', 'minLength', 'maxLength', 'min', 'max', 'isPrimary', 'defaultValue', 'description', 'placeholder', 'helpText'];
const publicFields = (fields) => (fields || []).filter((f) => !f.adminOnly).map((f) => pick(f, FIELD_KEYS));

function publicItem(item, lang) {
  const tr = item.translations && item.translations[lang];
  return {
    _id: item._id,
    name: (tr && tr.name) || item.name,
    category: categoryOf(item),
    price: item.sellingPrice,
    description: (tr && tr.info) || item.info || null,
    deliveryTime: item.deliveryTime || null,
    fields: publicFields(item.fields),
    quantity: item.quantity || null,
    source: 'catalog',
    publishedGroup: item.publishedGroup || null,
    imageUrl: item.imageUrl || null,
    minQuantity: item.minQuantity ?? null,
    maxQuantity: item.maxQuantity ?? null,
    guides: item.guides || [],
    createdAt: item.createdAt,
  };
}

const SERVICE_KEYS = ['_id', 'name', 'description', 'price', 'category', 'deliveryTime', 'imageUrl', 'instructions', 'minQuantity', 'maxQuantity', 'translations', 'createdAt'];
/** Service manuel. fieldsRequired : le formulaire exact que la commande contrôlera. */
const publicService = (service) => ({ ...pick(service, SERVICE_KEYS), active: true, fieldsRequired: publicFields(fieldsOfService(service)) });

async function publishedProducts({ lang, category, search } = {}) {
  const language = typeof lang === 'string' && /^[a-z]{2}$/.test(lang) ? lang : 'fr';
  const words = typeof search === 'string' ? search.trim().toLowerCase().slice(0, 100) : '';
  const items = await ProviderCatalogItem.find(ON_SALE_ITEM).sort({ name: 1 }).lean();
  return items.map((item) => publicItem(item, language))
    .filter((p) => (!CATEGORIES.includes(category) || p.category === category) && (!words || p.name.toLowerCase().includes(words)));
}

const CARD_KEYS = ['_id', 'name', 'price', 'category', 'description', 'imageUrl', 'createdAt'];
const card = (product) => pick(product, CARD_KEYS);

/** Cartes de l'accueil pour ces identifiants, ou pour les plus récents si `ids` est absent. */
async function productCards({ ids, limit = 20 } = {}) {
  const only = ids ? { _id: { $in: ids } } : {};
  const read = (Model, filter) => {
    const query = Model.find({ ...filter, ...only }).sort({ createdAt: -1 });
    return (ids ? query : query.limit(limit)).lean();
  };
  const [services, items] = await Promise.all([read(Service, ON_SALE_SERVICE), read(ProviderCatalogItem, ON_SALE_ITEM)]);
  return [...services.map((s) => card(publicService(s))), ...items.map((i) => card(publicItem(i, 'fr')))];
}

module.exports = { CATEGORIES, ON_SALE_SERVICE, publicService, publishedProducts, productCards, categoryOf };
