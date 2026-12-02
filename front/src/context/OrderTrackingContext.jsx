// src/context/OrderTrackingContext.jsx
import { createContext, useContext, useState, useCallback, useEffect } from 'react';

const LS_KEY = 'mus_tracked_order';

function loadFromStorage() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // Ne restaurer que si l'ordre n'est pas terminal
    // Statuts back (back/services/providerService.js TERMINAL_STATUSES) + statuts legacy
    const terminal = new Set(['Terminé', 'Annulé', 'Remboursé', 'Échoué', 'Rejeté', 'success', 'rejected', 'failed', 'not_placed', 'manual']);
    if (terminal.has(parsed.status) || (parsed.providerState && terminal.has(parsed.providerState))) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveToStorage(order) {
  try {
    if (order) localStorage.setItem(LS_KEY, JSON.stringify(order));
    else        localStorage.removeItem(LS_KEY);
  } catch {}
}

const OrderTrackingContext = createContext(null);

export function OrderTrackingProvider({ children }) {
  const [trackedOrder, setTrackedOrder] = useState(() => loadFromStorage());
  const [modalOpen,    setModalOpen]    = useState(false);
  // Si un ordre est restauré depuis localStorage, montrer la bulle directement
  const [bubbleOpen,   setBubbleOpen]   = useState(() => loadFromStorage() !== null);

  // Persister à chaque changement de trackedOrder
  useEffect(() => {
    saveToStorage(trackedOrder);
  }, [trackedOrder]);

  const trackOrder = useCallback((orderData) => {
    setTrackedOrder(orderData);
    saveToStorage(orderData);
    setModalOpen(true);
    setBubbleOpen(false);
  }, []);

  const minimizeModal = useCallback(() => {
    setModalOpen(false);
    setBubbleOpen(true);
  }, []);

  const expandBubble = useCallback(() => {
    setModalOpen(true);
    setBubbleOpen(false);
  }, []);

  const dismissTracking = useCallback(() => {
    setTrackedOrder(null);
    saveToStorage(null);
    setModalOpen(false);
    setBubbleOpen(false);
  }, []);

  const updateOrder = useCallback((data) => {
    setTrackedOrder((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...data };
      saveToStorage(next);
      return next;
    });
  }, []);

  return (
    <OrderTrackingContext.Provider value={{
      trackedOrder, modalOpen, bubbleOpen,
      trackOrder, minimizeModal, expandBubble, dismissTracking, updateOrder,
    }}>
      {children}
    </OrderTrackingContext.Provider>
  );
}

export const useOrderTracking = () => {
  const ctx = useContext(OrderTrackingContext);
  if (!ctx) return {
    trackedOrder: null, modalOpen: false, bubbleOpen: false,
    trackOrder: () => {}, minimizeModal: () => {}, expandBubble: () => {},
    dismissTracking: () => {}, updateOrder: () => {},
  };
  return ctx;
};
