// Interrupteur admin d'une rubrique publique (forum, tutoriels) : lien du header, pages et API ensemble.
import { useState } from 'react';
import { EyeOff, Loader } from 'lucide-react';
import { useSystem } from '../../context/SystemContext';

const SectionToggle = ({ flag, save, icon, title, confirmShow, confirmHide }) => {
  const system = useSystem();
  const [saving, setSaving] = useState(false);
  const enabled = system[flag];
  const Icon = enabled ? icon : EyeOff;

  const toggle = async () => {
    if (!window.confirm(enabled ? confirmHide : confirmShow)) return;
    setSaving(true);
    try {
      await save(!enabled);
      await system.refresh(); // le header suit tout de suite, sans attendre la prochaine vérification
    } catch (err) {
      alert(err?.message || "Le changement n'a pas été enregistré. Réessayez.");
    } finally {
      setSaving(false);
    }
  };

  if (!system.loaded) return null;

  return (
    <div className={`rounded-2xl p-4 sm:p-5 border shadow-sm flex items-center justify-between gap-4 ${
      enabled
        ? 'bg-cyan-50 dark:bg-cyan-900/20 border-cyan-200 dark:border-cyan-800'
        : 'bg-white dark:bg-slate-800 border-slate-100 dark:border-slate-700'
    }`}>
      <div className="flex items-center gap-3 min-w-0">
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
          enabled ? 'bg-cyan-100 dark:bg-cyan-900/40' : 'bg-slate-100 dark:bg-slate-700'
        }`}>
          <Icon className={`w-5 h-5 ${enabled ? 'text-cyan-600 dark:text-cyan-400' : 'text-slate-500'}`} />
        </div>
        <div className="min-w-0">
          <p className={`text-sm font-semibold ${enabled ? 'text-cyan-700 dark:text-cyan-400' : 'text-slate-900 dark:text-white'}`}>
            {title}
          </p>
          <p className={`text-xs ${enabled ? 'text-cyan-600 dark:text-cyan-400/80' : 'text-slate-400'}`}>
            {enabled ? 'Visible dans la nav et accessible à tous' : 'Masqué — accès public bloqué'}
          </p>
        </div>
      </div>

      <button
        onClick={toggle}
        disabled={saving}
        aria-label={`${enabled ? 'Désactiver' : 'Activer'} : ${title}`}
        className={`relative flex-shrink-0 w-14 h-8 rounded-full transition-colors disabled:opacity-60 ${
          enabled ? 'bg-cyan-500' : 'bg-slate-300 dark:bg-slate-600'
        }`}
      >
        {saving ? (
          <Loader className="w-4 h-4 text-white animate-spin absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />
        ) : (
          <span className={`absolute left-0 top-1 w-6 h-6 bg-white rounded-full shadow-sm transition-transform ${
            enabled ? 'translate-x-7' : 'translate-x-1'
          }`} />
        )}
      </button>
    </div>
  );
};

export default SectionToggle;
