import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useBodyScrollLock from '../../hooks/useBodyScrollLock';

/**
 * Fenêtre modale basée sur <dialog> : le navigateur gère le focus, la touche Échap
 * et l'affichage au-dessus de toute la page. onClose est appelé par l'événement « close » du navigateur.
 */
const Dialog = ({ title, onClose, closeOnBackdrop = true, className = '', children }) => {
  const { t } = useTranslation();
  const ref = useRef(null);
  const titleId = useId();
  useBodyScrollLock();

  useEffect(() => {
    // StrictMode rejoue l'effet en développement : showModal() échouerait sur un dialog déjà ouvert.
    if (!ref.current.open) ref.current.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (closeOnBackdrop && e.target === ref.current) ref.current.close();
      }}
      className={`max-w-none rounded-2xl border border-slate-200 bg-white p-0 text-slate-800 shadow-2xl backdrop:bg-black/80 dark:border-white/10 dark:bg-slate-900 dark:text-white ${className}`}
    >
      <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-3.5 dark:border-white/10">
        <h2 id={titleId} className="min-w-0 truncate text-base font-semibold sm:text-lg">{title}</h2>
        <button
          type="button"
          onClick={() => ref.current.close()}
          aria-label={t('common.close')}
          className="flex-shrink-0 rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      {children}
    </dialog>
  );
};

export default Dialog;
