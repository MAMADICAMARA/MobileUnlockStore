// État de configuration financière (ADR-002) : paramètres en vigueur, taux, étapes de mise en service.
// Partagé par la barre d'alerte de l'espace admin et les pages qui affichent des valeurs métier.
// Après une modification, appeler notifyFinanceChanged() : toutes les vues se rechargent.
import { useCallback, useEffect, useState } from 'react';
import adminService from '../services/adminService';

const EVENT = 'finance-status-changed';

export const notifyFinanceChanged = () => window.dispatchEvent(new Event(EVENT));

/** Abonne une vue aux changements financiers ; renvoie la fonction de désabonnement. */
export function onFinanceChanged(listener) {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

export default function useFinanceStatus() {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    try {
      const { data } = await adminService.getFinanceStatus();
      setStatus(data.data);
      setError('');
    } catch (err) {
      setError(err.message || 'État financier indisponible.');
    }
  }, []);

  useEffect(() => {
    reload();
    window.addEventListener(EVENT, reload);
    return () => window.removeEventListener(EVENT, reload);
  }, [reload]);

  return { status, settings: status?.settings?.values || null, error, reload };
}
