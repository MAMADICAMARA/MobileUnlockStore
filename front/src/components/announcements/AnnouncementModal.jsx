// Modal d'annonce des clients connectés : affiché à chaque visite tant que le client ne l'a pas fermé.
// La fermeture (croix, Échap, clic à côté ou bouton d'action) est enregistrée sur le serveur, pour tous ses appareils.
import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import useAuth from '../../hooks/useAuth';
import useBodyScrollLock from '../../hooks/useBodyScrollLock';
import { useSystem } from '../../context/SystemContext';
import announcementService from '../../services/announcementService';
import AnnouncementCard from './AnnouncementCard';

// Le serveur n'accepte que ces deux formes de lien ; vérifié encore ici avant de le suivre.
const isSitePage = (url) => url.startsWith('/') && !url.startsWith('//') && !url.includes('\\');
const isHttps = (url) => /^https:\/\//i.test(url);

const AnnouncementModal = () => {
  const { user } = useAuth();
  const { maintenanceMode } = useSystem();
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.slice(0, 2) || 'fr';
  const navigate = useNavigate();
  const [announcement, setAnnouncement] = useState(null);
  const ref = useRef(null);
  const titleId = useId();
  const isClient = user?.role === 'client';
  const userId = user?._id || user?.id;

  useEffect(() => {
    setAnnouncement(null);
    if (!isClient || !userId) return undefined;
    let cancelled = false;
    announcementService.current()
      .then((res) => { if (!cancelled) setAnnouncement(res.data?.data || null); })
      .catch(() => { /* une annonce manquée n'empêche jamais d'utiliser le site */ });
    return () => { cancelled = true; };
  }, [isClient, userId]);

  const visible = Boolean(announcement) && !maintenanceMode;
  useBodyScrollLock(visible);

  useEffect(() => {
    if (visible && ref.current && !ref.current.open) ref.current.showModal();
  }, [visible]);

  if (!visible) return null;

  /** Fermée une fois pour toutes (dans cette version) ; en cas d'échec réseau, elle reviendra à la prochaine visite. */
  const close = () => {
    const { id, revision } = announcement;
    setAnnouncement(null);
    announcementService.dismiss(id, revision).catch(() => {});
  };

  const follow = (url, external) => {
    if (ref.current?.open) ref.current.close(); // déclenche close()
    else close();
    if (external && isHttps(url)) window.open(url, '_blank', 'noopener,noreferrer');
    else if (!external && isSitePage(url)) navigate(url);
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={close}
      onClick={(e) => { if (e.target === ref.current) ref.current.close(); }}
      className="max-h-[90dvh] w-[min(92vw,32rem)] max-w-none overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-0 text-slate-800 shadow-2xl backdrop:bg-black/70 dark:border-white/10 dark:bg-slate-900 dark:text-white"
    >
      {/* sticky : la croix reste à portée quand une longue annonce défile */}
      <div className="sticky top-0 z-10 h-0">
        <button
          type="button"
          onClick={() => ref.current.close()}
          aria-label={t('common.close')}
          className="absolute right-2 top-1.5 grid h-11 w-11 place-items-center rounded-lg bg-black/25 text-white transition-colors hover:bg-black/40"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      <AnnouncementCard announcement={announcement} lang={lang} titleId={titleId} onAction={follow} />
    </dialog>
  );
};

export default AnnouncementModal;
