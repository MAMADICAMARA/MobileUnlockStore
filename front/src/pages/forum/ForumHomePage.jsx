// src/pages/forum/ForumHomePage.jsx
// Onglets de catégories (« Tout » par défaut) et fil de publications à défilement infini.
import { useState, useEffect, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import { MessageSquare, PenSquare } from 'lucide-react';
import forumService from '../../services/forumService';
import useAuth from '../../hooks/useAuth';
import ForumFeed from '../../components/forum/ForumFeed';

// ── Sidebar ──────────────────────────────────────────────────────────────────

const Sidebar = ({ categories, newPostUrl }) => {
  const totalThreads = categories.reduce((s, c) => s + (c.threadCount || 0), 0);

  return (
    // Masquée sous 1024 px : sous un fil sans fin, elle serait inaccessible.
    <aside className="hidden lg:block space-y-4">
      {/* CTA */}
      <div
        className="rounded-xl p-5 text-white"
        style={{ background: 'linear-gradient(135deg,#1d4ed8,#7c3aed)' }}
      >
        <h3 className="font-bold text-base mb-1">Rejoignez la discussion</h3>
        <p className="text-sm text-blue-100 mb-4">
          Partagez votre expertise avec la communauté GSM.
        </p>
        <Link
          to={newPostUrl}
          className="inline-flex items-center gap-2 px-4 py-2 bg-white/20 hover:bg-white/30 rounded-lg text-sm font-semibold transition-colors"
        >
          <PenSquare className="w-4 h-4" /> Poster un sujet
        </Link>
      </div>

      {/* Stats */}
      <div
        className="rounded-xl p-5 border"
        style={{
          background: 'rgba(255,255,255,0.03)',
          borderColor: 'rgba(255,255,255,0.08)',
        }}
      >
        <h3 className="text-sm font-semibold text-gray-300 uppercase tracking-wider mb-4">
          Statistiques
        </h3>
        <div className="grid grid-cols-2 gap-3">
          {[
            { label: 'Catégories', value: categories.length, color: '#3b82f6' },
            { label: 'Discussions', value: totalThreads, color: '#8b5cf6' },
            { label: 'Membres', value: '—', color: '#10b981' },
            { label: 'En ligne', value: '—', color: '#f59e0b' },
          ].map(({ label, value, color }) => (
            <div
              key={label}
              className="rounded-lg p-3"
              style={{ background: 'rgba(255,255,255,0.04)' }}
            >
              <span className="block text-lg font-bold" style={{ color }}>
                {value}
              </span>
              <span className="block text-xs text-gray-400">{label}</span>
            </div>
          ))}
        </div>
      </div>

    </aside>
  );
};

// ── Onglets ──────────────────────────────────────────────────────────────────

const Tabs = ({ categories, slug }) => {
  const barRef = useRef(null);

  // Sur téléphone, amène l'onglet actif dans la partie visible de la barre.
  useEffect(() => {
    const bar = barRef.current;
    const tab = bar?.querySelector('[aria-current]');
    if (tab) bar.scrollTo({ left: tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth' });
  }, [slug, categories]);

  const tabs = [
    { key: 'all', name: 'Tout', to: '/forum', active: !slug, count: categories.reduce((s, c) => s + (c.threadCount || 0), 0) },
    ...categories.map(c => ({ key: c._id, name: c.name, to: `/forum/${c.slug}`, active: c.slug === slug, count: c.threadCount || 0 })),
  ];

  return (
    <nav aria-label="Catégories du forum" className="sticky top-[var(--header-h,0px)] z-20 bg-[#070b1a]/95 backdrop-blur border-b border-white/10">
      <div ref={barRef} className="relative max-w-6xl mx-auto px-4 flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map(tab => (
          <Link
            key={tab.key}
            to={tab.to}
            preventScrollReset
            aria-current={tab.active ? 'page' : undefined}
            className={`flex-shrink-0 min-h-[48px] px-4 inline-flex items-center gap-2 border-b-2 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:bg-white/10 ${
              tab.active ? 'border-blue-500 text-white' : 'border-transparent text-gray-400 hover:text-white'
            }`}
          >
            {tab.name}
            <span className={`px-1.5 rounded-full text-xs ${tab.active ? 'bg-blue-500/20 text-blue-300' : 'bg-white/[0.06] text-gray-400'}`}>{tab.count}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
};

// ── Main ──────────────────────────────────────────────────────────────────────

const ForumHomePage = () => {
  const { slug }                        = useParams();
  const { user }                        = useAuth();
  const [categories, setCategories]     = useState([]);
  const [loading, setLoading]           = useState(true);
  const [error, setError]               = useState('');

  useEffect(() => {
    forumService.getCategories()
      .then(res => setCategories(res.data?.data || []))
      .catch(() => setError('Impossible de charger les catégories.'))
      .finally(() => setLoading(false));
  }, []);

  // Changement d'onglet en bas du fil : on remonte juste au début du contenu.
  const contentRef = useRef(null);
  useEffect(() => {
    const content = contentRef.current;
    const stickyHeight = parseFloat(getComputedStyle(content).scrollMarginTop) || 0; // header + onglets
    if (content.getBoundingClientRect().top < stickyHeight) content.scrollIntoView({ behavior: 'instant' });
  }, [slug]);

  const current    = categories.find(c => c.slug === slug);
  const target     = current || categories[0];
  const newPostUrl = target ? `/forum/${target.slug}/new` : '/forum';

  return (
    <div style={{ background: '#070b1a', minHeight: '100vh' }}>

      {/* ── P3 : Community sub-header ── */}
      <div
        className="relative"
        style={{
          background: 'linear-gradient(135deg,#0d1526,#111827,#0d1526)',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        {/* radial glow */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: 'radial-gradient(ellipse 60% 40% at 50% -10%, rgba(59,130,246,0.15), transparent)',
          }}
        />
        <div className="relative max-w-6xl mx-auto px-4 py-10">
          {/* breadcrumb */}
          <p className="text-xs text-gray-500 mb-3">
            GSMFacile.com &rsaquo;{' '}
            <span className="text-gray-300">Community</span>
          </p>

          {/* title */}
          <div className="flex items-center gap-3 mb-2 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-bold text-white">
              GSMFacile Community
            </h1>
            <span
              className="px-2.5 py-0.5 rounded-full text-xs font-semibold"
              style={{
                background: 'rgba(59,130,246,0.15)',
                border: '1px solid rgba(59,130,246,0.3)',
                color: '#93c5fd',
              }}
            >
              Forum professionnel
            </span>
          </div>

          <p className="text-gray-400 text-sm mb-6 max-w-2xl">
            La communauté de référence pour techniciens et revendeurs GSM francophones.
            tutoriels, questions, astuces et bien plus.
          </p>

          {/* stats bar */}
          <div className="flex flex-wrap items-center gap-6">
            {[
              { val: categories.reduce((s, c) => s + (c.threadCount || 0), 0).toLocaleString(), lbl: 'Discussions' },
              { val: '—', lbl: 'Membres' },
              { val: '—', lbl: 'Réponses' },
              { val: '—', lbl: 'Questions résolues', green: true },
            ].map(({ val, lbl, green }) => (
              <div key={lbl} className="flex flex-col">
                <span
                  className="text-xl font-bold"
                  style={{ color: green ? '#10b981' : '#e5e7eb' }}
                >
                  {val}
                </span>
                <span className="text-xs text-gray-500">{lbl}</span>
              </div>
            ))}
            {user && target && (
              <Link
                to={newPostUrl}
                className="ml-auto inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold text-white transition-colors"
                style={{ background: 'linear-gradient(135deg,#2563eb,#7c3aed)' }}
              >
                <PenSquare className="w-4 h-4" /> Poser une question
              </Link>
            )}
          </div>
        </div>
      </div>

      <Tabs categories={categories} slug={slug} />

      {/* ── Content ── */}
      <div ref={contentRef} className="scroll-mt-[calc(var(--header-h,0px)+48px)] min-h-screen max-w-6xl mx-auto px-4 py-8">

        {error && (
          <div
            className="mb-6 p-4 rounded-xl border text-sm"
            style={{
              background: 'rgba(239,68,68,0.1)',
              borderColor: 'rgba(239,68,68,0.3)',
              color: '#f87171',
            }}
          >
            {error}
          </div>
        )}

        {/* P2 : two-col layout */}
        <div className="flex flex-col lg:grid lg:gap-6" style={{ gridTemplateColumns: 'minmax(0,1fr) 320px' }}>

          {/* ── Main column ── */}
          <main className="w-full max-w-2xl mx-auto min-w-0">
            {current?.description && <p className="mb-4 text-sm text-gray-400 break-words">{current.description}</p>}
            {!loading && !error && categories.length === 0 ? (
              <div className="text-center py-16 text-gray-500">
                <MessageSquare className="w-10 h-10 mx-auto mb-3 opacity-30" />
                <p>Aucune catégorie pour l'instant.</p>
              </div>
            ) : (
              <ForumFeed key={slug || 'all'} slug={slug} />
            )}
          </main>

          {/* ── Sidebar ── */}
          <Sidebar categories={categories} newPostUrl={newPostUrl} />
        </div>
      </div>
    </div>
  );
};

export default ForumHomePage;
