// Pied de liste : info = { page, pages, total } renvoyé par le serveur.
const buttonClass = 'rounded-lg border border-white/10 px-3 py-1.5 text-sm text-slate-200 hover:bg-white/10 disabled:opacity-40';

const Pagination = ({ info, onPage }) => {
  if (!info || info.pages <= 1) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-center gap-3">
      <button type="button" className={buttonClass} disabled={info.page <= 1} onClick={() => onPage(info.page - 1)}>Précédent</button>
      <span className="text-sm text-slate-400">Page {info.page} sur {info.pages} · {info.total} au total</span>
      <button type="button" className={buttonClass} disabled={info.page >= info.pages} onClick={() => onPage(info.page + 1)}>Suivant</button>
    </nav>
  );
};

export default Pagination;
