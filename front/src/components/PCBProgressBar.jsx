// src/components/PCBProgressBar.jsx
// Barre de progression style circuit imprimé — boîtiers CI réalistes

const STEPS = [
  { ref: 'U1', label: 'REÇUE',      desc: 'Enregistrée'  },
  { ref: 'U2', label: 'ENVOI',      desc: 'API appelée'   },
  { ref: 'U3', label: 'SOUMISE',    desc: 'Transmise'     },
  { ref: 'U4', label: 'TRAITEMENT', desc: 'En cours'      },
  { ref: 'U5', label: 'LIVRÉE',     desc: 'Code envoyé'   },
];

const STATE_IDX = {
  queued: 0, placing: 1, submitted: 2,
  processing: 3, success: 4,
  rejected: 3, failed: 3, error: 3, unknown: 0,
};

function statusToProviderState(status) {
  if (!status) return 'processing';
  const s = status.toLowerCase();
  if (s === 'terminé'  || s === 'completed') return 'success';
  if (s === 'annulé'   || s === 'cancelled') return 'rejected';
  return 'processing';
}

const PINS = 3;

/* % affiché : chaque étape terminée = 20 %, l'étape active = +10 % */
function calcPercent(idx, isDone, isErr) {
  if (isDone) return 100;
  const base = idx * 20;
  return isErr ? base : base + 10;
}

