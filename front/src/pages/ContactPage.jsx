// src/pages/ContactPage.jsx
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, Phone, MapPin, Send, CheckCircle, AlertCircle, MessageSquare } from 'lucide-react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import BackgroundSignal from '../components/BackgroundSignal';
import api from '../services/api';

const CONTACT_INFO = [
  { icon: MapPin, label: 'Adresse',    value: 'Guinée, Conakry' },
  { icon: Mail,   label: 'Email',      value: 'gsmfacile.contact@gmail.com' },
  { icon: Phone,  label: 'Téléphone',  value: '+224 612 56 37 02' },
];

const inputCls =
  'w-full bg-white border border-slate-300 rounded-xl px-4 py-3 text-slate-900 placeholder-slate-500 ' +
  'focus:outline-none focus:border-cyan-600 transition-all ' +
  'dark:bg-white/[0.04] dark:border-white/[0.07] dark:text-white';
const labelCls = 'block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5';

const ContactPage = () => {
  const [form, setForm]       = useState({ name: '', email: '', subject: '', message: '' });
  const [status, setStatus]   = useState('idle'); // idle | loading | success | error
  const [errorMsg, setErrorMsg] = useState('');

  const handleChange = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatus('loading');
    setErrorMsg('');
    try {
      await api.post('/api/support/contact', form);
      setStatus('success');
      setForm({ name: '', email: '', subject: '', message: '' });
    } catch (err) {
      setErrorMsg(err?.response?.data?.message || 'Une erreur est survenue. Réessayez.');
      setStatus('error');
    }
  };

  return (
    <div className="relative isolate w-full min-h-screen bg-[#070b1a]">
      <BackgroundSignal intensity={1.2} />
      <Header />

      <main className="relative w-full overflow-x-hidden">
        <section className="w-full px-4 sm:px-6 lg:px-12 py-16">
          <div className="mx-auto max-w-6xl">

            {/* ── Header ───────────────────────────────────────── */}
            <div className="text-center mb-12">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/10 text-cyan-700 dark:text-cyan-400 text-xs font-medium border border-cyan-500/20 mb-4">
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Contactez-nous</span>
              </div>
              <h1 className="text-4xl sm:text-5xl font-black text-slate-900 dark:text-white tracking-tight mb-4">
                Une{' '}
                <span className="bg-gradient-to-r from-cyan-400 to-violet-500 bg-clip-text text-transparent">
                  question
                </span>{' '}
                ?
              </h1>
              <p className="text-slate-600 dark:text-slate-400 max-w-xl mx-auto">
                Notre équipe est disponible pour vous aider. Remplissez le formulaire
                et nous vous répondrons dans les plus brefs délais.
              </p>
            </div>

            <div className="grid gap-8 lg:grid-cols-5">

              {/* ── Coordonnées ──────────────────────────────────── */}
              <div className="lg:col-span-2 space-y-4">
                <div className="bg-white shadow-sm backdrop-blur-xl border border-slate-200 dark:bg-white/[0.04] dark:shadow-none dark:border-white/[0.07] rounded-2xl p-6">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-5">Nos coordonnées</h2>
                  <div className="space-y-4">
                    {CONTACT_INFO.map(({ icon: Icon, label, value }) => (
                      <div key={label} className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center flex-shrink-0 mt-0.5">
                          <Icon className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                        </div>
                        <div>
                          <p className="text-xs text-slate-500 mb-0.5">{label}</p>
                          <p className="text-sm text-slate-800 dark:text-slate-200">{value}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white shadow-sm backdrop-blur-xl border border-slate-200 dark:bg-white/[0.04] dark:shadow-none dark:border-white/[0.07] rounded-2xl p-6">
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Pour les demandes de support technique, utilisez le système de
                    tickets dans votre{' '}
                    <Link
                      to="/client/support"
                      className="text-cyan-700 hover:text-cyan-600 dark:text-cyan-400 dark:hover:text-cyan-300 underline underline-offset-2"
                    >
                      espace client
                    </Link>
                    .
                  </p>
                </div>
              </div>

              {/* ── Formulaire ───────────────────────────────────── */}
              <div className="lg:col-span-3">
                <div className="bg-white shadow-sm backdrop-blur-xl border border-slate-200 dark:bg-white/[0.04] dark:shadow-none dark:border-white/[0.07] rounded-2xl p-6 sm:p-8">

                  {status === 'success' ? (
                    <div className="flex flex-col items-center justify-center py-12 text-center">
                      <div className="w-16 h-16 rounded-2xl bg-green-500/10 border border-green-500/20 flex items-center justify-center mb-4">
                        <CheckCircle className="w-8 h-8 text-green-600 dark:text-green-400" />
                      </div>
                      <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-2">Message envoyé !</h3>
                      <p className="text-slate-600 dark:text-slate-400 mb-6">
                        Nous avons bien reçu votre message et vous répondrons dès que possible.
                      </p>
                      <button
                        onClick={() => setStatus('idle')}
                        className="px-6 py-2.5 rounded-xl bg-slate-100 border border-slate-300 text-slate-800 font-medium hover:bg-slate-200 dark:bg-white/[0.07] dark:border-white/20 dark:text-white transition-all"
                      >
                        Envoyer un autre message
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleSubmit} className="space-y-5">
                      <div className="grid gap-5 sm:grid-cols-2">
                        <div>
                          <label className={labelCls}>Nom complet</label>
                          <input
                            type="text" name="name" required minLength={2} maxLength={100}
                            value={form.name} onChange={handleChange}
                            placeholder="Votre nom"
                            className={inputCls}
                          />
                        </div>
                        <div>
                          <label className={labelCls}>Adresse e-mail</label>
                          <input
                            type="email" name="email" required
                            value={form.email} onChange={handleChange}
                            placeholder="votre@email.com"
                            className={inputCls}
                          />
                        </div>
                      </div>

                      <div>
                        <label className={labelCls}>Sujet</label>
                        <input
                          type="text" name="subject" required minLength={3} maxLength={200}
                          value={form.subject} onChange={handleChange}
                          placeholder="De quoi s'agit-il ?"
                          className={inputCls}
                        />
                      </div>

                      <div>
                        <label className={labelCls}>Message</label>
                        <textarea
                          name="message" required minLength={10} maxLength={2000}
                          value={form.message} onChange={handleChange}
                          rows={6}
                          placeholder="Décrivez votre demande..."
                          className={inputCls + ' resize-none'}
                        />
                      </div>

                      {status === 'error' && (
                        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-700 dark:text-red-400 text-sm">
                          <AlertCircle className="w-4 h-4 flex-shrink-0" />
                          {errorMsg}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={status === 'loading'}
                        className="w-full inline-flex items-center justify-center gap-2 px-6 py-4 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 text-white font-bold hover:from-cyan-400 hover:to-violet-500 transition-all duration-300 shadow-[0_0_30px_-5px_rgba(34,211,238,0.4)] hover:shadow-[0_0_40px_-5px_rgba(34,211,238,0.6)] disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {status === 'loading' ? (
                          <>
                            <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                            </svg>
                            Envoi en cours…
                          </>
                        ) : (
                          <>
                            <Send className="w-4 h-4" />
                            Envoyer le message
                          </>
                        )}
                      </button>
                    </form>
                  )}
                </div>
              </div>

            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
};

export default ContactPage;
