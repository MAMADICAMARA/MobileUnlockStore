
import { useState, useEffect } from 'react';
import LoadingScreen from './components/LoadingScreen';
import { Route, Routes, Navigate, useLocation } from 'react-router-dom';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import HomePage from './pages/HomePage';
import ServicesPage from './pages/ServicesPage';
import ServiceCategoryPage from './pages/ServiceCategoryPage'; // Page pour une catégorie spécifique
import FAQPage from './pages/FAQPage';
import ContactPage from './pages/ContactPage';
import LoginPage from './pages/auth/LoginPage';
import RegisterPage from './pages/auth/RegisterPage';
import ResetPasswordPage from './pages/auth/ResetPasswordPage';
import AdminLayout from "./components/layout/AdminLayout";
import ClientLayout from "./components/layout/ClientLayout";
import AdminDashboardPage from "./pages/admin/AdminDashboardPage";
import AdminRechargeUserPage from "./pages/admin/AdminRechargeUserPage";
import DashboardPage from "./pages/client/DashboardPage";
import PublicLayout from "./components/layout/PublicLayout";
import AdminRefundPage from './pages/admin/AdminRefundPage'; // ou le bon chemin vers ton composant
// Importation des pages de l'espace employé
import EmployeeDashboardPage from './pages/employee/EmployeeDashboardPage';
import MaintenancePage from './pages/MaintenancePage';
import { SystemProvider } from './context/SystemContext';

// Import des pages du client
import OrdersPage from './pages/client/OrdersPage';
import LicensesPage from './pages/client/LicensesPage';
import SupportPage from './pages/client/SupportPage';
import AddFundsPage from './pages/client/AddFundsPage';
import ProfilePage from './pages/client/ProfilePage';
import TicketsPage from './pages/client/TicketsPage';
import TicketPage from './pages/client/TicketPage';
import OrderHistoryPage from './pages/client/OrderHistoryPage'; // Nouvelle page d'historique
import OrderDetailPage from './pages/client/OrderDetailPage'; // Page de détail de commande
import PaymentsHistoryPage from './pages/client/PaymentsHistoryPage'; // Historique des paiements
// Importation des pages de l'espace admin
import AdminServicesPage from './pages/admin/AdminServicesPage';
import AdminOrdersPage from './pages/admin/AdminOrdersPage';
import AdminUsersPage from './pages/admin/AdminUsersPage';
import AdminLicensesPage from './pages/admin/AdminLicensesPage';
import AdminContentPage from './pages/admin/AdminContentPage';
import AdminSupportPage from './pages/admin/AdminSupportPage';
import AdminAdminsPage from './pages/admin/AdminAdminsPage';
import AdminChangeRolePage from './pages/admin/AdminChangeRolePage';
import AdminSearchOrderPage from './pages/admin/AdminSearchOrderPage';
import AdminEmployeesPage from './pages/admin/AdminEmployeesPage';
import AdminOrderDetailsPage from './pages/admin/AdminOrderDetailsPage'; // Page de détail d'une commande admin
import Providers from './pages/admin/Providers';
import ProviderForm from './pages/admin/ProviderForm';
import ProviderCatalogPage from './pages/admin/ProviderCatalogPage';
import ProviderServiceMapping from './pages/admin/ProviderServiceMapping';
import ProviderDashboard from './pages/admin/ProviderDashboard';
import PaymentProvidersPage from './pages/admin/PaymentProvidersPage';
import ActivityPage from './pages/client/ActivityPage';
import NotificationsPage from './pages/client/NotificationsPage';
import ForumHomePage from './pages/forum/ForumHomePage';
import ForumThreadPage from './pages/forum/ForumThreadPage';
import ForumNewThreadPage from './pages/forum/ForumNewThreadPage';
import AdminForumPage from './pages/admin/AdminForumPage';
import TutorialsPage from './pages/TutorialsPage';
import AdminTutorialsPage from './pages/admin/AdminTutorialsPage';
import AdminAnnouncementsPage from './pages/admin/AdminAnnouncementsPage';
import ForumGate from './components/ForumGate';
import SectionGate from './components/SectionGate';
import AdminActivityPage from './pages/admin/AdminActivityPage';
import AdminAnalyticsPage from './pages/admin/AdminAnalyticsPage';
import AdminRecapPage from './pages/admin/AdminRecapPage';
import AdminFinanceSettingsPage from './pages/admin/AdminFinanceSettingsPage';
import AdminSecuritySettingsPage from './pages/admin/AdminSecuritySettingsPage';
import AdminProfilePage from './pages/admin/AdminProfilePage';
import AdminSystemLogsPage from './pages/admin/AdminSystemLogsPage';
import PaymentProviderConfig from './pages/admin/PaymentProviderConfig';
import PaymentTransactionsPage from './pages/admin/PaymentTransactionsPage';
import PaymentSuccessPage from './pages/payment/PaymentSuccessPage';
import PaymentFailedPage from './pages/payment/PaymentFailedPage';
import { NotificationProvider } from './context/NotificationContext';
import { OrderTrackingProvider } from './context/OrderTrackingContext';
import OrderProgressModal from './components/OrderProgressModal';
import AnnouncementModal from './components/announcements/AnnouncementModal';
import OrderProgressBubble from './components/OrderProgressBubble';
import { useAuth } from "./context/AuthContext";
import OfflineBlocker from './components/OfflineBlocker'; // 👈 Import de notre bloqueur plein écran
import LanguageSync from './components/LanguageSync';
import NotFoundPage from './pages/NotFoundPage';

