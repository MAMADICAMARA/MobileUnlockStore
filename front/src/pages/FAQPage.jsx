// src/pages/FAQPage.jsx
import { useState, useEffect } from 'react';
import { ChevronDown, HelpCircle, MessageSquare } from 'lucide-react';
import { Link } from 'react-router-dom';
import Header from '../components/Header';
import Footer from '../components/Footer';
import BackgroundSignal from '../components/BackgroundSignal';
import faqService from '../services/faqService';

/* ── Accordéon ──────────────────────────────────────────────────── */
const FaqItem = ({ item, isOpen, onToggle }) => (
  <div className="border-b border-white/5 last:border-0">
    <button
      onClick={onToggle}
      className="w-full text-left py-5 px-6 flex justify-between items-center gap-4 group"
    >
      <span className="text-base font-semibold text-white group-hover:text-cyan-300 transition-colors leading-snug">
        {item.question}
      </span>
      <ChevronDown
        className={`w-5 h-5 text-slate-400 flex-shrink-0 transition-transform duration-300 ${
          isOpen ? 'rotate-180 text-cyan-400' : ''
        }`}
      />
    </button>
    <div
      className={`overflow-hidden transition-all duration-300 ease-in-out ${
        isOpen ? 'max-h-[600px] opacity-100' : 'max-h-0 opacity-0'
      }`}
    >
      <div className="px-6 pb-5">
        <p className="text-slate-400 leading-relaxed">{item.answer}</p>
      </div>
    </div>
  </div>
);

/* ── Skeleton ────────────────────────────────────────────────────── */
const Skeleton = () => (
  <div className="bg-white/5 backdrop-blur-xl border border-white/10 rounded-2xl divide-y divide-white/5">
    {[...Array(5)].map((_, i) => (
      <div key={i} className="py-5 px-6 flex justify-between items-center">
        <div className="h-4 bg-white/10 rounded animate-pulse" style={{ width: `${55 + i * 7}%` }} />
        <div className="w-5 h-5 bg-white/10 rounded animate-pulse flex-shrink-0 ml-4" />
      </div>
    ))}
  </div>
);

/* ── Page ────────────────────────────────────────────────────────── */
const FAQPage = () => {
  const [faqs, setFaqs]               = useState([]);
  const [loading, setLoading]         = useState(true);
  const [openIdx, setOpenIdx]         = useState(null);
  const [categories, setCategories]   = useState([]);
  const [activeCategory, setActiveCategory] = useState('all');

  useEffect(() => {
    faqService.getAll()
      .then((res) => {
        const data = res?.data?.data || [];
        setFaqs(data);
        const cats = [...new Set(data.map((f) => f.category).filter(Boolean))];
        setCategories(cats);
      })
      .catch(() => setFaqs([]))
      .finally(() => setLoading(false));
  }, []);

  const filtered = activeCategory === 'all'
    ? faqs
    : faqs.filter((f) => f.category === activeCategory);

  const toggle = (i) => setOpenIdx(openIdx === i ? null : i);

  return (
    <div className="relative isolate w-full min-h-screen bg-[#070b1a]">
      <BackgroundSignal intensity={1.2} />
      <Header />

      <main className="w-full overflow-x-hidden">
        <section className="w-full px-4 sm:px-6 lg:px-12 py-16">
          <div className="mx-auto max-w-3xl">

            {/* ── Header ───────────────────────────────────────── */}
            <div className="text-center mb-10">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-violet-500/10 text-violet-400 text-xs font-medium border border-violet-500/20 mb-4">
                <HelpCircle className="w-3.5 h-3.5" />
                <span>FAQ</span>
              </div>
              <h1 className="text-4xl sm:text-5xl font-black text-white tracking-tight mb-4">
                Questions{' '}
                <span className="bg-gradient-to-r from-violet-400 to-cyan-400 bg-clip-text text-transparent">
                  fréquentes
                </span>
              </h1>
              <p className="text-slate-400">
                Retrouvez les réponses aux questions les plus courantes sur nos services.
              </p>
            </div>

            {/* ── Filtre catégories ─────────────────────────────── */}
            {!loading && categories.length > 1 && (
              <div className="flex flex-wrap gap-2 justify-center mb-8">
                {['all', ...categories].map((cat) => (
                  <button
                    key={cat}
                    onClick={() => { setActiveCategory(cat); setOpenIdx(null); }}
                    className={`px-4 py-1.5 rounded-full text-sm font-medium transition-all border capitalize ${
                      activeCategory === cat
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                        : 'bg-white/5 text-slate-400 border-white/10 hover:bg-white/8 hover:text-slate-200'
                    }`}
                  >
                    {cat === 'all' ? 'Toutes' : cat}
                  </button>
                ))}
              </div>
            )}

            {/* ── Liste ────────────────────────────────────────── */}
            {loading ? (
              <Skeleton />
            ) : filtered.length === 0 ? (
              <div className="bg-white/5 backdrop-blur-xl border border-white/10 rounded-2xl p-10 text-center">
                <HelpCircle className="w-10 h-10 text-slate-600 mx-auto mb-3" />
                <p className="text-slate-400">Aucune question disponible pour le moment.</p>
              </div>
            ) : (
              <div className="bg-white/5 backdrop-blur-xl border border-white/10 rounded-2xl">
                {filtered.map((item, i) => (
                  <FaqItem
                    key={item._id}
                    item={item}
                    isOpen={openIdx === i}
                    onToggle={() => toggle(i)}
                  />
                ))}
              </div>
            )}

            {/* ── CTA contact ──────────────────────────────────── */}
            <div className="mt-10 bg-white/5 backdrop-blur-xl border border-white/10 rounded-2xl p-6 text-center">
              <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center mx-auto mb-3">
                <MessageSquare className="w-6 h-6 text-cyan-400" />
              </div>
              <h3 className="text-white font-bold mb-2">Vous n'avez pas trouvé votre réponse ?</h3>
              <p className="text-slate-400 text-sm mb-4">Notre équipe est là pour vous aider.</p>
              <Link
                to="/contact"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 text-white font-bold hover:from-cyan-400 hover:to-violet-500 transition-all duration-300 shadow-[0_0_20px_-5px_rgba(34,211,238,0.4)]"
              >
                Contacter le support
              </Link>
            </div>

          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
};

export default FAQPage;
