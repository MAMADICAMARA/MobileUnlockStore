// src/components/ForumGate.jsx
// Garde de route pour le forum public : ne laisse passer que si le forum est
// activé (SystemSettings.forumEnabled, lu via SystemContext). Sinon redirige
// vers l'accueil. On attend le 1er statut (`loaded`) pour éviter une redirection
// à tort pendant le chargement initial. Le back reste la source de vérité
// (middleware requireForumEnabled) ; cette garde n'est qu'un confort UX.
// Affiche aussi le header du site au-dessus de toutes les pages du forum.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useSystem } from '../context/SystemContext';
import Header from './Header';

const ForumLayout = () => {
  const rootRef = useRef(null);
  const { pathname } = useLocation();

  // Une publication ou le formulaire s'ouvre en haut de page, même depuis le bas du fil.
  useEffect(() => {
    if (/^\/forum\/(thread\/|[^/]+\/new)/.test(pathname)) window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname]);

  // Hauteur réelle du header (elle varie avec la bande des produits) : les onglets du forum se collent dessous.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const header = root.querySelector('header');
    const measure = () => root.style.setProperty('--header-h', `${header.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={rootRef} className="min-h-screen bg-[#070b1a] [&>header]:bg-[#070b1a]/95">
      <Header />
      <Outlet />
    </div>
  );
};

const ForumGate = () => {
  const { forumEnabled, loaded } = useSystem();

  if (!loaded) return null;               // statut pas encore connu → on patiente
  if (!forumEnabled) return <Navigate to="/" replace />;

  return <ForumLayout />;
};

export default ForumGate;