function ProtectedRoute({ children, role }) {
  const { user, isAuthenticated, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!isAuthenticated) return <Navigate to="/login" />;
  
  // Redirection basée sur le rôle
  if (role && user.role !== role) {
    if (user.role === 'utilisateur-employer') {
      return <Navigate to="/employee/dashboard" replace />;
    } else if (user.role === 'client') {
      return <Navigate to="/client/dashboard" replace />;
    } else if (user.role === 'admin') {
      return <Navigate to="/admin/dashboard" replace />;
    }
    return <Navigate to="/" replace />;
  }
  
  return children;
}

// Anciennes adresses (e-mails déjà envoyés, favoris) : même page, en gardant les paramètres.
const MOVED = {
  '/auth/login': '/login',
  '/orders': '/client/orders',
  '/support': '/client/support',
  '/client/recharge': '/client/add-funds',
  '/client/tickets/new': '/client/support',
  '/client/balance-history': '/client/payments-history',
  '/client/payment-return': '/payment/success',
  '/admin/payments': '/admin/payment-transactions',
};
const Moved = ({ to }) => <Navigate to={`${to}${useLocation().search}`} replace />;

function App() {
  // ── GESTION DE LA CONNEXION INTERNET ───────────────────────────────────
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);
  // ───────────────────────────────────────────────────────────────────────

  return (
    <OrderTrackingProvider>
    <NotificationProvider>
      <SystemProvider>
        <LanguageSync />
        <ToastContainer position="top-right" autoClose={3000} />
        <OrderProgressModal />
        <AnnouncementModal />
        <OrderProgressBubble />
        {/* Par-dessus la page : une coupure ne doit pas effacer un formulaire en cours */}
        {!isOnline && <OfflineBlocker />}
      <Routes>
        {/* Routes publiques */}
        <Route element={<PublicLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/services" element={<ServicesPage />} />
          <Route path="/services/:category" element={<ServiceCategoryPage />} /> {/* Page de catégorie */}
          <Route path="/faq" element={<FAQPage />} />
          <Route element={<SectionGate flag="tutorialsEnabled" />}>
            <Route path="/tutorials" element={<TutorialsPage />} />
          </Route>
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/maintenance" element={<MaintenancePage />} />
          <Route path="/forgot-password" element={<ResetPasswordPage key="ask" />} />
          <Route path="/reset-password" element={<ResetPasswordPage key="choose" withToken />} />
          {/* Forum — public (lecture), auth requise pour poster */}
          {/* Forum public — accessible uniquement si activé (SystemSettings.forumEnabled) */}
          <Route element={<ForumGate />}>
            {/* /forum = onglet « Tout », /forum/:slug = onglet d'une catégorie */}
            <Route path="/forum/:slug?" element={<ForumHomePage />} />
            <Route path="/forum/:slug/new" element={<ForumNewThreadPage />} />
            <Route path="/forum/thread/:id" element={<ForumThreadPage />} />
          </Route>
        </Route>

        {/* Routes protégées pour l'espace employé */}
        <Route path="/employee" element={
          <ProtectedRoute role="utilisateur-employer">
            <ClientLayout />
          </ProtectedRoute>
        }>
          <Route index element={<EmployeeDashboardPage />} />
          <Route path="dashboard" element={<EmployeeDashboardPage />} />
          <Route path="orders" element={<OrdersPage />} />
          <Route path="orders-history" element={<OrderHistoryPage />} /> {/* Historique emp des commandes */}
          <Route path="orders/:orderId" element={<OrderDetailPage />} /> {/* Détail d'une commande employé */}
          <Route path="payments-history" element={<PaymentsHistoryPage />} />
          <Route path="licenses" element={<LicensesPage />} />
          <Route path="tickets" element={<TicketsPage />} />
          <Route path="tickets/:ticketId" element={<TicketPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="support" element={<SupportPage />} />
          <Route path="add-funds" element={<AddFundsPage />} />
          <Route path="activity" element={<ActivityPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
        </Route>

        {/* Routes protégées pour l'espace client */}
        <Route path="/client" element={
          <ProtectedRoute role="client">
            <ClientLayout />
          </ProtectedRoute>
        }>
          <Route index element={<DashboardPage />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="orders" element={<OrderHistoryPage />} /> {/* Historique des commandes (nouveau) */}
          <Route path="orders/:orderId" element={<OrderDetailPage />} /> {/* Détail d'une commande */}
          <Route path="orders-history" element={<OrderHistoryPage />} /> {/* Alias pour compatibilité */}
          <Route path="payments-history" element={<PaymentsHistoryPage />} /> {/* Historique des paiements */}
          <Route path="services/:category" element={<ServiceCategoryPage />} />
          <Route path="licenses" element={<LicensesPage />} />
          <Route path="support" element={<SupportPage />} />
          <Route path="add-funds" element={<AddFundsPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="tickets" element={<TicketsPage />} />
          <Route path="tickets/:ticketId" element={<TicketPage />} />
          <Route path="activity" element={<ActivityPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
        </Route>

        {/* Routes protégées pour l'espace admin */}
        <Route path="/admin" element={
          <ProtectedRoute role="admin">
            <AdminLayout />
          </ProtectedRoute>
        }>
          <Route index element={<AdminDashboardPage />} />
          <Route path="dashboard" element={<AdminDashboardPage />} />
          <Route path="services" element={<AdminServicesPage />} />
          <Route path="services/:category" element={<ServiceCategoryPage />} />
          <Route path="orders" element={<AdminOrdersPage />} />
          <Route path="orders/:orderId" element={<AdminOrderDetailsPage />} />
          <Route path="search-order" element={<AdminSearchOrderPage />} />
          <Route path="users" element={<AdminUsersPage />} />
          <Route path="licenses" element={<AdminLicensesPage />} />
          <Route path="content" element={<AdminContentPage />} />
          <Route path="tutorials" element={<AdminTutorialsPage />} />
          <Route path="announcements" element={<AdminAnnouncementsPage />} />
          <Route path="support" element={<AdminSupportPage />} />
          <Route path="admins" element={<AdminAdminsPage />} />
          <Route path="recharge" element={<AdminRechargeUserPage />} />
          <Route path="change-role" element={<AdminChangeRolePage />} />
          <Route path="employees" element={<AdminEmployeesPage />} />
          <Route path="/admin/refund" element={<AdminRefundPage />} />
          <Route path="providers" element={<Providers />} />
          <Route path="providers/new" element={<ProviderForm />} />
          <Route path="providers/:id/edit" element={<ProviderForm />} />
          <Route path="providers/:id/catalog" element={<ProviderCatalogPage />} />
          <Route path="providers-mapping" element={<ProviderServiceMapping />} />
          <Route path="providers-dashboard" element={<ProviderDashboard />} />
          <Route path="payment-providers" element={<PaymentProvidersPage />} />
          <Route path="payment-providers/:id" element={<PaymentProviderConfig />} />
          <Route path="payment-transactions" element={<PaymentTransactionsPage />} />
          <Route path="activity" element={<AdminActivityPage />} />
          <Route path="system-logs" element={<AdminSystemLogsPage />} />
          <Route path="forum" element={<AdminForumPage />} />
          <Route path="notifications" element={<NotificationsPage isAdmin />} />
          <Route path="analytics" element={<AdminAnalyticsPage />} />
          <Route path="recapitulatif" element={<AdminRecapPage />} />
          <Route path="parametres-financiers" element={<AdminFinanceSettingsPage />} />
          <Route path="securite-comptes" element={<AdminSecuritySettingsPage />} />
          <Route path="profile" element={<AdminProfilePage />} />
        </Route>

        {/* Pages de retour de paiement — accessibles à tout utilisateur connecté,
            quel que soit son rôle (le provider redirige ici après paiement) */}
        <Route path="/payment/success" element={<PaymentSuccessPage />} />
        <Route path="/payment/cancel" element={<PaymentFailedPage />} />

        {Object.entries(MOVED).map(([from, to]) => <Route key={from} path={from} element={<Moved to={to} />} />)}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      </SystemProvider>
    </NotificationProvider>
    </OrderTrackingProvider>
  );
}

export default App;
