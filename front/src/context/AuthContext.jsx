// src/context/AuthContext.jsx
import { createContext, useState, useEffect, useContext, useCallback, useRef } from "react";
import { jwtDecode } from "jwt-decode";
import { API_URL } from "../services/api";

export const AuthContext = createContext(null);

// ─── Constante : délai d'inactivité (15 minutes) ─────────────────────────────
const INACTIVITY_DELAY = 15 * 60 * 1000;
const LAST_ACTIVITY_KEY = 'lastActivityAt'; // commun à tous les onglets
const STAMP_EVERY = 5000;

// Temps restant avant la déconnexion, d'après l'activité de TOUS les onglets.
const idleTimeLeft = () => {
  const last = Number(localStorage.getItem(LAST_ACTIVITY_KEY)) || 0;
  return last ? last + INACTIVITY_DELAY - Date.now() : INACTIVITY_DELAY;
};

const readStoredToken = () => {
  const t = localStorage.getItem("token") || "";
  return t.startsWith("Bearer ") ? t.slice(7) : t;
};

const parseTokenSafe = (rawToken) => {
  try {
    if (!rawToken) return null;
    return jwtDecode(rawToken);
  } catch {
    return null;
  }
};

const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => readStoredToken());
  const [loading, setLoading] = useState(true);
  const lastStamp = useRef(0);

  const logout = useCallback(() => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    localStorage.removeItem("cachedBalance");
    localStorage.removeItem(LAST_ACTIVITY_KEY); // ✅ Nettoyer le timestamp
    setToken("");
    setUser(null);
  }, []);

  // Note l'activité pour tous les onglets, au plus une fois toutes les 5 s.
  const stampActivity = useCallback(() => {
    const now = Date.now();
    if (now - lastStamp.current < STAMP_EVERY) return;
    lastStamp.current = now;
    localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
  }, []);

  // Déconnexion après 15 min sans activité dans AUCUN onglet.
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return undefined;
    let timer;
    const check = () => {
      clearTimeout(timer);
      const left = idleTimeLeft();
      if (left <= 0) logout();
      else timer = setTimeout(check, left);
    };
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    // Vérifier avant de noter l'activité : le premier geste après une longue absence ne prolonge pas la session.
    const onActivity = () => { if (idleTimeLeft() <= 0) logout(); else stampActivity(); };

    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
    events.forEach(e => window.addEventListener(e, onActivity, { passive: true }));
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    if (idleTimeLeft() > 0) stampActivity();
    check();

    return () => {
      clearTimeout(timer);
      events.forEach(e => window.removeEventListener(e, onActivity));
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
    };
  }, [userId, logout, stampActivity]);

  // Un autre onglet s'est déconnecté, reconnecté ou a changé de compte : celui-ci suit.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== null && e.key !== 'token') return;
      const raw = readStoredToken();
      if (!raw) { setToken(''); setUser(null); return; }
      const owner = parseTokenSafe(raw);
      if (userId && String(owner?.id || owner?._id) === String(userId)) setToken(raw);
      else window.location.reload();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [userId]);

  const login = useCallback((userData) => {
    if (!userData) return;
    const t = userData.token || userData.accessToken || "";
    if (!t) return;
    const raw = t.startsWith("Bearer ") ? t.slice(7) : t;
    localStorage.setItem("token", raw);
    const userRole = (userData.role || 'client').toLowerCase();
    const userObject = {
      id:                   userData._id || userData.id || null,
      name:                 userData.name || userData.fullName || userData.username || userData.email?.split('@')[0] || "Utilisateur",
      email:                userData.email || "",
      role:                 userRole,
      balance:              userData.balance ?? 0,
      country:              userData.country  || 'GN',
      language:             userData.language || 'fr',
      isMaintenanceAllowed: !!userData.isMaintenanceAllowed,
      twoFactorEnabled:     !!userData.twoFactorEnabled,
    };
    localStorage.setItem("user", JSON.stringify(userObject));
    localStorage.setItem("cachedBalance", String(userObject.balance));
    localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));
    setToken(raw);
    setUser(userObject);
  }, []);

  // Nouveau jeton du même compte (mot de passe changé : les autres appareils sont déconnectés).
  const renewToken = useCallback((newToken) => {
    localStorage.setItem('token', newToken);
    setToken(newToken);
  }, []);

  const updateUserBalance = useCallback((newBalance) => {
    if (typeof newBalance !== 'number' || isNaN(newBalance)) return;
    localStorage.setItem('cachedBalance', String(newBalance));
    setUser((cur) => {
      if (!cur) return cur;
      const updated = { ...cur, balance: newBalance };
      localStorage.setItem('user', JSON.stringify(updated));
      return updated;
    });
  }, []);

  const refreshBalance = useCallback(() => {
    const raw = readStoredToken();
    if (!raw) return;
    fetch(`${API_URL}/api/auth/profile`, {
      headers: { Authorization: `Bearer ${raw}`, 'Content-Type': 'application/json' },
    })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        const fresh = data?.user?.balance;
        if (typeof fresh === 'number') {
          updateUserBalance(fresh);
        }
      })
      .catch(() => null);
  }, [updateUserBalance]);

  // ✅ Initialisation : vérifier token + inactivité au chargement de la page
  useEffect(() => {
    const raw = readStoredToken();
    if (!raw) { setLoading(false); return; }

    const decoded = parseTokenSafe(raw);
    if (!decoded) { logout(); setLoading(false); return; }

    // Vérifier expiration JWT
    if (decoded.exp && decoded.exp * 1000 < Date.now()) {
      logout();
      setLoading(false);
      return;
    }

    // ✅ Vérifier l'inactivité dès le chargement de la page
    // (cas : l'utilisateur revient après avoir fermé/rouvert le navigateur)
    if (idleTimeLeft() <= 0) {
      logout();
      setLoading(false);
      return;
    }

    // Construire le user depuis localStorage ou JWT
    const storedUser = localStorage.getItem('user');
    let baseUser = null;
    if (storedUser) {
      try { baseUser = JSON.parse(storedUser); } catch { /* ignore */ }
    }

    const userObject = baseUser || {
      id:                   decoded.id || decoded._id || null,
      email:                decoded.email || null,
      role:                 (decoded.role || 'client').toLowerCase(),
      name:                 decoded.name || decoded.username || null,
      balance:              0,
      isMaintenanceAllowed: !!decoded.isMaintenanceAllowed,
      twoFactorEnabled:     !!decoded.twoFactorEnabled,
    };

    setUser(userObject);
    setToken(raw);

    // Fetcher le profil depuis l'API pour avoir le vrai solde
    fetch(`${API_URL}/api/auth/profile`, {
      headers: { Authorization: `Bearer ${raw}`, 'Content-Type': 'application/json' },
    })
      .then(r => {
        if (r.status === 401 && readStoredToken() === raw) logout(); // session fermée par le serveur
        return r.ok ? r.json() : null;
      })
      .then(data => {
        if (data?.user) {
          const freshUser = {
            ...userObject,
            role:                 data.user.role || userObject.role,
            balance:              data.user.balance  ?? userObject.balance,
            name:                 data.user.name     || userObject.name,
            email:                data.user.email    || userObject.email,
            country:              data.user.country  || userObject.country  || 'GN',
            language:             data.user.language || userObject.language || 'fr',
            isMaintenanceAllowed: !!data.user.isMaintenanceAllowed,
            twoFactorEnabled:     !!data.user.twoFactorEnabled,
          };
          setUser(freshUser);
          localStorage.setItem('user', JSON.stringify(freshUser));
          localStorage.setItem('cachedBalance', String(freshUser.balance));
        }
      })
      .catch(() => null)
      .finally(() => setLoading(false));

  }, [logout]);

  // F6 — Auto-refresh solde toutes les 30 secondes quand l'utilisateur est connecté
  useEffect(() => {
    if (!user?.id) return;
    const id = setInterval(refreshBalance, 30_000);
    return () => clearInterval(id);
  }, [user?.id, refreshBalance]);

  return (
    <AuthContext.Provider value={{
      user,
      token,
      isAuthenticated: !!user,
      login,
      logout,
      renewToken,
      updateUserBalance,
      refreshBalance,
      loading,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
export { AuthProvider };
export default AuthProvider;
