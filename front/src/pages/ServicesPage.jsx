// src/pages/ServicesPage.jsx
import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Search, Smartphone, Key, X,
  Sparkles, AlertCircle, Server, Wifi
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import Header from '../components/Header';
import Footer from '../components/Footer';
import ServiceCard from '../components/ServiceCard';
import ServiceModal from '../components/ServiceModal';
import serviceService from '../services/serviceService';
import orderService from '../services/orderService';
import { useAuth } from '../context/AuthContext';
import { getServiceField } from '../utils/localizeService';
import { sortByPrice } from '../utils/sortByPrice';

// Commandes qui n'ont pas abouti : elles ne comptent pas dans les habitudes du client.
const FAILED_STATUSES = ['Annulé', 'Remboursé', 'Échoué', 'Rejeté'];

// Les 3 services que le client commande le plus, dans l'ordre ; à égalité, l'ordre de la liste (prix) est gardé.
const mostOrdered = (services, orderCounts) => services
  .filter(s => orderCounts[s._id])
  .sort((a, b) => orderCounts[b._id] - orderCounts[a._id])
  .slice(0, 3);

const ServicesPage = () => {
  const { user, isAuthenticated } = useAuth();
  const navigate  = useNavigate();
  const location  = useLocation();
  const { i18n }  = useTranslation();
  const lang      = i18n.language?.slice(0, 2) || 'fr';

  const [services, setServices]               = useState([]);
  const [loading, setLoading]                 = useState(true);
  const [error, setError]                     = useState('');
  const [filter, setFilter]                   = useState('Tous');
  const [orderCounts, setOrderCounts]         = useState({}); // id du service → nombre de commandes du client
  const [historyReady, setHistoryReady]       = useState(false);
  const [searchTerm, setSearchTerm]           = useState('');
  const [isModalOpen, setIsModalOpen]         = useState(false);
  const [selectedService, setSelectedService] = useState(null);
  const [pageLoaded, setPageLoaded]           = useState(false);

  useEffect(() => { setPageLoaded(true); }, []);

  useEffect(() => {
    const params   = new URLSearchParams(location.search);
    const category = params.get('category')?.toLowerCase();
    const filterFromUrl = {
      imei: 'IMEI',
      server: 'Server',
      rental: 'Rental',
      credit: 'Credit',
    }[category];
    setFilter(filterFromUrl || 'Tous');
  }, [location.search]);

  // Ouvrir automatiquement le modal du service demandé via ?serviceId=
  useEffect(() => {
    if (!services.length) return;
    const id = new URLSearchParams(location.search).get('serviceId');
    if (!id) return;
    const match = services.find((s) => String(s._id) === id || String(s.id) === id);
    if (match) handleServiceClick(match);
  }, [services, location.search]); // eslint-disable-line react-hooks/exhaustive-deps

  const normalizeCategory = (raw = '') => {
    const cat = raw.toString().toLowerCase().trim();
    if (cat === 'credit' || cat === 'licence' || cat === 'license') return 'Credit';
    if (cat === 'remote' || cat === 'rental')                        return 'Rental';
    if (cat === 'imei'   || cat === 'déverrouillage imei')           return 'IMEI';
    if (cat === 'server')                                            return 'Server';
    if (cat === '0' || cat === 'imei_service')   return 'IMEI';
    if (cat === '1' || cat === 'server_service') return 'Server';
    if (cat === '2') return 'Rental';
    return 'Autre';
  };

  useEffect(() => {
    const fetchServices = async () => {
      setLoading(true);
      setError('');
      try {
        const [manualRes, catalogRes] = await Promise.allSettled([
          serviceService.getServices(),
          serviceService.getPublishedCatalog({ lang }),
        ]);

        let manual = [];
        if (manualRes.status === 'fulfilled') {
          const r = manualRes.value;
          if (Array.isArray(r?.data?.data))  manual = r.data.data;
          else if (Array.isArray(r?.data))    manual = r.data;
        }

        let catalog = [];
        if (catalogRes.status === 'fulfilled') {
          const r = catalogRes.value;
          if (Array.isArray(r?.data?.data))   catalog = r.data.data;
          else if (Array.isArray(r?.data))     catalog = r.data;
        }

        // Les deux listes sont indépendantes ; sans aucune des deux, dire pourquoi plutôt que « aucun service ».
        if (manualRes.status === 'rejected' && catalogRes.status === 'rejected') throw catalogRes.reason;
        setServices(sortByPrice([...manual, ...catalog]));
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    fetchServices();
  }, [lang]);

  // Combien de fois le client connecté a commandé chaque service. La liste attend cette réponse pour que les
  // cartes ne bougent pas après coup ; au-delà de 3 s, ou en cas d'erreur, elle s'affiche simplement par prix.
  const clientId = isAuthenticated && user?.role !== 'admin' ? user?.id : null;
  useEffect(() => {
    setOrderCounts({});
    setHistoryReady(!clientId);
    if (!clientId) return undefined;
    let waiting = true;
    const finish = (counts) => {
      if (!waiting) return;
      waiting = false;
      setOrderCounts(counts);
      setHistoryReady(true);
    };
    const timer = setTimeout(() => finish({}), 3000);
    orderService.getMyOrders()
      .then(res => {
        const counts = {};
        (res.data?.data || []).forEach(order => {
          const id = order.catalogItemId?._id || order.serviceId?._id;
          if (id && !FAILED_STATUSES.includes(order.status)) counts[id] = (counts[id] || 0) + 1;
        });
        finish(counts);
      })
      .catch(() => finish({}));
    return () => { waiting = false; clearTimeout(timer); };
  }, [clientId]);

  const usualServices = useMemo(() => mostOrdered(services, orderCounts), [services, orderCounts]);

  const servicesByCategory = useMemo(() => {
    if (!Array.isArray(services)) return {};
    const grouped = {};
    services.forEach(service => {
      if (usualServices.includes(service)) return; // déjà affiché en tête de page
      const normalized = normalizeCategory(service.category || service.type || '');
      if (!grouped[normalized]) grouped[normalized] = [];
      grouped[normalized].push(service);
    });
    return grouped;
  }, [services, usualServices]);

  const filteredServices = useMemo(() => {
    if (!Array.isArray(services)) return [];
    const found = services
      .filter(service => {
        if (filter === 'Tous') return true;
        return normalizeCategory(service.category || service.type || '') === filter;
      })
      .filter(service =>
        getServiceField(service, 'name', lang).toLowerCase().includes(searchTerm.toLowerCase())
      );
    const usual = mostOrdered(found, orderCounts);
    return [...usual, ...found.filter(service => !usual.includes(service))];
  }, [services, orderCounts, filter, searchTerm, lang]);

  const handleServiceClick = (service) => {
    if (!isAuthenticated || !user) {
      // Après connexion, la fenêtre de commande de ce service se rouvre.
      navigate('/login', { state: { from: `/services?serviceId=${service._id}` } });
      return;
    }
    if (user?.role === 'admin') {
      alert('Un administrateur ne peut pas passer de commande.');
      return;
    }
    setSelectedService(service);
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setSelectedService(null);
  };

  const categories = [
    { id: 'IMEI',   label: 'Services IMEI',    icon: Smartphone, color: 'from-cyan-500 to-blue-500',     description: 'Déblocage et vérification par IMEI' },
    { id: 'Server', label: 'Services Serveur',  icon: Server,     color: 'from-orange-500 to-amber-500',  description: "Activation de compte logiciel" },
    { id: 'Rental', label: 'Location & Remote', icon: Wifi,       color: 'from-violet-500 to-purple-500', description: 'Services de location' },
    { id: 'Credit', label: 'Crédits',           icon: Key,        color: 'from-emerald-500 to-green-400', description: 'Recharge de crédits logiciels' },
  ];

  // Onglet « Tous » : la location d'abord (petits prix d'appel), puis les autres catégories.
  const displayOrder = [...categories].sort((a, b) => (b.id === 'Rental') - (a.id === 'Rental'));

  const filterTabs = [
    { id: 'Tous', label: 'Tous', icon: Sparkles, color: 'from-cyan-500 to-violet-600' },
    ...categories,
  ];

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />

      <main className={`w-full px-4 sm:px-6 lg:px-8 py-12 transition-opacity duration-700 ${pageLoaded ? 'opacity-100' : 'opacity-0'}`}>

        {/* En-tête */}
        <div className="text-center mb-12">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/5 border border-white/10 mb-4">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            <span className="text-sm font-medium text-cyan-400">
              {filteredServices.length} services disponibles
            </span>
          </div>
          <h1 className="text-5xl md:text-6xl font-bold mb-4">
            <span className="bg-gradient-to-r from-cyan-400 to-violet-400 text-transparent bg-clip-text">
              Nos Services
            </span>
          </h1>
          <p className="text-lg text-slate-400 max-w-3xl mx-auto">
            Découvrez notre gamme complète de services. Cliquez sur un service pour plus de détails.
          </p>

          {!isAuthenticated && (
            <div className="mt-4 inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
              <AlertCircle className="w-4 h-4 text-amber-400" />
              <span className="text-sm text-amber-300">
                <button
                  onClick={() => navigate('/login', { state: { from: location.pathname } })}
                  className="font-semibold underline hover:text-amber-100 transition-colors"
                >
                  Connectez-vous
                </button>
                {' '}pour commander un service
              </span>
            </div>
          )}
        </div>

        {/* Barre de recherche + filtres */}
        <div className="mb-8">
          <div className="relative max-w-2xl mx-auto mb-5">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 w-5 h-5 pointer-events-none" />
            <input
              type="text"
              placeholder="Rechercher un service par nom..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-12 pr-10 py-4 bg-white/5 border border-white/10 rounded-2xl text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/20 transition-all"
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white transition-colors">
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          <div className="overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0">
            <div className="flex gap-2 w-max sm:w-auto sm:flex-wrap sm:justify-center">
              {filterTabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => {
                    setFilter(tab.id);
                    const params = new URLSearchParams(location.search);
                    const urlCategory = {
                      IMEI: 'imei',
                      Server: 'server',
                      Rental: 'rental',
                      Credit: 'credit',
                    }[tab.id];
                    if (urlCategory) params.set('category', urlCategory);
                    else params.delete('category');
                    params.delete('serviceId'); // sinon la fenêtre de commande se rouvrirait
                    navigate(
                      { pathname: '/services', search: params.toString() ? `?${params.toString()}` : '' },
                      { replace: true }
                    );
                  }}
                  className={`flex-shrink-0 px-4 py-2.5 rounded-xl font-medium text-sm transition-all duration-300 flex items-center gap-1.5 ${
                    filter === tab.id
                      ? `bg-gradient-to-r ${tab.color} text-white shadow-[0_0_15px_-3px_rgba(34,211,238,0.4)]`
                      : 'text-slate-400 hover:text-white hover:bg-white/10 border border-white/5'
                  }`}
                >
                  <tab.icon className="w-4 h-4" />
                  <span className="whitespace-nowrap">{tab.label}</span>
                </button>
              ))}
            </div>
          </div>

          {searchTerm && (
            <div className="text-center mt-4 text-slate-400 text-sm">
              {filteredServices.length} résultat(s) pour &ldquo;{searchTerm}&rdquo;
            </div>
          )}
        </div>

        {/* Chargement */}
        {(loading || !historyReady) && (
          <div className="flex flex-col items-center justify-center py-20">
            <div className="relative">
              <div className="w-16 h-16 border-2 border-white/5 border-t-cyan-500 rounded-full animate-spin" />
              <div className="absolute inset-0 flex items-center justify-center">
                <Sparkles className="w-6 h-6 text-cyan-400" />
              </div>
            </div>
            <p className="mt-4 text-slate-400 text-sm">Chargement des services...</p>
          </div>
        )}

        {/* Erreur */}
        {error && (
          <div className="mb-8 p-4 rounded-xl bg-red-500/10 border border-red-500/20 flex items-center gap-3">
            <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0" />
            <p className="text-red-300 text-sm">{error}</p>
          </div>
        )}

        {/* Liste des services */}
        {!loading && historyReady && !error && (
          <div className="space-y-12">
            {filter === 'Tous' && !searchTerm && usualServices.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {usualServices.map(service => (
                  <ServiceCard key={service._id} service={service} onClick={() => handleServiceClick(service)} />
                ))}
              </div>
            )}
            {filter === 'Tous' && !searchTerm ? (
              displayOrder.map((category) => {
                const categoryServices = servicesByCategory[category.id] || [];
                if (categoryServices.length === 0) return null;

                return (
                  <div key={category.id}>
                    {/* Category header */}
                    <div className="flex items-center gap-3 mb-6">
                      <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${category.color} flex items-center justify-center shadow-lg`}>
                        <category.icon className="w-5 h-5 text-white" />
                      </div>
                      <div>
                        <h2 className="text-xl font-bold text-white">{category.label}</h2>
                        <p className="text-sm text-slate-400">
                          {category.description} · {categoryServices.length} service{categoryServices.length > 1 ? 's' : ''}
                        </p>
                      </div>
                      <div className="flex-1 h-px bg-white/5 ml-2" />
                    </div>

                    {(() => {
                      // Services déjà triés par prix : les groupes (et le bloc sans groupe) sortent donc
                      // dans l'ordre de leur service le moins cher.
                      const blocks = new Map();
                      categoryServices.forEach(s => {
                        const groupName = s.publishedGroup || '';
                        if (!blocks.has(groupName)) blocks.set(groupName, []);
                        blocks.get(groupName).push(s);
                      });
                      return (
                        <div className="space-y-6">
                          {[...blocks].map(([groupName, groupServices]) => groupName === '' ? (
                            <div key="sans-groupe" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                              {groupServices.map(service => (
                                <ServiceCard key={service._id} service={service} onClick={() => handleServiceClick(service)} />
                              ))}
                            </div>
                          ) : (
                            <div key={groupName} className="border border-white/10 rounded-2xl overflow-hidden">
                              <div className="flex items-center gap-2 px-4 py-2.5 bg-white/5 border-b border-white/10">
                                <div className={`w-2 h-2 rounded-full bg-gradient-to-r ${category.color}`} />
                                <span className="text-sm font-semibold text-white">{groupName}</span>
                                <span className="text-xs text-slate-500 ml-auto">{groupServices.length} service{groupServices.length > 1 ? 's' : ''}</span>
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 p-4">
                                {groupServices.map(service => (
                                  <ServiceCard key={service._id} service={service} onClick={() => handleServiceClick(service)} />
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                );
              })
            ) : (
              <div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {filteredServices.map((service) => (
                    <ServiceCard
                      key={service._id}
                      service={service}
                      onClick={() => handleServiceClick(service)}
                    />
                  ))}
                </div>

                {filteredServices.length === 0 && (
                  <div className="text-center py-16">
                    <div className="w-16 h-16 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mx-auto mb-4">
                      <AlertCircle className="w-7 h-7 text-slate-500" />
                    </div>
                    <p className="text-slate-400">Aucun service trouvé dans cette catégorie.</p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {isModalOpen && selectedService && (
          <ServiceModal
            isOpen={isModalOpen}
            service={selectedService}
            onClose={handleCloseModal}
          />
        )}

      </main>

      <Footer />
    </div>
  );
};

export default ServicesPage;
