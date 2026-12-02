import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';

// Synchronise la langue i18next avec la préférence du profil utilisateur,
// SAUF si l'utilisateur a explicitement choisi une langue via le sélecteur
// (stockée dans localStorage sous 'mus_lang').
// Priorité : sélecteur manuel > préférence profil > défaut.
const LanguageSync = () => {
  const { user } = useAuth();
  const { i18n } = useTranslation();

  useEffect(() => {
    const lang = user?.language;
    if (!lang || !['fr', 'en'].includes(lang)) return;

    // Si l'utilisateur a sauvegardé une préférence manuelle, elle est prioritaire
    const manualLang = (() => { try { return localStorage.getItem('mus_lang'); } catch { return null; } })();
    if (manualLang && ['fr', 'en'].includes(manualLang)) return;

    // Aucune préférence manuelle : appliquer la langue du profil
    if (i18n.language?.slice(0, 2) !== lang) {
      i18n.changeLanguage(lang);
    }
  }, [user?.language, i18n]);

  return null;
};

export default LanguageSync;
