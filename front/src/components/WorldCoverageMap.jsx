// src/components/WorldCoverageMap.jsx
import { Globe } from 'lucide-react';

const BEAMS = [
  { d: 'M 227.2,74 C 227.2,120 98.9,123.8 98.9,193.8',  ex: 98.9,  ey: 193.8, dur: 2.2, delay: 0   },
  { d: 'M 241.8,74 C 241.8,120 157.2,138.4 157.2,208.4', ex: 157.2, ey: 208.4, dur: 2.5, delay: 0.4 },
  { d: 'M 253.5,74 C 253.5,120 204.0,118.1 204.0,188.1', ex: 204.0, ey: 188.1, dur: 2.8, delay: 0.7 },
  { d: 'M 258.1,74 C 258.1,120 222.4,90.1 222.4,160.1',  ex: 222.4, ey: 160.1, dur: 3.0, delay: 0.3, gold: true },
  { d: 'M 263.9,74 C 263.9,120 245.4,181.4 245.4,251.4', ex: 245.4, ey: 251.4, dur: 2.3, delay: 1.1 },
  { d: 'M 276.3,74 C 276.3,120 295.3,113.1 295.3,183.1', ex: 295.3, ey: 183.1, dur: 2.7, delay: 0.9 },
  { d: 'M 280.5,74 C 280.5,120 311.8,172.9 311.8,242.9', ex: 311.8, ey: 242.9, dur: 3.1, delay: 0.5 },
  { d: 'M 289.3,74 C 289.3,120 347.1,81.6 347.1,151.6',  ex: 347.1, ey: 151.6, dur: 3.4, delay: 1.3, gold: true },
  { d: 'M 299.8,74 C 299.8,120 389.2,136.5 389.2,206.5', ex: 389.2, ey: 206.5, dur: 3.7, delay: 0.2 },
  { d: 'M 296.9,74 C 296.9,120 377.7,181.4 377.7,251.4', ex: 377.7, ey: 251.4, dur: 2.9, delay: 1.6 },
  { d: 'M 317.6,74 C 317.6,120 460.2,143.0 460.2,213.0', ex: 460.2, ey: 213.0, dur: 3.2, delay: 0.8 },
];

const WorldCoverageMap = () => {
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  return (
    <div
      className="rounded-2xl"
      style={{
        background: 'rgba(6,214,245,0.04)',
        border: '1px solid rgba(6,214,245,0.12)',
        padding: 16,
      }}
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-1.5">
          <Globe className="w-3.5 h-3.5" style={{ color: '#06d6f5' }} />
          <span
            style={{
              fontSize: 11,
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              color: '#06d6f5',
            }}
          >
            Couverture Mondiale
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1">
            <span style={{ fontSize: 15, fontWeight: 700, color: '#fff' }}>50+</span>
            <span style={{ fontSize: 11, color: '#64748b' }}>pays</span>
          </span>
          <span className="flex items-center gap-1">
            <span style={{ fontSize: 15, fontWeight: 700, color: '#fff' }}>12k+</span>
            <span style={{ fontSize: 11, color: '#64748b' }}>clients</span>
          </span>
        </div>
      </div>

      {/* Image + SVG overlay */}
      <div
        className="relative w-full overflow-hidden"
        style={{ aspectRatio: '540/268', borderRadius: 10 }}
      >
        <img
          src="/images/couverture_mondiale.webp"
          alt="Couverture mondiale"
          className="absolute inset-0 w-full h-full object-cover"
          style={{ opacity: 1 }}
          loading="lazy"
        />

        <svg
          viewBox="0 0 540 268"
          className="absolute inset-0 w-full h-full"
          style={{ pointerEvents: 'none' }}
          aria-hidden="true"
        >
          <defs>
            {BEAMS.map((b, i) => (
              <path key={`bp-${i}`} id={`beam-path-${i}`} d={b.d} fill="none" />
            ))}
          </defs>

          {/* Pulsing halo at source */}
          {!prefersReducedMotion && (
            <circle cx="270" cy="62" r="6" fill="none" stroke="#22d3ee" strokeOpacity="0.5">
              <animate
                attributeName="r"
                values="4;10;4"
                dur="2s"
                repeatCount="indefinite"
              />
              <animate
                attributeName="stroke-opacity"
                values="0.6;0;0.6"
                dur="2s"
                repeatCount="indefinite"
              />
            </circle>
          )}
          <circle cx="270" cy="62" r="3" fill="#22d3ee" fillOpacity="0.9" />

          {BEAMS.map((b, i) => (
            <g key={`beam-${i}`}>
              {/* Dashed beam line */}
              <path
                d={b.d}
                fill="none"
                stroke="#22d3ee"
                strokeOpacity="0.35"
                strokeWidth="1"
                strokeDasharray="4 6"
              >
                {!prefersReducedMotion && (
                  <animate
                    attributeName="stroke-dashoffset"
                    from="20"
                    to="0"
                    dur="1s"
                    repeatCount="indefinite"
                  />
                )}
              </path>

              {/* Moving dot */}
              {!prefersReducedMotion && (
                <circle r="2.2" fill={b.gold ? '#f59e0b' : '#a5f3fc'}>
                  <animateMotion
                    dur={`${b.dur}s`}
                    begin={`${b.delay}s`}
                    repeatCount="indefinite"
                  >
                    <mpath href={`#beam-path-${i}`} />
                  </animateMotion>
                  <animate
                    attributeName="opacity"
                    values="0;1;1;0"
                    keyTimes="0;0.1;0.85;1"
                    dur={`${b.dur}s`}
                    begin={`${b.delay}s`}
                    repeatCount="indefinite"
                  />
                </circle>
              )}

              {/* Arrival dot */}
              <circle
                cx={b.ex}
                cy={b.ey}
                r="2"
                fill={b.gold ? '#f59e0b' : '#22d3ee'}
                fillOpacity="0.8"
              />

              {/* Arrival ring */}
              {!prefersReducedMotion && (
                <circle
                  cx={b.ex}
                  cy={b.ey}
                  r="3"
                  fill="none"
                  stroke={b.gold ? '#f59e0b' : '#22d3ee'}
                  strokeWidth="1"
                >
                  <animate
                    attributeName="r"
                    values="3;10;3"
                    dur={`${b.dur}s`}
                    begin={`${b.delay + b.dur * 0.85}s`}
                    repeatCount="indefinite"
                  />
                  <animate
                    attributeName="opacity"
                    values="0.8;0;0.8"
                    dur={`${b.dur}s`}
                    begin={`${b.delay + b.dur * 0.85}s`}
                    repeatCount="indefinite"
                  />
                </circle>
              )}
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
};

export default WorldCoverageMap;
