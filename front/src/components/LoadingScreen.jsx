import { useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';

const Dots = () => {
  const [count, setCount] = useState(1);
  useEffect(() => {
    const id = setInterval(() => setCount(c => (c % 3) + 1), 500);
    return () => clearInterval(id);
  }, []);
  return <span className="inline-block w-6 text-left">{'.'.repeat(count)}</span>;
};

const SignalBars = () => (
  <svg width="18" height="16" viewBox="0 0 18 16" fill="none" className="shrink-0">
    <rect x="0" y="10" width="3" height="6" rx="1" fill="currentColor" opacity="0.4"/>
    <rect x="5" y="6"  width="3" height="10" rx="1" fill="currentColor" opacity="0.6"/>
    <rect x="10" y="3" width="3" height="13" rx="1" fill="currentColor" opacity="0.8"/>
    <rect x="15" y="0" width="3" height="16" rx="1" fill="currentColor"/>
  </svg>
);

const LoadingScreen = () => {
  const [showSlow,   setShowSlow]   = useState(false);
  const [showReload, setShowReload] = useState(false);

  useEffect(() => {
    const t1 = setTimeout(() => setShowSlow(true),   8000);
    const t2 = setTimeout(() => setShowReload(true), 15000);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-slate-950 overflow-hidden">

      {/* Fond ambiant */}
      <div className="absolute inset-0 bg-gradient-to-b from-slate-950 via-[#040d1a] to-slate-950" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] rounded-full bg-cyan-500/5 blur-[100px] pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-64 h-64 rounded-full bg-violet-500/5 blur-[80px] pointer-events-none" />

      <div className="relative z-10 flex flex-col items-center gap-7">

        {/* Marque */}
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-500/20 to-violet-500/20 border border-white/10 flex items-center justify-center shadow-[0_0_20px_-4px_rgba(34,211,238,0.4)]">
            <Smartphone className="w-4 h-4 text-cyan-400" />
          </div>
          <span className="font-black text-2xl text-white tracking-tight">
            GSM<span className="bg-gradient-to-r from-cyan-400 to-violet-500 bg-clip-text text-transparent">FACILE</span>
          </span>
        </div>

        {/* Globe image + anneau tournant */}
        <div className="relative w-44 h-44">
          {/* Anneau extérieur lent */}
          <div
            className="absolute inset-0 rounded-full border-2 border-transparent"
            style={{
              borderTopColor: 'rgba(34,211,238,0.6)',
              borderRightColor: 'rgba(34,211,238,0.15)',
              animation: 'spin 2s linear infinite',
            }}
          />
          {/* Anneau intérieur rapide inversé */}
          <div
            className="absolute inset-2 rounded-full border border-transparent"
            style={{
              borderBottomColor: 'rgba(139,92,246,0.5)',
              borderLeftColor: 'rgba(139,92,246,0.1)',
              animation: 'spin 1.2s linear infinite reverse',
            }}
          />
          {/* Halo de lueur */}
          <div className="absolute inset-3 rounded-full shadow-[0_0_40px_-5px_rgba(34,211,238,0.5)]" />
          {/* Image */}
          <div className="absolute inset-4 rounded-full overflow-hidden border border-cyan-500/20">
            <img
              src="/images/couverture_mondiale.webp"
              alt="Globe GSMFACILE"
              className="w-full h-full object-cover object-center"
              style={{ objectPosition: '50% 70%' }}
            />
            {/* Voile cyan léger pour homogénéiser */}
            <div className="absolute inset-0 bg-cyan-900/20 rounded-full" />
          </div>
        </div>

        {/* Texte */}
        <div className="text-center space-y-1.5">
          <p className="text-white font-bold text-lg tracking-wide">
            Chargement<Dots />
          </p>
          <p className="text-slate-500 text-xs tracking-widest uppercase">GSMFACILE</p>
        </div>

        {/* Badge connexion lente */}
        {showSlow && (
          <div
            className="flex items-center gap-2.5 px-5 py-2.5 rounded-full bg-white/5 border border-white/10 text-slate-400 text-sm"
            style={{ animation: 'fadeIn .4s ease' }}
          >
            <SignalBars />
            Connexion un peu lente, on y est presque…
          </div>
        )}

        {/* Bouton recharger */}
        {showReload && (
          <button
            onClick={() => window.location.reload()}
            className="px-7 py-2.5 rounded-full bg-gradient-to-r from-cyan-500/20 to-violet-500/20 hover:from-cyan-500/30 hover:to-violet-500/30 border border-white/15 hover:border-white/25 text-white text-sm font-semibold transition-all duration-300"
            style={{ animation: 'fadeIn .4s ease' }}
          >
            Recharger la page
          </button>
        )}
      </div>

      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(6px); }
          to   { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  );
};

export default LoadingScreen;
