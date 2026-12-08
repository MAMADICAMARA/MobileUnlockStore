// src/pages/forum/ForumHomePage.jsx
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquare, Users, Hash, TrendingUp, PenSquare } from 'lucide-react';
import forumService from '../../services/forumService';
import useAuth from '../../hooks/useAuth';

const ICON_MAP = { MessageSquare, Hash, Users };

// ── Sidebar ──────────────────────────────────────────────────────────────────

const Sidebar = ({ categories }) => {
  const totalThreads = categories.reduce((s, c) => s + (c.threadCount || 0), 0);

  return (
    <aside className="space-y-4">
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
          to="/forum"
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

      {/* Catégories rapides */}
      {categories.length > 0 && (
        <div
          className="rounded-xl p-5 border"
          style={{
            background: 'rgba(255,255,255,0.03)',
            borderColor: 'rgba(255,255,255,0.08)',
          }}
        >
          <h3 className="text-sm font-semibold text-gray-300 uppercase tracking-wider mb-3">
            Catégories
          </h3>
          <ul className="space-y-1.5">
            {categories.map(cat => (
              <li key={cat._id}>
                <Link
                  to={`/forum/${cat.slug}`}
                  className="flex items-center justify-between text-sm text-gray-300 hover:text-white transition-colors py-1"
                >
                  <span className="truncate">{cat.name}</span>
                  <span className="text-xs text-gray-500 flex-shrink-0 ml-2">
                    {cat.threadCount ?? 0}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </aside>
  );
};

// ── Main ──────────────────────────────────────────────────────────────────────

const ForumHomePage = () => {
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
            Tutoriels, questions, astuces et bien plus.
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
            {user && (
              <Link
                to={categories[0] ? `/forum/${categories[0].slug}/new` : '/forum'}
                className="ml-auto inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold text-white transition-colors"
                style={{ background: 'linear-gradient(135deg,#2563eb,#7c3aed)' }}
              >
                <PenSquare className="w-4 h-4" /> Poser une question
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* ── Content ── */}
      <div className="max-w-6xl mx-auto px-4 py-8">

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
        <div className="flex flex-col lg:grid lg:gap-6" style={{ gridTemplateColumns: '1fr 320px' }}>

          {/* ── Main column ── */}
          <main>
            {/* Section title */}
            <div className="flex items-center gap-2 mb-4">
              <TrendingUp className="w-4 h-4 text-blue-400" />
              <span className="text-sm font-semibold text-gray-300 uppercase tracking-wider">
                Catégories
              </span>
              <span className="text-xs text-gray-600 font-normal">— Choisissez un sujet</span>
            </div>

            {/* P1 : cat-grid */}
            {loading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {[1,2,3,4,5,6].map(i => (
                  <div
                    key={i}
                    className="h-32 rounded-xl animate-pulse"
                    style={{ background: 'rgba(255,255,255,0.04)' }}
                  />
                ))}
              </div>
            ) : categories.length === 0 ? (
              <div className="text-center py-16 text-gray-500">
                <MessageSquare className="w-10 h-10 mx-auto mb-3 opacity-30" />
                <p>Aucune catégorie pour l'instant.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {categories.map(cat => {
                  const Icon = ICON_MAP[cat.icon] || MessageSquare;
                  return (
                    <Link
                      key={cat._id}
                      to={`/forum/${cat.slug}`}
                      className="group relative rounded-xl p-5 border transition-all duration-200 hover:-translate-y-0.5"
                      style={{
                        background: 'rgba(255,255,255,0.03)',
                        borderColor: 'rgba(255,255,255,0.08)',
                      }}
                      onMouseEnter={e => {
                        e.currentTarget.style.borderColor = 'rgba(59,130,246,0.4)';
                        e.currentTarget.style.background  = 'rgba(255,255,255,0.06)';
                      }}
                      onMouseLeave={e => {
                        e.currentTarget.style.borderColor = 'rgba(255,255,255,0.08)';
                        e.currentTarget.style.background  = 'rgba(255,255,255,0.03)';
                      }}
                    >
                      {/* top accent line on hover */}
                      <div
                        className="absolute top-0 left-0 right-0 h-0.5 rounded-t-xl opacity-0 group-hover:opacity-100 transition-opacity"
                        style={{ background: 'linear-gradient(90deg,#3b82f6,#8b5cf6)' }}
                      />

                      <div
                        className="w-10 h-10 rounded-lg flex items-center justify-center mb-3"
                        style={{ background: 'rgba(59,130,246,0.15)' }}
                      >
                        <Icon className="w-5 h-5 text-blue-400" />
                      </div>

                      <p className="font-semibold text-white mb-1">{cat.name}</p>
                      {cat.description && (
                        <p className="text-xs text-gray-400 leading-relaxed mb-3 line-clamp-2">
                          {cat.description}
                        </p>
                      )}

                      <div className="flex items-center justify-between mt-auto">
                        <span className="text-xs text-gray-500">
                          {cat.threadCount ?? 0} sujet{cat.threadCount !== 1 ? 's' : ''}
                        </span>
                        <span
                          className="text-xs px-2 py-0.5 rounded-full"
                          style={{
                            background: 'rgba(59,130,246,0.1)',
                            color: '#60a5fa',
                          }}
                        >
                          Voir →
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </main>

          {/* ── Sidebar ── */}
          <Sidebar categories={categories} />
        </div>
      </div>
    </div>
  );
};

export default ForumHomePage;
