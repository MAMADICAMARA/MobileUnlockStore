// src/pages/admin/AdminUsersPage.jsx
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Eye, User, Mail, Calendar, CreditCard, Shield, Hash, XCircle, Lock, Unlock, Wrench, ChevronLeft, ChevronRight, Activity } from 'lucide-react';
import adminService from '../../services/adminService';
import { orderStatus } from '../../utils/orderStatus';
import { amountOf } from '../../utils/orderDecision';

const formatDate = (d) => d
  ? new Date(d).toLocaleDateString('fr-FR', { day:'2-digit', month:'2-digit', year:'numeric' })
  : 'N/A';

const formatCurrency = (amount) =>
  new Intl.NumberFormat('fr-FR').format(amount || 0) + ' FG';

const ROLE_LABELS = {
  admin:                { label: 'Admin',  color: 'bg-red-100 text-red-700' },
  client:               { label: 'Client', color: 'bg-blue-100 text-blue-700' },
  Client:               { label: 'Client', color: 'bg-blue-100 text-blue-700' },
  'utilisateur-employer': { label: 'Employé', color: 'bg-purple-100 text-purple-700' },
};

const roleConfig = (role) => ROLE_LABELS[role] || { label: role || 'N/A', color: 'bg-gray-100 text-gray-700' };

