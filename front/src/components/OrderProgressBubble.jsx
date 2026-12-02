// src/components/OrderProgressBubble.jsx
import { useEffect } from 'react';
import { X } from 'lucide-react';
import { useOrderTracking } from '../context/OrderTrackingContext';
import orderService from '../services/orderService';

const STATE_IDX = {
  queued:0, placing:1, submitted:2, processing:3, success:4,
  rejected:3, failed:3, error:3, unknown:0,
};

function statusToProviderState(status) {
  if (!status) return 'processing';
  const s = status.toLowerCase();
  if (s === 'terminé' || s === 'completed') return 'success';
  if (s === 'annulé'  || s === 'cancelled') return 'rejected';
  return 'processing';
}

function calcPercent(idx, isDone, isErr) {
  if (isDone) return 100;
  return isErr ? idx * 20 : idx * 20 + 10;
}

const R    = 14;
const CIRC = 2 * Math.PI * R;

const TERMINAL = new Set(['Terminé','Annulé','Remboursé','Échoué','Rejeté','success','rejected','failed']);
const POLL_MS  = 8000;

export default function OrderProgressBubble() {
  const { trackedOrder, bubbleOpen, expandBubble, dismissTracking, updateOrder } = useOrderTracking();

  // Polling léger quand la bulle est visible (rafraîchit les données même après rechargement)
  useEffect(() => {
    if (!bubbleOpen || !trackedOrder?._id) return;
    if (TERMINAL.has(trackedOrder.status) && TERMINAL.has(trackedOrder.providerState)) return;

    const fetch = async () => {
      try {
        const res = await orderService.getOrderById(trackedOrder._id);
        const o   = res?.data?.data || res?.data?.order || res?.data;
        if (!o?._id) return;
        updateOrder({
          status:        o.status,
          providerState: o.providerState,
          result:        o.providerReplay || o.result || null,
          serviceName:   o.serviceDetails?.name || trackedOrder.serviceName,
        });
      } catch { /* silent */ }
    };

    fetch(); // fetch immédiat au montage / restauration
    const id = setInterval(fetch, POLL_MS);
    return () => clearInterval(id);
  }, [bubbleOpen, trackedOrder?._id, trackedOrder?.status, trackedOrder?.providerState, updateOrder]);

  if (!bubbleOpen || !trackedOrder) return null;

  const state   = trackedOrder.providerState || statusToProviderState(trackedOrder.status);
  const isErr   = state === 'rejected' || state === 'failed' || state === 'error';
  const isDone  = state === 'success'  || trackedOrder.status === 'Terminé';
  const idx     = STATE_IDX[state] ?? 0;
  const percent = calcPercent(idx, isDone, isErr);

  const accent = isDone ? '#00ff7a' : isErr ? '#ff4444' : '#00e8c8';
  const label  = isDone ? 'Terminé ✓' : isErr ? 'Rejeté ✕' : 'En cours…';
  const name   = trackedOrder.serviceName || 'Commande';
  const short  = name.length > 22 ? name.slice(0, 20) + '…' : name;

  return (
    <>
      <style>{`
        @keyframes ob-pulse {
          0%,100% { box-shadow: 0 4px 24px ${accent}40, 0 2px 8px rgba(0,0,0,0.6); }
          50%      { box-shadow: 0 4px 32px ${accent}70, 0 2px 8px rgba(0,0,0,0.6); }
        }
        @keyframes ob-bar {
          0%   { background-position: 0 0; }
          100% { background-position: 24px 0; }
        }
        .ob-pill { transition: transform 0.15s, box-shadow 0.3s; }
        .ob-pill:hover { transform: translateY(-2px) !important; }
        .ob-pill:hover .ob-x { opacity:1 !important; }
      `}</style>

      <div
        className="ob-pill"
        onClick={expandBubble}
        title="Voir la progression de la commande"
        style={{
          position: 'fixed',
          bottom: '96px',
          right: '16px',
          zIndex: 190,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          padding: '8px 12px 8px 10px',
          borderRadius: '50px',
          background: 'rgba(6,9,28,0.96)',
          border: `1px solid ${accent}50`,
          backdropFilter: 'blur(12px)',
          animation: !isDone && !isErr ? `ob-pulse 2.4s ease-in-out infinite` : `ob-pulse 1s ease-in-out 1`,
          userSelect: 'none',
        }}
      >
        {/* Mini ring SVG */}
        <svg width="36" height="36" style={{ flexShrink: 0 }}>
          <circle cx="18" cy="18" r={R} fill="none" stroke={`${accent}22`} strokeWidth="4" />
          <circle
            cx="18" cy="18" r={R}
            fill="none"
            stroke={accent}
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={CIRC}
            strokeDashoffset={CIRC * (1 - percent / 100)}
            transform="rotate(-90 18 18)"
            style={{
              transition: 'stroke-dashoffset 0.8s cubic-bezier(.4,0,.2,1)',
              filter: `drop-shadow(0 0 3px ${accent}90)`,
            }}
          />
          <text
            x="18" y="22"
            textAnchor="middle"
            fill="#fff"
            fontSize="9"
            fontWeight="bold"
            fontFamily="'Space Mono','Courier New',monospace"
          >{percent}%</text>
        </svg>

        {/* Texte */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1px', minWidth: 0 }}>
          <span style={{ color: '#cce', fontSize: '11px', fontWeight: 600, whiteSpace: 'nowrap', maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {short}
          </span>
          <span style={{ color: accent, fontSize: '9px', letterSpacing: '0.5px', fontFamily: "'Space Mono',monospace" }}>
            {label}
          </span>

          {/* Barre de progression */}
          <div style={{ marginTop: '3px', width: '100%', height: '3px', borderRadius: '2px', background: `${accent}20`, overflow: 'hidden' }}>
            <div style={{
              height: '100%',
              width: `${percent}%`,
              borderRadius: '2px',
              background: accent,
              boxShadow: `0 0 6px ${accent}80`,
              transition: 'width 0.8s cubic-bezier(.4,0,.2,1)',
              ...(!isDone && !isErr ? {
                backgroundImage: `repeating-linear-gradient(90deg, transparent, transparent 8px, rgba(255,255,255,0.15) 8px, rgba(255,255,255,0.15) 12px)`,
                animation: 'ob-bar 0.6s linear infinite',
              } : {}),
            }} />
          </div>
        </div>

        {/* Bouton fermer */}
        <button
          className="ob-x"
          onClick={(e) => { e.stopPropagation(); dismissTracking(); }}
          title="Fermer"
          style={{
            flexShrink: 0,
            width: '20px', height: '20px', borderRadius: '50%',
            background: 'rgba(255,68,68,0.15)',
            border: '1px solid rgba(255,68,68,0.4)',
            color: '#ff8888',
            cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            opacity: 0.6,
            transition: 'opacity 0.2s',
            marginLeft: '2px',
          }}
        >
          <X size={10} />
        </button>
      </div>
    </>
  );
}
