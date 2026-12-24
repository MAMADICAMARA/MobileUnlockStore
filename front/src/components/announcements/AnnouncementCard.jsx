// Contenu d'une annonce : le même rendu dans le modal des clients et dans l'aperçu de l'admin.
// Le texte est affiché tel quel (React l'échappe) : aucune balise ne peut être injectée.
import { inLanguage, STYLE_THEMES } from './announcementTheme';

const isExternal = (url) => /^https:\/\//i.test(url);

/**
 * @param {{ announcement: Object, lang: string, titleId?: string, onAction?: Function }} props
 * onAction(url, external) : clic sur le bouton (le modal ferme l'annonce puis suit le lien).
 */
const AnnouncementCard = ({ announcement, lang, titleId, onAction }) => {
  const theme = STYLE_THEMES[announcement.style] || STYLE_THEMES.info;
  const Icon = theme.icon;
  const title = inLanguage(announcement.title, lang);
  const body = inLanguage(announcement.body, lang);
  const button = announcement.button && announcement.button.url ? announcement.button : null;
  const label = button ? inLanguage(button.label, lang) : '';

  return (
    <div className="overflow-hidden">
      <div className={`flex items-center gap-2 bg-gradient-to-r ${theme.band} py-3 pl-5 pr-14 text-white`}>
        <Icon className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
        <h2 id={titleId} className="min-w-0 break-words text-base font-semibold sm:text-lg">{title}</h2>
      </div>
      {announcement.imageUrl && (
        <img src={announcement.imageUrl} alt="" className="max-h-64 w-full object-cover" loading="lazy" />
      )}
      <div className="space-y-4 px-5 py-4">
        <p className="whitespace-pre-line break-words text-sm leading-relaxed text-slate-700 dark:text-slate-200">{body}</p>
        {button && label && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => onAction && onAction(button.url, isExternal(button.url))}
              className={`inline-flex min-h-11 items-center rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors ${theme.button}`}
            >
              {label}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default AnnouncementCard;
