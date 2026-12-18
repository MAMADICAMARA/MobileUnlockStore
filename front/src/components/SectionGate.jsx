import { Navigate, Outlet } from 'react-router-dom';
import { useSystem } from '../context/SystemContext';

/** Garde de route : une rubrique masquée par l'administration renvoie à l'accueil. Le serveur bloque aussi son API. */
const SectionGate = ({ flag }) => {
  const system = useSystem();
  if (!system.loaded) return null; // réglage pas encore connu : on patiente
  return system[flag] ? <Outlet /> : <Navigate to="/" replace />;
};

export default SectionGate;
