// Formulaire de commande d'un produit, tel que le serveur le contrôlera (back/services/orderInput.js).
// La page n'ajoute aucun champ de son cru : un champ inconnu du serveur serait refusé.

const QUANTITY_NAMES = new Set(['quantity', 'qty', 'qnt', 'quantite', 'credit', 'credits']);
const normalize = (name) => String(name).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

const isQuantity = (field) => field.type === 'quantity' || QUANTITY_NAMES.has(normalize(field.name));
const positive = (value) => (Number(value) > 0 ? Number(value) : null);
const bounds = (pick, values) => { const given = values.map(positive).filter((n) => n !== null); return given.length ? pick(...given) : null; };
const optionsOf = (options) => (options || []).map((o) => (typeof o === 'object' && o ? { value: String(o.value ?? o.label), label: o.label ?? o.value } : { value: String(o), label: o }));

/** Un mot de passe confié par le client ne s'affiche pas en clair dans le récapitulatif. */
export const isSecretField = (field) => field.type === 'password' || /pass|motdepasse|mdp|pwd|secret/.test(normalize(field.name));

/** { fields, quantity } — quantity vaut null pour un produit vendu à l'unité. */
export function orderForm(product) {
  if (!product) return { fields: [], quantity: null };
  const declared = (product.source === 'catalog' ? product.fields : product.fieldsRequired) || [];
  const declaredQuantity = declared.find(isQuantity);
  const supplier = product.quantity || {};
  const sellsMany = Boolean(declaredQuantity) || Boolean(supplier.enabled) || (product.source !== 'catalog' && product.category === 'Credit');

  return {
    fields: declared.filter((f) => !isQuantity(f) && f.type !== 'hidden').map((f) => ({
      ...f,
      label: f.label || f.name,
      help: f.helpText || f.description || '',
      options: optionsOf(f.options),
      pattern: f.regex || (typeof f.validation === 'string' ? f.validation : ''),
    })),
    quantity: sellsMany ? {
      label: declaredQuantity?.label || 'Quantité',
      min: bounds(Math.max, [1, declaredQuantity?.min, supplier.min, product.minQuantity]),
      max: bounds(Math.min, [declaredQuantity?.max, supplier.max, product.maxQuantity]),
    } : null,
  };
}

export const initialValues = (form) => Object.fromEntries(form.fields.map((f) => [f.name, f.defaultValue ?? '']));

function matches(pattern, value) {
  const literal = /^\/(.+)\/([gimsuy]*)$/.exec(pattern);
  try {
    return (literal ? new RegExp(literal[1], literal[2].replace(/[gy]/g, '')) : new RegExp(pattern)).test(value);
  } catch {
    return true; // règle du fournisseur illisible : le serveur tranchera
  }
}

/** Premier problème de la saisie, ou '' si tout est bon. Le serveur refait ces contrôles. */
export function formError(form, values, quantity) {
  for (const field of form.fields) {
    const value = String(values[field.name] ?? '').trim();
    if (!value) {
      if (field.required) return `Le champ « ${field.label} » est requis.`;
      continue;
    }
    if (field.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `« ${field.label} » : adresse email invalide.`;
    if (field.minLength && value.length < field.minLength) return `« ${field.label} » : ${field.minLength} caractères au minimum.`;
    if (field.maxLength && value.length > field.maxLength) return `« ${field.label} » : ${field.maxLength} caractères au maximum.`;
    if (field.pattern && !matches(field.pattern, value)) return `« ${field.label} » : format invalide.`;
  }
  if (form.quantity) {
    const { min, max } = form.quantity;
    if (!Number.isInteger(quantity) || quantity < min) return `Quantité minimale : ${min}.`;
    if (max !== null && quantity > max) return `Quantité maximale : ${max}.`;
  }
  return '';
}
