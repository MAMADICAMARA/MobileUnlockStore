// Éléments d'interface communs à la page Récapitulatif (thème sombre de l'espace admin).
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export const Panel = ({ title, actions, children, id }) => (
  <section aria-labelledby={id} className="bg-white/5 border border-white/10 rounded-2xl p-5">
    <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
      <h2 id={id} className="text-sm font-semibold text-white">{title}</h2>
      {actions}
    </div>
    {children}
  </section>
);

export const Tile = ({ label, value, sub, tone = 'neutral', icon: Icon }) => {
  const tones = {
    neutral: 'text-white', good: 'text-emerald-400', bad: 'text-red-400', warn: 'text-amber-300',
  };
  return (
    <div className="bg-white/5 border border-white/10 rounded-2xl p-4 min-w-0">
      <p className="text-xs text-slate-400 flex items-center gap-1.5 mb-1.5">{Icon && <Icon className="w-3.5 h-3.5" />}{label}</p>
      <p className={`text-xl font-bold tabular-nums truncate ${tones[tone]}`}>{value}</p>
      {sub && <div className="text-xs text-slate-500 mt-1 leading-snug">{sub}</div>}
    </div>
  );
};

export function Modal({ title, onClose, children, footer }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-label={title}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-slate-900 border border-white/10 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between p-4 border-b border-white/10">
          <h3 className="text-base font-semibold text-white">{title}</h3>
          <button onClick={onClose} aria-label="Fermer" className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-3">{children}</div>
        {footer && <div className="p-4 border-t border-white/10 flex gap-2 justify-end">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export const Field = ({ label, hint, children }) => (
  <label className="block">
    <span className="block text-xs font-medium text-slate-300 mb-1">{label}</span>
    {children}
    {hint && <span className="block text-xs text-slate-500 mt-1">{hint}</span>}
  </label>
);

