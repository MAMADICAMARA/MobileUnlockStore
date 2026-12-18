// src/pages/payment/PaymentSuccessPage.jsx — retour du site de paiement.
// N'annonce un échec que si le serveur l'a confirmé : une coupure réseau ne dit rien du paiement.
import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle, Loader2, XCircle } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useAccountPath } from '../../hooks/useAccountPath';
import paymentService from '../../services/paymentService';

const CHECK_EVERY = 5000;
const CHECK_FOR = 5 * 60 * 1000;
const formatFG = (n) => new Intl.NumberFormat('fr-FR').format(n);

const VIEWS = {
  loading:   { icon: Loader2,       tone: 'text-blue-500 animate-spin', title: 'Vérification du paiement...' },
  pending:   { icon: Loader2,       tone: 'text-amber-500 animate-spin', title: 'Paiement en cours de confirmation', text: 'Votre solde sera crédité automatiquement dès la confirmation du paiement. Vous pouvez quitter cette page.' },
  review:    { icon: AlertTriangle, tone: 'text-amber-500', title: 'Paiement reçu, en cours de vérification', text: "Notre équipe vérifie ce paiement avant de créditer votre solde. Ne payez pas une seconde fois." },
  completed: { icon: CheckCircle,   tone: 'text-green-500', title: 'Paiement confirmé !' },
  failed:    { icon: XCircle,       tone: 'text-red-500', title: 'Paiement non abouti', text: "Votre solde n'a pas été crédité. Si un montant a quand même été prélevé, contactez le support avec la référence ci-dessous : ne payez pas une seconde fois." },
  unknown:   { icon: AlertTriangle, tone: 'text-amber-500', title: 'État du paiement inconnu', text: 'Nous n\'avons pas pu vérifier ce paiement. Il peut avoir abouti : consultez « Mes paiements » avant de recommencer.' },
};

const viewOf = (tx) => {
  if (tx.status === 'completed') return 'completed';
  if (tx.underReview) return 'review';
  return tx.status === 'pending' ? 'pending' : 'failed';
};

const PaymentSuccessPage = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { refreshBalance } = useAuth();
  const base = useAccountPath();
  const ref = searchParams.get('ref');
  const [view, setView] = useState(ref ? 'loading' : 'unknown');
  const [transaction, setTransaction] = useState(null);
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!ref) return undefined;
    const until = Date.now() + CHECK_FOR;
    let timer;
    let left = false;

    const check = async () => {
      let next;
      try {
        const { data } = await paymentService.getStatus(ref);
        if (left) return;
        next = viewOf(data.data);
        setTransaction(data.data);
        setReason('');
        if (next === 'completed') refreshBalance();
      } catch (err) {
        if (left) return;
        next = 'unknown';
        setReason(err.message);
        if (!err.isNetworkError && err.httpStatus < 500 && err.httpStatus !== 429) { setView(next); return; }
      }
      setView(next);
      if (['pending', 'unknown'].includes(next) && Date.now() < until) timer = setTimeout(check, CHECK_EVERY);
    };
    check();
    return () => { left = true; clearTimeout(timer); };
  }, [ref, refreshBalance]);

  const { icon: Icon, tone, title, text } = VIEWS[view];
  return (
    <div className="min-h-[70vh] flex items-center justify-center p-4">
      <div role="status" className="max-w-md w-full bg-white dark:bg-slate-800 rounded-2xl shadow-xl p-8 text-center space-y-4">
        <Icon className={`w-14 h-14 mx-auto ${tone}`} />
        <h1 className="text-xl font-bold text-gray-800 dark:text-white">{title}</h1>
        {view === 'completed' && typeof transaction?.amountCredited === 'number' && (
          <p className="text-3xl font-black text-green-600">{formatFG(transaction.amountCredited)} FG</p>
        )}
        {text && <p className="text-sm text-gray-600 dark:text-gray-300">{text}</p>}
        {view === 'unknown' && reason && <p className="text-sm text-gray-500 dark:text-gray-400">{reason}</p>}
        {ref && <p className="text-xs text-gray-500 dark:text-gray-400 font-mono break-all">Référence : {ref}</p>}

        <button onClick={() => navigate(`${base}/payments-history`)}
          className="w-full mt-4 py-3 bg-gradient-to-r from-blue-500 to-purple-600 text-white rounded-xl font-bold flex items-center justify-center gap-2">
          Voir mes paiements <ArrowRight className="w-4 h-4" />
        </button>
        <button onClick={() => navigate(`${base}/dashboard`)} className="w-full text-sm text-gray-600 dark:text-gray-300 hover:underline">
          Retour au tableau de bord
        </button>
      </div>
    </div>
  );
};

export default PaymentSuccessPage;
