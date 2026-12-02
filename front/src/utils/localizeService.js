/**
 * Retourne le nom/description localisé d'un service.
 * Si la traduction n'existe pas pour la langue demandée, revient au champ de base.
 *
 * @param {object} service  - objet service MongoDB
 * @param {'name'|'description'} field
 * @param {string} lang  - 'fr' | 'en'
 * @returns {string}
 */
export const getServiceField = (service, field, lang) => {
  if (!service) return '';
  // Toujours chercher translations[lang][field] d'abord.
  // - Services manuels : base FR, translations.en pour EN
  // - Items fournisseurs : base EN, translations.fr pour FR
  // Alias description→info pour les items catalogue (qui stockent info, pas description)
  const tr = service.translations?.[lang];
  const translated = tr?.[field] || (field === 'description' ? tr?.info : '');
  if (translated && translated.trim()) return translated;
  // Fallback : champ de base ou alias info→description
  return service[field] || (field === 'description' ? service.info || '' : '');
};

/**
 * Retourne { name, description } dans la langue demandée.
 */
export const localizeService = (service, lang) => ({
  name:        getServiceField(service, 'name',        lang),
  description: getServiceField(service, 'description', lang),
});
