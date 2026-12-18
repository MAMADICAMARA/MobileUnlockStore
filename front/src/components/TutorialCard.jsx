import { ArrowRight, Play } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tutorialThumbnail, youtubeThumbnail, youtubeWatchUrl } from '../utils/youtube';

// Carte affichée sur la page publique et dans l'aperçu du formulaire admin.
const TutorialCard = ({ tutorial, onWatch }) => {
  const { t } = useTranslation();
  const { youtubeId, category, topic, title, description } = tutorial;

  // Image choisie par l'admin introuvable : on affiche celle de YouTube plutôt qu'un cadre vide.
  const showYoutubeImage = (e) => {
    const fallback = youtubeThumbnail(youtubeId);
    if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
  };

  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-[20px] border border-slate-200 bg-white transition duration-300 hover:-translate-y-1 hover:shadow-[0_18px_40px_-12px_rgba(15,23,42,0.35)] dark:border-white/10 dark:bg-[#0d1430] dark:hover:border-white/20">
      <div className="relative aspect-[4/3] bg-black">
        <img
          src={tutorialThumbnail(tutorial)}
          onError={showYoutubeImage}
          alt=""
          width="480"
          height="360"
          loading="lazy"
          className="h-full w-full object-cover"
        />
        <a
          href={youtubeWatchUrl(youtubeId)}
          target="_blank"
          rel="noopener noreferrer"
          className="absolute bottom-4 left-4 z-10 inline-flex items-center gap-2 rounded-2xl bg-black/75 px-4 py-2 text-[15px] font-semibold text-white transition-colors hover:bg-black [@media(pointer:coarse)]:min-h-11"
        >
          <Play className="h-3 w-3 flex-shrink-0 fill-red-500 text-red-500" />
          {t('tutorials.watchOnYoutube')}
        </a>
      </div>

      <div className="flex flex-1 flex-col p-6">
        <p className="break-words text-sm font-bold uppercase tracking-wide text-lime-600 dark:text-lime-400">
          {topic ? `${category} · ${topic}` : category}
        </p>
        <h2 className="mt-2 break-words text-[22px] font-semibold leading-[1.3] tracking-tight text-slate-700 dark:text-white">
          {title}
        </h2>
        {description && (
          <p className="mt-2.5 break-words text-[17px] leading-relaxed text-slate-500 dark:text-slate-400">{description}</p>
        )}
        {/* after:inset-0 étend la zone cliquable à toute la carte, sauf au lien YouTube (z-10) */}
        <button
          type="button"
          onClick={onWatch}
          aria-label={`${t('tutorials.watch')} : ${title}`}
          className="mt-auto inline-flex items-center gap-3 self-start pt-6 text-[17px] font-semibold text-lime-600 after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-[20px] focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-lime-600 dark:text-lime-400"
        >
          {t('tutorials.watch')}
          <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
        </button>
      </div>
    </article>
  );
};

export default TutorialCard;
