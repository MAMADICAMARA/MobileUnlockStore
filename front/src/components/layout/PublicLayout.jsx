import { Outlet, useLocation } from 'react-router-dom';

// Pages avec leur propre Header : il lui faut toute la largeur, sinon le menu passe sous les boutons de droite.
const FULL_WIDTH_PAGES = ['/', '/services', '/faq', '/tutorials', '/contact'];

const PublicLayout = () => {
  const { pathname } = useLocation();
  const isFullWidth = FULL_WIDTH_PAGES.includes(pathname) || pathname.startsWith('/services/');

  return (
    <div className="min-h-screen bg-gray-50 text-slate-900 dark:bg-slate-900 dark:text-white">
      <main className={isFullWidth ? 'w-full' : 'max-w-6xl mx-auto px-2 py-2 sm:px-4 sm:py-6'}>
        <Outlet />
      </main>
    </div>
  );
};

export default PublicLayout;
