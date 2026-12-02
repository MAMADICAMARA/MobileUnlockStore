import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import fr from './locales/fr.json';
import en from './locales/en.json';

const LANG_KEY = 'mus_lang';

// Lire la langue sauvegardée avant l'init pour éviter le flash
const savedLang = (() => {
  try { return localStorage.getItem(LANG_KEY); } catch { return null; }
})();

// Appliquer immédiatement pour l'attribut HTML lang (accessibilité)
const initialLang = (['fr', 'en'].includes(savedLang) ? savedLang : 'fr');
try { document.documentElement.lang = initialLang; } catch {}

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: { fr: { translation: fr }, en: { translation: en } },
    lng: savedLang && ['fr', 'en'].includes(savedLang) ? savedLang : undefined,
    fallbackLng: 'fr',
    supportedLngs: ['fr', 'en'],
    detection: {
      order: ['localStorage', 'navigator'],
      caches: ['localStorage'],
      lookupLocalStorage: LANG_KEY,
    },
    interpolation: { escapeValue: false },
    // Pas de Suspense : les traductions sont bundlées, le changement est instantané
    react: { useSuspense: false },
  });

// Garantir la persistance même si le LanguageDetector ne sauvegarde pas
// automatiquement lors d'un appel manuel à changeLanguage()
i18n.on('languageChanged', (lng) => {
  const normalized = lng?.slice(0, 2) || 'fr';
  try { localStorage.setItem(LANG_KEY, normalized); } catch {}
  document.documentElement.lang = normalized;
});

export default i18n;
