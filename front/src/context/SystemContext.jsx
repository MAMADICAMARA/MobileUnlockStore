// src/context/SystemContext.jsx
// Vérifie périodiquement l'état du système (maintenance).
// Règles d'accès en mode maintenance :
//   - Toujours autoriser /login et /maintenance elles-mêmes
//   - Toujours autoriser un admin connecté
//   - Toujours autoriser un client avec isMaintenanceAllowed = true
//   - Tout le reste est redirigé vers /maintenance
import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import systemService from '../services/systemService';
import { useAuth } from './AuthContext';

const SystemContext = createContext(null);

const POLL_INTERVAL = 15000; // 15s

// Routes toujours accessibles, même en maintenance
const ALWAYS_ALLOWED_PATHS = ['/login', '/maintenance'];

export const SystemProvider = ({ children }) => {
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [forumEnabled, setForumEnabled]       = useState(false);
  const [tutorialsEnabled, setTutorialsEnabled] = useState(false);
  const [loaded, setLoaded]                   = useState(false); // 1er statut reçu ?
  const { user, loading: authLoading } = useAuth();
  const navigate     = useNavigate();
  const location     = useLocation();
  // Ref pour lire pathname sans en faire une dépendance de useCallback
  // (évite la boucle : navigate → pathname change → checkStatus recrée → useEffect
  //  relance → navigate → ...)
  const pathnameRef  = useRef(location.pathname);
  useEffect(() => { pathnameRef.current = location.pathname; }, [location.pathname]);

  const checkStatus = useCallback(async () => {
    // ⚠️ Ne rien faire tant que l'état d'authentification n'est pas stabilisé
    if (authLoading) return;

    try {
      const res  = await systemService.getStatus();
      const data = res.data;
      setMaintenanceMode(!!data.maintenanceMode);
      setForumEnabled(!!data.forumEnabled);
      setTutorialsEnabled(!!data.tutorialsEnabled);
      setLoaded(true);

      const pathname            = pathnameRef.current;
      const isAdmin             = user?.role === 'admin';
      const isAllowedClient     = !!data.isMaintenanceAllowed || !!user?.isMaintenanceAllowed;
      const isOnAlwaysAllowed   = ALWAYS_ALLOWED_PATHS.includes(pathname);
      const hasFullAccess       = isAdmin || isAllowedClient;

      if (data.maintenanceMode && !hasFullAccess && !isOnAlwaysAllowed) {
        sessionStorage.setItem('maintenanceMessage', data.maintenanceMessage || '');
        navigate('/maintenance', { replace: true });
      }

      if (!data.maintenanceMode && pathname === '/maintenance') {
        navigate('/', { replace: true });
      }

      if (data.maintenanceMode && hasFullAccess && pathname === '/maintenance') {
        navigate('/', { replace: true });
      }
    } catch {
      // Silencieux — ne jamais bloquer l'utilisateur sur une erreur réseau.
      // On marque quand même « chargé » pour que la garde forum puisse trancher
      // (forumEnabled garde sa dernière valeur connue — pas de réinitialisation ici).
      setLoaded(true);
    }
  }, [user, authLoading, navigate]); // location.pathname retiré des dépendances

  useEffect(() => {
    checkStatus();
    const interval = setInterval(checkStatus, POLL_INTERVAL);
    return () => clearInterval(interval);
  }, [checkStatus]);

  return (
    <SystemContext.Provider value={{ maintenanceMode, forumEnabled, tutorialsEnabled, loaded, refresh: checkStatus }}>
      {children}
    </SystemContext.Provider>
  );
};

export const useSystem = () => useContext(SystemContext);
export default SystemProvider;