export default function PCBProgressBar({ providerState: raw, status }) {
  const state   = raw || statusToProviderState(status);
  const isErr   = state === 'rejected' || state === 'failed' || state === 'error';
  const isDone  = state === 'success';
  const idx     = STATE_IDX[state] ?? 0;
  const percent = calcPercent(idx, isDone, isErr);

  const statusLabel = isDone ? '✓ SUCCÈS' : isErr ? '✕ REJETÉ' : '◈ EN TRAITEMENT';
  const statusColor = isDone ? '#00ff7a' : isErr ? '#ff4444' : '#00e070';
  const barColor    = isDone ? '#00cc55' : isErr ? '#ff4444' : '#00e8c8';

  const chipColor = (done, active, err) => {
    if (err)    return { border:'#ff4444', bg:'#1a0505', pin:'#ff4444', ref:'#ffaaaa', shadow:'rgba(255,60,60,0.35)', indicator:'✕', indColor:'#ff4444' };
    if (done)   return { border:'#00cc55', bg:'#051a0c', pin:'#00cc55', ref:'#aaffcc', shadow:'rgba(0,200,80,0.30)',  indicator:'✓', indColor:'#00ff70' };
    if (active) return { border:'#00e8c8', bg:'#031a18', pin:'#00e8c8', ref:'#aafff0', shadow:'rgba(0,232,200,0.40)', indicator:'◈', indColor:'#00ffd0' };
    return       { border:'#1a2a3a', bg:'#070c14', pin:'#1a2a3a', ref:'#2a3a4a', shadow:'none',                      indicator:'○', indColor:'#1a2a3a' };
  };

  return (
    <div style={{
      background: 'linear-gradient(145deg, #06091c 0%, #07101a 100%)',
      backgroundImage: `
        linear-gradient(rgba(0,180,80,0.025) 1px, transparent 1px),
        linear-gradient(90deg, rgba(0,180,80,0.025) 1px, transparent 1px)
      `,
      backgroundSize: '12px 12px',
      border: '1px solid #0f1e30',
      borderRadius: '12px',
      padding: '14px 16px 12px',
      fontFamily: "'Space Mono','Courier New',monospace",
      userSelect: 'none',
      overflow: 'hidden',
      position: 'relative',
      boxShadow: '0 2px 24px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.03)',
    }}>
      <style>{`
        @keyframes pcb-pulse  { 0%,100%{opacity:1} 50%{opacity:.25} }
        @keyframes pcb-err    { 0%,100%{opacity:1} 50%{opacity:.35} }
        @keyframes pcb-travel { 0%{background-position:0% 0} 100%{background-position:100% 0} }
        @keyframes pcb-scan   {
          0%   { transform:translateX(-100%); opacity:.6; }
          100% { transform:translateX(500%);  opacity:0; }
        }
        @keyframes pcb-fill {
          from { width: 0% }
        }
        .pcb-scanline {
          position:absolute; top:0; left:0; width:20%; height:100%;
          background:linear-gradient(90deg,transparent,rgba(0,232,200,0.04),transparent);
          pointer-events:none;
          animation:pcb-scan 3s linear infinite;
        }
      `}</style>

      <div className="pcb-scanline" />

      {/* ── Titre + statut ── */}
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'10px' }}>
        <span style={{ color:'#ffffff', fontSize:'9px', letterSpacing:'1.5px', fontWeight:'bold', textTransform:'uppercase' }}>
          La progression de votre commande
        </span>
        <span style={{
          color: statusColor, fontSize:'8px', letterSpacing:'1.2px', fontWeight:'bold',
          animation: !isDone && !isErr ? 'pcb-pulse 1.6s ease-in-out infinite' : undefined,
        }}>
          {statusLabel}
        </span>
      </div>

      {/* ── Barre de pourcentage ── */}
      <div style={{ marginBottom:'14px' }}>
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'5px' }}>
          <span style={{ color:'#8899aa', fontSize:'7px', letterSpacing:'1px' }}>
            PROGRESSION
          </span>
          <span style={{
            color: barColor,
            fontSize:'16px',
            fontWeight:'bold',
            letterSpacing:'-0.5px',
            textShadow: `0 0 10px ${barColor}80`,
          }}>
            {percent}%
          </span>
        </div>

        {/* Rail de la barre */}
        <div style={{
          position:'relative', width:'100%', height:'6px',
          background:'#0d1a28',
          borderRadius:'3px',
          border:'1px solid #1a2a3a',
          overflow:'hidden',
        }}>
          {/* Remplissage */}
          <div style={{
            position:'absolute', top:0, left:0,
            height:'100%',
            width:`${percent}%`,
            background: isDone
              ? 'linear-gradient(90deg,#00cc55,#00ff7a)'
              : isErr
                ? 'linear-gradient(90deg,#cc2222,#ff4444)'
                : 'linear-gradient(90deg,#00aa44,#00e8c8)',
            borderRadius:'3px',
            boxShadow: `0 0 8px ${barColor}80`,
            transition:'width 0.8s cubic-bezier(.4,0,.2,1)',
            animation: 'pcb-fill 0.8s cubic-bezier(.4,0,.2,1) both',
          }} />
          {/* Segments de grille sur la barre */}
          {[20,40,60,80].map((p) => (
            <div key={p} style={{
              position:'absolute', top:0, left:`${p}%`,
              width:'1px', height:'100%',
              background:'rgba(0,0,0,0.4)',
            }} />
          ))}
        </div>

        {/* Graduations */}
        <div style={{ display:'flex', justifyContent:'space-between', marginTop:'3px' }}>
          {[0,25,50,75,100].map((p) => (
            <span key={p} style={{ color:'#2a3a4a', fontSize:'6px', letterSpacing:'0' }}>{p}%</span>
          ))}
        </div>
      </div>

      {/* ── Nodes + Traces ── */}
      <div style={{ display:'flex', alignItems:'center', paddingBottom:'4px' }}>
        {STEPS.map((step, i) => {
          const done   = i < idx || isDone;
          const active = i === idx && !isDone;
          const err    = isErr && i === idx;
          const future = !done && !active && !err;
          const c      = chipColor(done, active, err);

          const traceBg = done
            ? '#00aa44'
            : active
              ? 'repeating-linear-gradient(90deg,#00e8c8 0%,#00aa44 25%,#00e8c8 50%)'
              : '#101c28';
          const traceGlow = done
            ? '0 0 4px rgba(0,180,80,0.4)'
            : active ? '0 0 8px rgba(0,232,200,0.6)' : 'none';

          return (
            <div key={i} style={{ display:'flex', alignItems:'center', flex: i < STEPS.length - 1 ? '1 1 auto' : '0 0 auto' }}>

              {/* ── Boîtier CI ── */}
              <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:'3px', flexShrink:0 }}>

                {/* Indicateur ✓ / ✕ / ◈ / ○ */}
                <div style={{
                  fontSize:'12px', fontWeight:'bold', color: c.indColor, lineHeight:1,
                  animation: active ? 'pcb-pulse 1.4s ease-in-out infinite' : err ? 'pcb-err 0.4s ease-in-out infinite' : undefined,
                  textShadow: (done || active || err) ? `0 0 8px ${c.indColor}` : 'none',
                }}>
                  {c.indicator}
                </div>

                {/* Boîtier IC + pattes */}
                <div style={{ display:'flex', alignItems:'center', gap:'2px' }}>

                  {/* Pattes gauches */}
                  <div style={{ display:'flex', flexDirection:'column', gap:'4px' }}>
                    {Array.from({ length: PINS }).map((_, p) => (
                      <div key={p} style={{
                        width:'6px', height:'2px',
                        background: (done || active || err) ? c.pin : '#10202e',
                        borderRadius:'1px',
                        boxShadow: (done || active) ? `0 0 3px ${c.pin}80` : 'none',
                      }} />
                    ))}
                  </div>

                  {/* Corps CI */}
                  <div style={{
                    border:`1.5px solid ${c.border}`,
                    borderRadius:'4px',
                    background: c.bg,
                    padding:'4px 7px 5px',
                    textAlign:'center',
                    minWidth:'58px',
                    position:'relative',
                    animation: active ? 'pcb-pulse 1.6s ease-in-out infinite' : err ? 'pcb-err 0.4s ease-in-out infinite' : undefined,
                    boxShadow: (done || active || err) ? `0 0 10px ${c.shadow}` : 'none',
                  }}>
                    {/* Encoche orientation */}
                    <div style={{
                      position:'absolute', top:'-1px', left:'50%', transform:'translateX(-50%)',
                      width:'8px', height:'4px', borderRadius:'0 0 4px 4px',
                      background: c.border,
                      opacity: (done || active || err) ? 0.9 : 0.15,
                    }} />

                    {/* Référence */}
                    <div style={{ color: c.ref, fontSize:'7px', letterSpacing:'0.6px', marginBottom:'1px', marginTop:'2px' }}>
                      {step.ref}
                    </div>

                    {/* Séparateur */}
                    <div style={{ borderTop:`1px solid ${c.border}50`, marginBottom:'2px', opacity:(done||active||err)?0.7:0.15 }} />

                    {/* Label */}
                    <div style={{ color:'#ffffff', fontSize:'7px', fontWeight:'bold', letterSpacing:'0.4px', whiteSpace:'nowrap', opacity:(done||active||err)?1:0.25 }}>
                      {step.label}
                    </div>
                  </div>

                  {/* Pattes droites */}
                  <div style={{ display:'flex', flexDirection:'column', gap:'4px' }}>
                    {Array.from({ length: PINS }).map((_, p) => (
                      <div key={p} style={{
                        width:'6px', height:'2px',
                        background: (done || active || err) ? c.pin : '#10202e',
                        borderRadius:'1px',
                        boxShadow: (done || active) ? `0 0 3px ${c.pin}80` : 'none',
                      }} />
                    ))}
                  </div>
                </div>

                {/* Description */}
                <div style={{
                  color:'#ffffff', fontSize:'7px', letterSpacing:'0.3px', whiteSpace:'nowrap',
                  opacity:(done||active||err)?0.75:0.2,
                }}>
                  {step.desc}
                </div>
              </div>

              {/* ── Trace PCB ── */}
              {i < STEPS.length - 1 && (
                <div style={{
                  flex:'1 1 auto', height:'2px',
                  background: traceBg,
                  backgroundSize: active ? '200% 100%' : '100% 100%',
                  animation: active ? 'pcb-travel 0.8s linear infinite' : undefined,
                  margin:'0 1px',
                  marginBottom:'22px',
                  boxShadow: traceGlow,
                  opacity: future ? 0.2 : 1,
                  borderRadius:'1px',
                }} />
              )}
            </div>
          );
        })}
      </div>

      {/* ── Pied de page ── */}
      <div style={{ borderTop:'1px solid #0d1a28', marginTop:'6px', paddingTop:'5px', display:'flex', justifyContent:'space-between' }}>
        <span style={{ color:'#6a7a8a', fontSize:'7px', letterSpacing:'1px' }}>
          ÉTAPE {idx + 1} / {STEPS.length}
        </span>
        <span style={{ color:'#6a7a8a', fontSize:'7px', letterSpacing:'1px' }}>
          VCC: 3.3V  GND
        </span>
      </div>
    </div>
  );
}
