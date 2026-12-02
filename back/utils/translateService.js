// back/utils/translateService.js
const { DeepLClient } = require('deepl-node');

let _client = null;

const getTranslator = () => {
  if (_client) return _client;
  const key = process.env.DEEPL_API_KEY;
  if (!key) return null;
  _client = new DeepLClient(key);
  return _client;
};

/**
 * Traduit name + description d'un service MANUEL (créé en français) vers l'anglais.
 * Appelé par translateExistingServices.js et ServiceForm côté admin.
 * Silencieux en cas d'erreur.
 */
const translateServiceFields = async (name, description) => {
  const translator = getTranslator();
  if (!translator) {
    console.warn('[DeepL] Clé DEEPL_API_KEY absente — traduction ignorée.');
    return {};
  }
  try {
    const [nameResult, descResult] = await Promise.all([
      translator.translateText(name        || '', 'fr', 'en-GB'),
      translator.translateText(description || '', 'fr', 'en-GB'),
    ]);
    return {
      translations: {
        en: { name: nameResult.text, description: descResult.text },
      },
    };
  } catch (err) {
    console.error('[DeepL] Erreur traduction service manuel:', err.message);
    return {};
  }
};

/**
 * T-1/T-2 fix : traduit name + info d'un item catalogue FOURNISSEUR (en anglais) vers le français.
 * Les items fournisseurs arrivent en anglais — sens inverse de translateServiceFields.
 * sourceLang = null → détection automatique DeepL (robuste face aux fournisseurs multilingues).
 * Silencieux en cas d'erreur (ne bloque jamais la sync).
 */
const translateCatalogFields = async (name, info) => {
  const translator = getTranslator();
  if (!translator) return {};

  // Construire les paires (clé, texte) pour n'envoyer que les champs non vides
  const entries = [];
  if (name) entries.push({ key: 'name', text: name });
  if (info)  entries.push({ key: 'info', text: info });
  if (!entries.length) return {};

  try {
    const results = await translator.translateText(entries.map(e => e.text), null, 'fr');
    const fr = {};
    entries.forEach((entry, i) => { fr[entry.key] = results[i].text; });
    return { translations: { fr } };
  } catch (err) {
    console.error('[DeepL] Erreur traduction catalogue:', err.message);
    return {};
  }
};

module.exports = { translateServiceFields, translateCatalogFields };
