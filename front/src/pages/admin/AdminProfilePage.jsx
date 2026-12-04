// src/pages/admin/AdminProfilePage.jsx
import { useState, useEffect } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { User, Mail, Shield } from 'lucide-react';
import api from '../../services/api';
import TwoFactorSection from '../../components/TwoFactorSection';

const AdminProfilePage = () => {
  const { user, login, token } = useAuth();
  const [twoFaUser, setTwoFaUser] = useState(null);
  const [loading, setLoading]     = useState(true);

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const res = await api.get('/api/auth/profile');
        setTwoFaUser(res.data.user);
      } catch {
        setTwoFaUser(user);
      } finally {
        setLoading(false);
      }
    };
    fetchProfile();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStatusChange = (update) => {
    setTwoFaUser(prev => ({ ...prev, ...update }));
    if (token) login({ ...user, ...update, token });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-64">
        <div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto p-6 space-y-6">

      {/* Infos admin */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm p-5 flex items-center gap-4">
        <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-blue-500/20 to-purple-500/20 border border-white/10 flex items-center justify-center">
          <User className="w-6 h-6 text-blue-500" />
        </div>
        <div>
          <p className="text-base font-bold text-gray-900 dark:text-white">{twoFaUser?.name || user?.name}</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
            <Mail className="w-3.5 h-3.5" />{twoFaUser?.email || user?.email}
          </p>
          <span className="mt-1 inline-block px-2 py-0.5 text-xs font-semibold bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 rounded-full">
            Administrateur
          </span>
        </div>
      </div>

      {/* Info sécurité active */}
      <div className="flex items-start gap-3 p-4 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-700 rounded-2xl">
        <Shield className="w-5 h-5 text-blue-500 mt-0.5 flex-shrink-0" />
        <div>
          <p className="text-sm font-bold text-blue-800 dark:text-blue-300">Vérification par email active</p>
          <p className="text-sm text-blue-700 dark:text-blue-400 mt-0.5">
            Un code est envoyé à <strong>{twoFaUser?.email || user?.email}</strong> à chaque connexion. C'est votre 2ème facteur d'authentification.
          </p>
        </div>
      </div>

      {/* TOTP optionnel */}
      <div>
        <p className="text-xs font-semibold text-gray-400 uppercase tracking-widest mb-3">Authenticateur optionnel (TOTP)</p>
        <TwoFactorSection
          user={twoFaUser}
          onStatusChange={handleStatusChange}
        />
      </div>
    </div>
  );
};

export default AdminProfilePage;
