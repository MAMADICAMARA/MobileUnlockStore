const SIGNAL_CENTER = { x: 1600, y: 0 };

const WAVE_RADII = [160, 320, 480, 640, 800, 960, 1120, 1280, 1440];

const SIGNAL_NODES = [
  { x: 1184, y: 240, active: true, delay: '0s' },
  { x: 1141, y: 655, active: false, delay: '0s' },
  { x: 548, y: 383, active: true, delay: '2s' },
  { x: 1434, y: 618, active: false, delay: '0s' },
];

const clampIntensity = (intensity) =>
  Math.min(1.5, Math.max(0.5, Number.isFinite(intensity) ? intensity : 1));

const BackgroundSignal = ({ intensity = 1, animated = true, className = '' }) => {
  const effectiveIntensity = clampIntensity(intensity);

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 z-0 overflow-hidden ${className}`}
    >
      <div className="absolute inset-0" style={{ backgroundColor: 'var(--sig-bg)' }} />

      <div className="sig-halos absolute inset-0" />

      <svg
        viewBox="0 0 1600 900"
        preserveAspectRatio="xMaxYMin slice"
        width="100%"
        height="100%"
        className="absolute inset-0"
      >
        {WAVE_RADII.map((radius, index) => {
          const opacity = (0.14 - (index * 0.10) / 8) * effectiveIntensity;

          return (
            <circle
              key={radius}
              className="sig-wave-line"
              style={{ '--sig-wave-opacity': opacity }}
              cx={SIGNAL_CENTER.x}
              cy={SIGNAL_CENTER.y}
              r={radius}
              fill="none"
              stroke="var(--sig-line)"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
              opacity={opacity}
              strokeDasharray={(index + 1) % 3 === 0 ? '2 10' : undefined}
            />
          );
        })}

        {SIGNAL_NODES.map(({ x, y, active, delay }) => (
          <g key={`${x}-${y}`}>
            {active && animated && (
              <circle
                cx={x}
                cy={y}
                r="14"
                fill="none"
                stroke="var(--sig-node)"
                className="sig-pulse-ring"
                style={{ animationDelay: delay }}
              />
            )}
            <circle cx={x} cy={y} r="3" fill="var(--sig-node)" />
          </g>
        ))}
      </svg>

      <div className="sig-point-grid absolute inset-0" />
      <div className="sig-bottom-fade absolute inset-x-0 bottom-0 h-1/4" />
    </div>
  );
};

export default BackgroundSignal;
