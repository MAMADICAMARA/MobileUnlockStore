// Thèmes et choix de langue partagés par le modal des clients et la page d'administration.
import { Info, Megaphone, TriangleAlert } from 'lucide-react';

export const STYLE_THEMES = {
  info:  { label: 'Information', icon: Info,          band: 'from-sky-500 to-blue-600',      button: 'bg-blue-600 hover:bg-blue-700' },
  promo: { label: 'Promotion',   icon: Megaphone,     band: 'from-fuchsia-500 to-violet-600', button: 'bg-violet-600 hover:bg-violet-700' },
  alert: { label: 'Alerte',      icon: TriangleAlert, band: 'from-amber-500 to-red-600',      button: 'bg-red-600 hover:bg-red-700' },
};

/** Texte dans la langue du visiteur, sinon en français. */
export const inLanguage = (value, lang) => (value && ((lang === 'en' && value.en) || value.fr)) || '';
