import { useMemo } from 'react';

const VALID_FOR = 15 * 60 * 1000;
const pending = new Map(); // hors du composant : fermer puis rouvrir la fenêtre ne perd pas la clé

const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Sans réponse claire du serveur, la demande a peut-être abouti. */
const isUncertain = (err) => Boolean(err) && (err.isNetworkError || err.httpStatus >= 500 || err.code === 'ORDER_IN_PROGRESS');

/**
 * Clé d'une demande qui déplace de l'argent : le serveur n'exécute qu'une fois chaque clé.
 * keyFor(demande) redonne la même clé tant que la même demande n'a pas reçu de réponse claire ;
 * settle(erreur?) est à appeler après chaque réponse. `scope` sépare les formulaires.
 */
export const useRequestKey = (scope) => useMemo(() => ({
  keyFor(request) {
    const print = JSON.stringify(request);
    const last = pending.get(scope);
    if (last && last.print === print && Date.now() - last.at < VALID_FOR) return last.key;
    const key = newKey();
    pending.set(scope, { print, key, at: Date.now() });
    return key;
  },
  settle(err) {
    if (!isUncertain(err)) pending.delete(scope);
  },
}), [scope]);