const AdminUsersPage = () => {
  const navigate = useNavigate();
  const [users, setUsers]               = useState([]);
  const [loading, setLoading]           = useState(true);
  const [error, setError]               = useState('');
  const [searchTerm, setSearchTerm]     = useState('');
  const [search, setSearch]             = useState(''); // envoyé au serveur, une fois la saisie terminée
  const [selectedUser, setSelectedUser] = useState(null);
  const [userOrders, setUserOrders]     = useState({ list: [], loading: false, error: '' });
  const [page, setPage]                 = useState(1);
  const [pagination, setPagination]     = useState({ total: 0, pages: 1, limit: 20 });

  // Utilisateurs paginés côté serveur
  useEffect(() => {
    const fetchUsers = async () => {
      setLoading(true);
      setError('');
      try {
        const usersRes = await adminService.getAllUsers({ page, limit: 20, ...(search ? { search } : {}) });
        const usersData = usersRes.data?.data || usersRes.data || [];
        setUsers(usersData);
        if (usersRes.data?.pagination) setPagination(usersRes.data.pagination);
      } catch (error) {
        setUsers([]);
        setError(error.message);
      } finally {
        setLoading(false);
      }
    };
    fetchUsers();
  }, [page, search]);

  // La recherche porte sur tous les comptes : elle est faite par le serveur.
  useEffect(() => {
    const timer = setTimeout(() => { setPage(1); setSearch(searchTerm.trim()); }, 350);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const goToPage = (p) => {
    if (p < 1 || p > pagination.pages || p === page) return;
    setPage(p);
  };

  const handleViewDetails = async (user) => {
    setSelectedUser(user);
    setUserOrders({ list: [], loading: true, error: '' });
    try {
      const { data } = await adminService.getAllOrders({ userId: user._id, limit: 50 });
      setUserOrders({ list: data.data, loading: false, error: '' });
    } catch (err) {
      setUserOrders({ list: [], loading: false, error: err.message });
    }
  };

  // ─── Bloquer / Débloquer ──────────────────────────────────────────────────
  const handleToggleBlock = async (userId, e) => {
    e.stopPropagation();
    if (!window.confirm('Confirmer le changement de statut de ce compte ?')) return;
    try {
      const res = await adminService.toggleUserBlock(userId);
      const isActive = res.data.isActive;
      setUsers(prev => prev.map(u => u._id === userId ? { ...u, isActive } : u));
      if (selectedUser?._id === userId) setSelectedUser(prev => ({ ...prev, isActive }));
    } catch (err) {
      alert(err.message);
    }
  };

  // ─── Accès maintenance ───────────────────────────────────────────────────
  const handleToggleMaintenanceAccess = async (userId, e) => {
    e.stopPropagation();
    try {
      const res = await adminService.toggleMaintenanceAccess(userId);
      const isMaintenanceAllowed = res.data.isMaintenanceAllowed;
      setUsers(prev => prev.map(u => u._id === userId ? { ...u, isMaintenanceAllowed } : u));
      if (selectedUser?._id === userId) setSelectedUser(prev => ({ ...prev, isMaintenanceAllowed }));
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">

      {/* En-tête */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-bold text-white">Gestion des Clients</h1>
        <span className="text-sm text-gray-400">{pagination.total} utilisateur(s)</span>
      </div>

      {/* Recherche */}
      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <input type="text" placeholder="Rechercher par nom ou email..."
          value={searchTerm} onChange={e => setSearchTerm(e.target.value)}
          className="w-full pl-10 pr-4 py-2.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm" />
      </div>

      {/* Tableau */}
      <div className="bg-white shadow-md rounded-xl overflow-hidden border border-gray-100">
        {loading ? (
          <div className="p-12 text-center text-gray-500">Chargement...</div>
        ) : error ? (
          <div role="alert" className="p-12 text-center text-red-600">{error}</div>
        ) : users.length === 0 ? (
          <div className="p-12 text-center text-gray-500">Aucun utilisateur trouvé.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  {['Utilisateur', 'Email', 'Rôle', '2FA', 'Solde', 'Commandes', 'Inscription', 'Actions'].map(h => (
                    <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {users.map(user => {
                  const rc = roleConfig(user.role);
                  const isAdmin = (user.role || '').toLowerCase() === 'admin';
                  return (
                    <tr key={user._id} className="hover:bg-gray-50 transition">
                      {/* Nom */}
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-full bg-gradient-to-br from-blue-500 to-purple-500 flex items-center justify-center flex-shrink-0">
                            <span className="text-white text-sm font-bold">{user.name?.charAt(0)?.toUpperCase() || '?'}</span>
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium text-gray-900 truncate">{user.name}</p>
                            {user.isMaintenanceAllowed && (
                              <span className="inline-flex items-center gap-1 text-xs text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded-full">
                                <Wrench className="w-3 h-3" /> Maintenance
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      {/* Email */}
                      <td className="px-4 py-4 text-sm text-gray-600 max-w-[160px] truncate">{user.email}</td>
                      {/* Rôle */}
                      <td className="px-4 py-4">
                        <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${rc.color}`}>{rc.label}</span>
                      </td>
                      {/* 2FA */}
                      <td className="px-4 py-4">
                        {user.twoFactorEnabled
                          ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700"><Shield className="w-3 h-3" /> Activé</span>
                          : <span className="text-gray-400 text-xs">—</span>
                        }
                      </td>
                      {/* Solde */}
                      <td className="px-4 py-4 text-sm font-medium text-gray-900">{formatCurrency(user.balance)}</td>
                      {/* Commandes */}
                      <td className="px-4 py-4 text-center">
                        <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-blue-100 text-blue-700 text-sm font-bold">{user.ordersCount}</span>
                      </td>
                      {/* Date */}
                      <td className="px-4 py-4 text-sm text-gray-500">{formatDate(user.createdAt)}</td>
                      {/* Actions */}
                      <td className="px-4 py-4">
                        <div className="flex flex-wrap gap-1.5">
                          {/* Détails */}
                          <button onClick={() => handleViewDetails(user)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-blue-600 bg-blue-50 rounded-lg hover:bg-blue-100 transition">
                            <Eye className="w-3.5 h-3.5" /> Détails
                          </button>
                          {/* Activité */}
                          <button onClick={() => navigate(`/admin/activity?userId=${user._id}`)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-violet-600 bg-violet-50 rounded-lg hover:bg-violet-100 transition">
                            <Activity className="w-3.5 h-3.5" /> Activité
                          </button>
                          {/* Bloquer */}
                          <button onClick={e => handleToggleBlock(user._id, e)} disabled={isAdmin}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg transition disabled:opacity-30 disabled:cursor-not-allowed ${
                              user.isActive ? 'text-red-600 bg-red-50 hover:bg-red-100' : 'text-emerald-600 bg-emerald-50 hover:bg-emerald-100'
                            }`}>
                            {user.isActive ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                            {user.isActive ? 'Bloquer' : 'Débloquer'}
                          </button>
                          {/* ✅ Accès maintenance — visible uniquement pour les non-admin */}
                          {!isAdmin && (
                            <button onClick={e => handleToggleMaintenanceAccess(user._id, e)}
                              title={user.isMaintenanceAllowed ? "Retirer l'accès maintenance" : "Autoriser pendant la maintenance"}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg transition ${
                                user.isMaintenanceAllowed
                                  ? 'text-amber-700 bg-amber-100 hover:bg-amber-200'
                                  : 'text-gray-600 bg-gray-100 hover:bg-gray-200'
                              }`}>
                              <Wrench className="w-3.5 h-3.5" />
                              {user.isMaintenanceAllowed ? 'Retirer accès' : 'Accès maint.'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination */}
      {!loading && pagination.pages > 1 && (
        <div className="flex items-center justify-between gap-3">
          <button
            onClick={() => goToPage(page - 1)}
            disabled={page <= 1}
            className="inline-flex items-center gap-1 px-3 py-2 text-sm font-medium text-gray-600 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition disabled:opacity-40 disabled:cursor-not-allowed">
            <ChevronLeft className="w-4 h-4" /> Précédent
          </button>
          <span className="text-sm text-gray-400">Page {pagination.page || page} sur {pagination.pages}</span>
          <button
            onClick={() => goToPage(page + 1)}
            disabled={page >= pagination.pages}
            className="inline-flex items-center gap-1 px-3 py-2 text-sm font-medium text-gray-600 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition disabled:opacity-40 disabled:cursor-not-allowed">
            Suivant <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ── Modal détails ── */}
      {selectedUser && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between rounded-t-2xl">
              <h2 className="text-xl font-bold text-gray-800">Détails de l'utilisateur</h2>
              <button onClick={() => setSelectedUser(null)} className="p-2 hover:bg-gray-100 rounded-lg transition">
                <XCircle className="w-5 h-5 text-gray-500" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              {/* Avatar */}
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-full bg-gradient-to-br from-blue-500 to-purple-500 flex items-center justify-center">
                  <span className="text-white text-2xl font-bold">{selectedUser.name?.charAt(0)?.toUpperCase()}</span>
                </div>
                <div>
                  <h3 className="text-xl font-bold text-gray-900">{selectedUser.name}</h3>
                  <div className="flex items-center gap-2 mt-1">
                    <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${roleConfig(selectedUser.role).color}`}>
                      {roleConfig(selectedUser.role).label}
                    </span>
                    {selectedUser.isMaintenanceAllowed && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-100 text-amber-700">
                        <Wrench className="w-3 h-3" /> Accès maintenance
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Infos */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <InfoCard icon={Mail}     label="Email"           value={selectedUser.email} />
                <InfoCard icon={CreditCard} label="Solde"         value={formatCurrency(selectedUser.balance)} />
                <InfoCard icon={Calendar} label="Inscription"     value={formatDate(selectedUser.createdAt)} />
                <InfoCard icon={Shield}   label="Statut"          value={selectedUser.isActive ? '✅ Actif' : '❌ Inactif'} />
                <InfoCard icon={Shield}   label="Double auth (2FA)" value={selectedUser.twoFactorEnabled ? '🔐 Activé' : '— Désactivé'} />
                <InfoCard icon={Hash}     label="ID"              value={selectedUser._id} mono />
                {selectedUser.employeeCode && (
                  <InfoCard icon={User}   label="Code employé"    value={selectedUser.employeeCode} mono />
                )}
              </div>

              {/* Commandes */}
              <div>
                <h4 className="text-lg font-semibold text-gray-800 mb-3">Commandes ({selectedUser.ordersCount})</h4>
                {userOrders.loading ? (
                  <p className="text-sm text-gray-500">Chargement…</p>
                ) : userOrders.error ? (
                  <p role="alert" className="text-sm text-red-600">{userOrders.error}</p>
                ) : userOrders.list.length === 0 ? (
                  <p className="text-sm text-gray-500 italic">Aucune commande pour cet utilisateur.</p>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {userOrders.list.map(order => (
                      <div key={order._id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg border border-gray-100">
                        <div>
                          <p className="text-sm font-medium text-gray-800">
                            {order.serviceDetails?.name || order.serviceId?.name || 'Service'}
                          </p>
                          <p className="text-xs text-gray-500">{formatDate(order.createdAt)}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-bold text-gray-800">
                            {formatCurrency(amountOf(order))}
                          </p>
                          <span className="text-xs font-medium text-gray-600">{orderStatus(order).label}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Actions du modal */}
              <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-4 border-t border-gray-200">
                {/* Bloquer/Débloquer */}
                <button
                  onClick={e => handleToggleBlock(selectedUser._id, e)}
                  disabled={(selectedUser.role || '').toLowerCase() === 'admin'}
                  className={`w-full sm:w-auto px-5 py-2 rounded-lg font-medium text-sm transition disabled:opacity-30 disabled:cursor-not-allowed ${
                    selectedUser.isActive
                      ? 'bg-red-100 text-red-700 hover:bg-red-200'
                      : 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'
                  }`}>
                  {selectedUser.isActive ? 'Bloquer le compte' : 'Débloquer le compte'}
                </button>

                {/* ✅ Accès maintenance dans le modal */}
                {(selectedUser.role || '').toLowerCase() !== 'admin' && (
                  <button
                    onClick={e => handleToggleMaintenanceAccess(selectedUser._id, e)}
                    className={`w-full sm:w-auto px-5 py-2 rounded-lg font-medium text-sm transition flex items-center justify-center gap-2 ${
                      selectedUser.isMaintenanceAllowed
                        ? 'bg-amber-100 text-amber-700 hover:bg-amber-200'
                        : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                    }`}>
                    <Wrench className="w-4 h-4" />
                    {selectedUser.isMaintenanceAllowed ? "Retirer l'accès maintenance" : 'Autoriser pendant maintenance'}
                  </button>
                )}

                <button onClick={() => setSelectedUser(null)}
                  className="w-full sm:w-auto px-5 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition font-medium text-sm">
                  Fermer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const InfoCard = ({ icon: Icon, label, value, mono = false }) => (
  <div className="flex items-start gap-3 p-3 bg-gray-50 rounded-lg border border-gray-100">
    <div className="w-8 h-8 rounded-lg bg-blue-100 flex items-center justify-center flex-shrink-0">
      <Icon className="w-4 h-4 text-blue-600" />
    </div>
    <div className="min-w-0">
      <p className="text-xs text-gray-500 mb-0.5">{label}</p>
      <p className={`text-sm font-medium text-gray-900 break-all ${mono ? 'font-mono text-xs' : ''}`}>{value || 'N/A'}</p>
    </div>
  </div>
);

export default AdminUsersPage;
