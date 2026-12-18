// src/components/OrderProgressModal.jsx
import { useEffect, useCallback } from 'react';
import { X, Minus, ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import PCBProgressBar from './PCBProgressBar';
import { useOrderTracking } from '../context/OrderTrackingContext';
import orderService from '../services/orderService';
import { useAccountPath } from '../hooks/useAccountPath';

const POLL_MS = 6000;
const TERMINAL = new Set(['Terminé', 'Annulé', 'Remboursé', 'Échoué', 'Rejeté', 'success', 'rejected', 'failed']);

export default function OrderProgressModal() {
  const base = useAccountPath();
  const { trackedOrder, modalOpen, minimizeModal, dismissTracking, updateOrder } = useOrderTracking();

  /* ── Polling ── */
  const poll = useCallback(async () => {
    if (!trackedOrder?._id) return;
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
  }, [trackedOrder?._id, updateOrder]);

  useEffect(() => {
    if (!modalOpen || !trackedOrder) return;
    poll();
    if (TERMINAL.has(trackedOrder.status) || TERMINAL.has(trackedOrder.providerState)) return;
    const id = setInterval(poll, POLL_MS);
    return () => clearInterval(id);
  }, [modalOpen, trackedOrder?._id, trackedOrder?.status, trackedOrder?.providerState, poll]);

  if (!modalOpen || !trackedOrder) return null;

  const isDone = trackedOrder.status === 'Terminé' || trackedOrder.providerState === 'success';
  const isErr  = ['Annulé','Remboursé','Échoué','Rejeté'].includes(trackedOrder.status)
              || ['rejected','failed','error'].includes(trackedOrder.providerState);

  return (
    <div
      style={{ position:'fixed', inset:0, zIndex:200, display:'flex', alignItems:'center', justifyContent:'center',
               background:'rgba(0,0,0,0.75)', backdropFilter:'blur(6px)' }}
      onClick={(e) => { if (e.target === e.currentTarget) minimizeModal(); }}
    >
      <div style={{
        width:'100%', maxWidth:'520px', margin:'16px',
        background:'linear-gradient(145deg,#06091c,#07101a)',
        border:'1px solid #0f1e30',
        borderRadius:'16px',
        boxShadow:'0 8px 48px rgba(0,0,0,0.8)',
        overflow:'hidden',
        fontFamily:"'Space Mono','Courier New',monospace",
      }}>

        {/* ── Barre supérieure ── */}
        <div style={{
          display:'flex', alignItems:'center', justifyContent:'space-between',
          padding:'14px 16px 12px',
          borderBottom:'1px solid #0f1e30',
        }}>
          <div style={{ display:'flex', flexDirection:'column', gap:'2px' }}>
            <span style={{ color:'#ffffff', fontSize:'11px', fontWeight:'bold', letterSpacing:'0.5px' }}>
              {trackedOrder.serviceName || 'Commande en cours'}
            </span>
            <span style={{ color:'#4a5a6a', fontSize:'9px', letterSpacing:'1px' }}>
              #{trackedOrder._id?.slice(-8).toUpperCase()}
            </span>
          </div>
          <div style={{ display:'flex', gap:'6px' }}>
            {/* Réduire en bulle */}
            <button
              onClick={minimizeModal}
              title="Réduire"
              style={{
                width:'28px', height:'28px', borderRadius:'8px',
                background:'rgba(255,255,255,0.05)',
                border:'1px solid rgba(255,255,255,0.08)',
                color:'#8899aa', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center',
              }}
            >
              <Minus size={14} />
            </button>
            {/* Fermer = réduire en bulle ; dismiss via le × de la bulle */}
            <button
              onClick={minimizeModal}
              title="Réduire en bulle"
              style={{
                width:'28px', height:'28px', borderRadius:'8px',
                background:'rgba(255,255,255,0.05)',
                border:'1px solid rgba(255,255,255,0.08)',
                color:'#8899aa', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center',
              }}
            >
              <X size={14} />
            </button>
          </div>
        </div>

        {/* ── Corps ── */}
        <div style={{ padding:'16px' }}>
          <PCBProgressBar
            providerState={trackedOrder.providerState}
            status={trackedOrder.status}
          />

          {/* Résultat si terminé */}
          {isDone && trackedOrder.result && (
            <div style={{
              marginTop:'12px', padding:'10px 14px',
              background:'rgba(0,200,80,0.07)',
              border:'1px solid rgba(0,200,80,0.2)',
              borderRadius:'10px',
            }}>
              <div style={{ color:'#00ff7a', fontSize:'9px', letterSpacing:'1px', marginBottom:'4px' }}>
                RÉSULTAT
              </div>
              <div style={{ color:'#ffffff', fontSize:'11px', wordBreak:'break-all' }}>
                {trackedOrder.result}
              </div>
            </div>
          )}

          {/* Lien vers le détail */}
          <div style={{ marginTop:'12px', textAlign:'right' }}>
            <Link
              to={`${base}/orders/${trackedOrder._id}`}
              onClick={minimizeModal}
              style={{
                display:'inline-flex', alignItems:'center', gap:'4px',
                color:'#00e8c8', fontSize:'9px', letterSpacing:'0.8px', textDecoration:'none',
              }}
            >
              Voir le détail <ExternalLink size={10} />
            </Link>
          </div>
        </div>

        {/* ── Pied ── */}
        {!isDone && !isErr && (
          <div style={{
            padding:'8px 16px', borderTop:'1px solid #0f1e30',
            display:'flex', alignItems:'center', gap:'6px',
          }}>
            <div style={{
              width:'6px', height:'6px', borderRadius:'50%', background:'#00e8c8',
              animation:'pcb-pulse 1.6s ease-in-out infinite',
              boxShadow:'0 0 6px #00e8c880',
            }} />
            <span style={{ color:'#4a6a5a', fontSize:'8px', letterSpacing:'1px' }}>
              Mise à jour automatique toutes les {POLL_MS / 1000}s
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
