// src/pages/TutorialsPage.jsx
import { useCallback, useEffect, useState } from 'react';
import { CirclePlay, LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import Header from '../components/Header';
import Footer from '../components/Footer';
import BackgroundSignal from '../components/BackgroundSignal';
import TutorialCard from '../components/TutorialCard';
import Dialog from '../components/ui/Dialog';
import tutorialService from '../services/tutorialService';
import { youtubeEmbedUrl } from '../utils/youtube';

const GRID = 'grid gap-6 min-[560px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';

// La vidéo (16/9) et son titre tiennent toujours en entier dans l'écran : la largeur dépend aussi de la hauteur.
// Téléphone debout : toute la largeur. Téléphone couché (moins de 500 px de haut) : marges minimales.
const PLAYER_SIZE =
  'w-[min(1280px,94vw,calc((100dvh-7.5rem)*16/9))] max-sm:w-screen max-sm:rounded-none max-sm:border-x-0 ' +
  '[@media(max-height:500px)]:max-h-none [@media(max-height:500px)]:w-[min(94vw,calc((100dvh-4rem)*16/9))]';

const Skeleton = () => (
  <div className={GRID} aria-hidden="true">
    {[...Array(4)].map((_, i) => (
      <div key={i} className="overflow-hidden rounded-[20px] border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0d1430]">
        <div className="aspect-[4/3] animate-pulse bg-slate-200 dark:bg-white/10" />
        <div className="space-y-3 p-6">
          <div className="h-3 w-1/2 animate-pulse rounded bg-slate-200 dark:bg-white/10" />
          <div className="h-5 w-5/6 animate-pulse rounded bg-slate-200 dark:bg-white/10" />
          <div className="h-20 animate-pulse rounded bg-slate-100 dark:bg-white/5" />
        </div>
      </div>
    ))}
  </div>
);

// Le lecteur YouTube peut mettre plusieurs secondes à arriver : sans indicateur, le cadre noir passe pour une panne.
const Player = ({ tutorial }) => {
  const { t } = useTranslation();
  const [loaded, setLoaded] = useState(false);

  return (
    <div className="relative aspect-video bg-black">
      <iframe
        src={youtubeEmbedUrl(tutorial.youtubeId)}
        title={tutorial.title}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        referrerPolicy="strict-origin-when-cross-origin"
        allowFullScreen
        onLoad={() => setLoaded(true)}
        className="block h-full w-full"
      />
      {!loaded && (
        <div role="status" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-white/80">
          <LoaderCircle className="h-9 w-9 animate-spin" />
          {t('common.loading')}
        </div>
      )}
    </div>
  );
};

const TutorialsPage = () => {
  const { t } = useTranslation();
  const [tutorials, setTutorials] = useState([]);
  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'error'
  const [playing, setPlaying] = useState(null);

  const load = useCallback(() => {
    setStatus('loading');
    tutorialService.getPublished()
      .then((res) => {
        setTutorials(res.data?.data || []);
        setStatus('ready');
      })
      .catch(() => setStatus('error'));
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="relative isolate min-h-screen w-full">
      <BackgroundSignal />
      <Header />

      {/* relative : sans cela, le texte passe derrière BackgroundSignal */}
      <main className="relative mx-auto w-full max-w-[1500px] px-4 py-12 sm:px-6 sm:py-16">
        <div className="mb-10 border-b border-slate-300/70 pb-8 dark:border-white/10">
          <h1 className="text-3xl font-bold tracking-tight text-slate-800 dark:text-white sm:text-4xl">{t('tutorials.title')}</h1>
          <p className="mt-2 text-slate-600 dark:text-slate-400">{t('tutorials.subtitle')}</p>
        </div>

        {status === 'loading' && <Skeleton />}

        {status === 'ready' && tutorials.length > 0 && (
          <div className={GRID}>
            {tutorials.map((tutorial) => (
              <TutorialCard key={tutorial._id} tutorial={tutorial} onWatch={() => setPlaying(tutorial)} />
            ))}
          </div>
        )}

        {(status === 'error' || (status === 'ready' && tutorials.length === 0)) && (
          <div className="rounded-[20px] border border-slate-200 bg-white px-6 py-16 text-center dark:border-white/10 dark:bg-[#0d1430]">
            <CirclePlay className="mx-auto mb-3 h-10 w-10 text-slate-400" />
            <p className="text-slate-600 dark:text-slate-400">{t(status === 'error' ? 'tutorials.error' : 'tutorials.empty')}</p>
            {status === 'error' && (
              <button
                type="button"
                onClick={load}
                className="mt-4 rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-white/20 dark:text-white dark:hover:bg-white/10"
              >
                {t('common.retry')}
              </button>
            )}
          </div>
        )}
      </main>

      <Footer />

      {playing && (
        <Dialog title={playing.title} onClose={() => setPlaying(null)} className={PLAYER_SIZE}>
          <Player tutorial={playing} />
        </Dialog>
      )}
    </div>
  );
};

export default TutorialsPage;
