import { Outlet, useLocation } from 'react-router-dom';
import ErrorBoundary from '../ErrorBoundary';

// Pages avec leur propre Header : il lui faut toute la largeur, sinon le menu passe sous les boutons de droite.
const FULL_WIDTH_PAGES = ['/', '/services', '/faq', '/tutorials', '/contact', '/forgot-password', '/reset-password'];

const PublicLayout = () => {
  const { pathname } = useLocation();
  const isFullWidth = FULL_WIDTH_PAGES.includes(pathname) || pathname.startsWith('/services/') || pathname.startsWith('/forum');

  return (
    <div className="min-h-screen bg-gray-50 text-slate-900 dark:bg-slate-900 dark:text-white">
      <main className={isFullWidth ? 'w-full' : 'max-w-6xl mx-auto px-2 py-2 sm:px-4 sm:py-6'}>
        <ErrorBoundary resetKey={pathname}><Outlet /></ErrorBoundary>
      </main>
    </div>
  );
};

export default PublicLayout;
