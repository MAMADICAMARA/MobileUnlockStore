import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SitePage from '../components/layout/SitePage';

const NotFoundPage = () => {
  const { t } = useTranslation();
  return (
    <SitePage>
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-6xl font-black text-cyan-400">404</p>
      <h1 className="text-2xl font-bold text-white">{t('notFound.title')}</h1>
      <p className="max-w-md text-slate-300">{t('notFound.text')}</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link to="/" className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700">{t('notFound.home')}</Link>
        <Link to="/services" className="rounded-lg border border-white/20 px-5 py-2.5 text-sm font-medium text-slate-200 hover:bg-white/10">{t('notFound.services')}</Link>
      </div>
    </div>
    </SitePage>
  );
};

export default NotFoundPage;
