// src/pages/admin/AdminAdminsPage.jsx — comptes administrateurs. Ajouter : page « Gestion des rôles ».
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useAuth } from '../../context/AuthContext';
import adminService from '../../services/adminService';

const AdminAdminsPage = () => {
  const { user } = useAuth();
  const [admins, setAdmins] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const { data } = await adminService.getAdmins();
      setAdmins(data.data);
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const revoke = async (admin) => {
    if (!window.confirm(`Retirer les droits d'administration de ${admin.email} ? Le compte redevient un compte client.`)) return;
    try {
      await adminService.changeUserRole({ email: admin.email, role: 'client' });
      toast.success('Droits retirés.');
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-white sm:text-3xl">Administrateurs</h1>
        <Link to="/admin/change-role" className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">Ajouter un administrateur</Link>
      </div>
      {error && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-300">{error}</p>}
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/5">
        {!admins && !error && <p className="p-6 text-slate-400">Chargement…</p>}
        <ul className="divide-y divide-white/10">
          {admins?.map((admin) => (
            <li key={admin._id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="truncate font-medium text-white">{admin.name}</p>
                <p className="truncate text-sm text-slate-400">{admin.email}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${admin.twoFactorEnabled ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300' : 'border-amber-500/30 bg-amber-500/15 text-amber-300'}`}>
                  {admin.twoFactorEnabled ? '2FA activée' : '2FA non activée'}
                </span>
                {admin._id !== user?.id && (
                  <button type="button" onClick={() => revoke(admin)} className="rounded-lg border border-red-500/30 px-3 py-1.5 text-sm text-red-300 hover:bg-red-500/10">Retirer les droits</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};

export default AdminAdminsPage;
