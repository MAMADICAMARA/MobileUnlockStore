// Page publique simple : menu du site, contenu centré, pied de page.
import Header from '../Header';
import Footer from '../Footer';

const SitePage = ({ children }) => (
  <div className="flex min-h-screen flex-col bg-slate-950 text-white">
    <Header />
    <div className="flex-1">{children}</div>
    <Footer />
  </div>
);

export default SitePage;
