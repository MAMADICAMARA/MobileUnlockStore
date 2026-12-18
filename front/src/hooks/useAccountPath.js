import { useAuth } from '../context/AuthContext';

/** Adresse de l'espace personnel : les mêmes pages existent sous /client et sous /employee. */
export const useAccountPath = () => (useAuth().user?.role === 'utilisateur-employer' ? '/employee' : '/client');
