// src/pages/payment/PaymentFailedPage.jsx
import { useSearchParams, useNavigate } from 'react-router-dom';
import { XCircle } from 'lucide-react';
import { useAccountPath } from '../../hooks/useAccountPath';

const PaymentFailedPage = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const base = useAccountPath();
  const ref = searchParams.get('ref');


  return (
    <div className="min-h-[70vh] flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white dark:bg-slate-800 rounded-2xl shadow-xl p-8 text-center space-y-4">
        <XCircle className="w-14 h-14 text-red-500 mx-auto" />
        <h1 className="text-xl font-bold text-gray-800 dark:text-white">Paiement interrompu</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Votre solde n'a pas été crédité. Si vous aviez déjà payé, ne recommencez pas : le crédit arrivera dès la confirmation du paiement, visible dans « Mes paiements ».
        </p>
        {ref && <p className="text-xs text-gray-400 font-mono">Référence : {ref}</p>}

        <div className="flex gap-3 pt-2">
          <button onClick={() => navigate(`${base}/add-funds`)}
            className="flex-1 py-3 bg-gradient-to-r from-blue-500 to-purple-600 text-white rounded-xl font-bold text-sm">
            Réessayer
          </button>
          <button onClick={() => navigate(`${base}/payments-history`)}
            className="flex-1 py-3 bg-gray-100 dark:bg-white/10 text-gray-700 dark:text-gray-200 rounded-xl font-bold text-sm">
            Mes paiements
          </button>
        </div>
      </div>
    </div>
  );
};

export default PaymentFailedPage;
