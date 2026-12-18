// src/pages/employee/EmployeeDashboardPage.jsx
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import orderService from '../../services/orderService';

const EmployeeDashboardPage = () => {
  const { user } = useAuth();
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    orderService.getMyOrders()
      .then(({ data }) => setOrders(data.data.slice(0, 5)))
      .catch((err) => setError(err.message));
  }, []);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 p-4 sm:p-6">
      <h1 className="text-2xl font-bold text-white sm:text-3xl">Bienvenue, {user?.name}</h1>
      <section className="overflow-hidden rounded-2xl border border-white/10 bg-white/5">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 p-4">
          <h2 className="font-semibold text-white">Mes dernières commandes</h2>
          <Link to="/employee/orders" className="text-sm text-cyan-400 hover:text-cyan-300">Tout voir</Link>
        </div>
        {error && <p role="alert" className="p-4 text-sm text-red-300">{error}</p>}
        {!orders && !error && <p className="p-4 text-slate-400">Chargement…</p>}
        {orders?.length === 0 && <p className="p-8 text-center text-slate-400">Aucune commande pour le moment.</p>}
        <ul className="divide-y divide-white/10">
          {orders?.map((order) => (
            <li key={order._id}>
              <Link to={`/employee/orders/${order._id}`} className="flex items-center justify-between gap-3 p-4 hover:bg-white/5">
                <span className="min-w-0 truncate text-sm text-white">{order.serviceDetails?.name}</span>
                <span className="shrink-0 text-sm text-slate-400">{order.status} · {new Date(order.createdAt).toLocaleDateString('fr-FR')}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
};

export default EmployeeDashboardPage;
