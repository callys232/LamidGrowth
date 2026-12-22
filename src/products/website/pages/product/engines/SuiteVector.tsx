import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import './suite-vector.css';

/**
 * An animated illustration of what each suite does, drawn in the suite's accent colour
 * (--card-accent from the card). Animations only run while the card is on screen and are
 * switched off for people who prefer reduced motion.
 */
export function SuiteVector({ suite }: { suite: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || !('IntersectionObserver' in window)) {
      setLive(true);
      return undefined;
    }
    const io = new IntersectionObserver(([entry]) => setLive(entry.isIntersecting), {
      threshold: 0.2,
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const Art = ART[suite] ?? ART.strategy;
  return (
    <div ref={ref} className="sv" data-live={live ? 'true' : undefined} aria-hidden="true">
      <svg viewBox="0 0 320 200" role="presentation">
        <defs>
          <pattern id={`sv-grid-${suite}`} width="16" height="16" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="0.9" className="sv-grid-dot" />
          </pattern>
        </defs>
        <rect width="320" height="200" fill={`url(#sv-grid-${suite})`} />
        <Art />
      </svg>
    </div>
  );
}

const d = (i: number) => ({ '--d': `${i * 0.18}s` }) as CSSProperties;

/** Strategy — three horizons and a route that reaches the goal. */
function Strategy() {
  const route = 'M34 168 C 92 160, 112 104, 168 100 S 248 64, 282 40';
  return (
    <g>
      <path className="sv-soft" d="M20 190 A 170 170 0 0 1 190 20" />
      <path className="sv-soft" d="M20 190 A 230 230 0 0 1 250 -40" />
      <path className="sv-soft" d="M20 190 A 290 290 0 0 1 310 -100" />
      <text className="sv-label" x="58" y="150">Now</text>
      <text className="sv-label" x="132" y="76">Next</text>
      <text className="sv-label" x="226" y="24">Later</text>
      <path className="sv-line sv-draw" d={route} pathLength={1} />
      <circle className="sv-node" cx="34" cy="168" r="5" />
      <circle className="sv-node sv-pop" cx="168" cy="100" r="5" style={d(3)} />
      <g className="sv-pop" style={d(5)}>
        <line className="sv-line" x1="282" y1="40" x2="282" y2="12" />
        <path className="sv-fill" d="M282 12 L302 18 L282 25 Z" />
      </g>
      <circle className="sv-runner" r="5" style={{ offsetPath: `path('${route}')` } as CSSProperties} />
    </g>
  );
}

/** Decisions — one question, options scored, the best one chosen. */
function Decisions() {
  const opts = [
    { y: 50, w: 52 },
    { y: 100, w: 86, best: true },
    { y: 150, w: 34 },
  ];
  return (
    <g>
      {opts.map((o, i) => (
        <path
          key={o.y}
          className={`sv-draw ${o.best ? 'sv-line' : 'sv-mute-line'}`}
          d={`M52 100 C 90 100, 100 ${o.y}, 132 ${o.y}`}
          pathLength={1}
          style={d(i)}
        />
      ))}
      <circle className="sv-node" cx="46" cy="100" r="9" />
      <text className="sv-glyph" x="46" y="104">?</text>
      {opts.map((o, i) => (
        <g key={`o${o.y}`}>
          <rect className={o.best ? 'sv-card sv-card-best' : 'sv-card'} x="132" y={o.y - 14} width="112" height="28" rx="8" />
          <rect className="sv-track" x="142" y={o.y - 3} width="92" height="6" rx="3" />
          <rect
            className={`sv-grow ${o.best ? 'sv-fill' : 'sv-mute-fill'}`}
            x="142"
            y={o.y - 3}
            width={o.w}
            height="6"
            rx="3"
            style={d(i + 2)}
          />
        </g>
      ))}
      <path className="sv-line sv-draw" d="M244 100 L 272 100" pathLength={1} style={d(5)} />
      <circle className="sv-fill sv-pop" cx="288" cy="100" r="15" style={d(6)} />
      <path className="sv-check sv-draw" d="M281 100 l5 5 l9 -10" pathLength={1} style={d(7)} />
    </g>
  );
}

/** Operations — work flows through plan, run, check, improve, and loops back. */
function Operations() {
  const steps = ['Plan', 'Run', 'Check', 'Improve'];
  const flow = 'M30 88 L 290 88';
  const loop = 'M290 112 C 290 170, 30 170, 30 112';
  return (
    <g>
      <path className="sv-mute-line" d={flow} />
      <path className="sv-soft sv-dash-move" d={loop} />
      {[0, 1, 2].map((i) => (
        <circle
          key={i}
          className="sv-runner sv-runner-flow"
          r="4"
          style={{ offsetPath: `path('${flow}')`, '--d': `${i * -1.3}s` } as CSSProperties}
        />
      ))}
      {steps.map((s, i) => (
        <g key={s} className="sv-pop" style={d(i)}>
          <rect className="sv-card" x={14 + i * 74} y="70" width="68" height="36" rx="9" />
          <text className="sv-label sv-center" x={48 + i * 74} y="92">
            {s}
          </text>
        </g>
      ))}
      <circle
        className="sv-runner sv-runner-slow"
        r="4"
        style={{ offsetPath: `path('${loop}')` } as CSSProperties}
      />
      <text className="sv-label sv-center" x="160" y="164">Learn and repeat</text>
    </g>
  );
}

/** Risk & Governance — a likelihood × impact matrix, the top risk flagged, controls in place. */
function Risk() {
  const levels = [
    [1, 1, 2, 2],
    [1, 2, 2, 3],
    [2, 2, 3, 4],
    [2, 3, 4, 4],
  ];
  return (
    <g>
      {levels.map((row, r) =>
        row.map((lvl, c) => (
          <rect
            key={`${r}-${c}`}
            className={`sv-cell sv-pop sv-lvl-${lvl}${r === 3 && c === 3 ? ' sv-hot' : ''}`}
            x={34 + c * 40}
            y={150 - r * 34}
            width="34"
            height="28"
            rx="5"
            style={d((r + c) * 0.6)}
          />
        )),
      )}
      <text className="sv-label" x="34" y="194">Impact →</text>
      <text className="sv-label" x="10" y="60" transform="rotate(-90 10 60)">Likelihood →</text>
      <path
        className="sv-card sv-pop"
        d="M250 40 L 288 54 V 92 C 288 120, 270 136, 250 146 C 230 136, 212 120, 212 92 V 54 Z"
        style={d(4)}
      />
      <path className="sv-check sv-check-accent sv-draw" d="M236 92 l10 10 l18 -22" pathLength={1} style={d(6)} />
      <text className="sv-label sv-center" x="250" y="170">Controls on</text>
    </g>
  );
}

/** Finance — cash by month, the forecast ahead, and the trough spotted early. */
function Finance() {
  const bars = [62, 74, 58, 80, 70, 88];
  const actual = 'M30 110 L 66 96 L 102 118 L 138 84 L 174 100';
  const forecast = 'M174 100 L 210 132 L 246 146 L 282 112';
  return (
    <g>
      <line className="sv-axis" x1="24" y1="170" x2="300" y2="170" />
      {bars.map((h, i) => (
        <rect
          key={i}
          className="sv-bar sv-grow-y"
          x={20 + i * 36}
          y={170 - h}
          width="20"
          height={h}
          rx="4"
          style={d(i)}
        />
      ))}
      <path className="sv-band sv-pop" d="M174 100 L 210 118 L 246 128 L 282 96 L 282 128 L 246 162 L 210 146 Z" style={d(6)} />
      <path className="sv-line sv-draw" d={actual} pathLength={1} style={d(2)} />
      <path className="sv-line sv-dashed sv-draw" d={forecast} pathLength={1} style={d(5)} />
      <circle className="sv-warn sv-pulse" cx="246" cy="146" r="6" />
      <g className="sv-pop" style={d(8)}>
        <rect className="sv-tag" x="196" y="16" width="100" height="24" rx="12" />
        <text className="sv-label sv-center sv-tag-text" x="246" y="32">Trough in 6 wks</text>
      </g>
      <line className="sv-mute-line" x1="246" y1="40" x2="246" y2="138" strokeDasharray="3 4" />
    </g>
  );
}

/** Growth & Change — adoption climbing an S-curve, milestone by milestone. */
function Growth() {
  const curve = 'M28 168 C 110 168, 120 40, 292 36';
  return (
    <g>
      <line className="sv-axis" x1="24" y1="176" x2="300" y2="176" />
      <path className="sv-soft" d="M28 168 C 110 168, 120 40, 292 36 L 292 176 L 28 176 Z" />
      <path className="sv-line sv-draw" d={curve} pathLength={1} />
      {[
        [72, 160, 'Pilot'],
        [140, 104, 'Adopt'],
        [232, 44, 'Scale'],
      ].map(([x, y, t], i) => (
        <g key={t as string} className="sv-pop" style={d(i * 2 + 2)}>
          <circle className="sv-node" cx={x as number} cy={y as number} r="6" />
          <text className="sv-label sv-center" x={x as number} y={(y as number) - 12}>
            {t}
          </text>
        </g>
      ))}
      <circle className="sv-runner" r="5" style={{ offsetPath: `path('${curve}')` } as CSSProperties} />
    </g>
  );
}

/** People — today's skills against the target profile; the gap closes. */
function People() {
  const cx = 116;
  const cy = 100;
  const pt = (i: number, r: number) => {
    const a = (Math.PI * 2 * i) / 5 - Math.PI / 2;
    return `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`;
  };
  const shape = (rs: number[]) => rs.map((r, i) => pt(i, r)).join(' ');
  return (
    <g>
      {[25, 50, 75].map((r) => (
        <polygon key={r} className="sv-soft" points={shape([r, r, r, r, r])} />
      ))}
      <polygon className="sv-mute-line sv-dashed-poly" points={shape([72, 66, 70, 64, 70])} />
      <polygon className="sv-area sv-breathe" points={shape([58, 40, 66, 34, 50])} />
      {[0, 1, 2, 3, 4].map((i) => {
        const [x, y] = pt(i, 84).split(',').map(Number);
        return <circle key={i} className="sv-dot-muted" cx={x} cy={y} r="2.5" />;
      })}
      <g>
        {[0, 1, 2].map((i) => (
          <g key={i} className="sv-pop" style={d(i + 2)}>
            <circle className="sv-card" cx="236" cy={52 + i * 46} r="15" />
            <circle className="sv-fill" cx="236" cy={47 + i * 46} r="5" />
            <path className="sv-fill" d={`M226 ${64 + i * 46} a10 8 0 0 1 20 0 Z`} />
            <rect className="sv-track" x="258" y={48 + i * 46} width="44" height="6" rx="3" />
            <rect className="sv-grow sv-fill" x="258" y={48 + i * 46} width={[36, 24, 40][i]} height="6" rx="3" style={d(i + 3)} />
          </g>
        ))}
      </g>
    </g>
  );
}

/** Advisory — you and an adviser, with the full context passed between you. */
function Advisory() {
  const link = 'M70 100 L 250 100';
  return (
    <g>
      <path className="sv-mute-line sv-dash-move" d={link} />
      {[0, 1, 2].map((i) => (
        <rect
          key={i}
          className="sv-runner sv-runner-flow sv-packet"
          width="10"
          height="8"
          rx="2"
          style={{ offsetPath: `path('${link}')`, '--d': `${i * -1.2}s` } as CSSProperties}
        />
      ))}
      {[
        [48, 'You'],
        [272, 'Adviser'],
      ].map(([x, t]) => (
        <g key={t as string}>
          <circle className="sv-card" cx={x as number} cy="100" r="24" />
          <circle className="sv-fill" cx={x as number} cy="92" r="8" />
          <path className="sv-fill" d={`M${(x as number) - 13} 114 a13 10 0 0 1 26 0 Z`} />
          <text className="sv-label sv-center" x={x as number} y="142">
            {t}
          </text>
        </g>
      ))}
      <g className="sv-bubble" style={d(0)}>
        <rect className="sv-card" x="22" y="24" width="120" height="30" rx="12" />
        <rect className="sv-track" x="34" y="36" width="70" height="6" rx="3" />
      </g>
      <g className="sv-bubble" style={d(8)}>
        <rect className="sv-card sv-card-best" x="178" y="150" width="122" height="30" rx="12" />
        <rect className="sv-fill" x="190" y="162" width="84" height="6" rx="3" />
      </g>
    </g>
  );
}

const ART: Record<string, () => ReactElement> = {
  strategy: Strategy,
  decisions: Decisions,
  operations: Operations,
  'risk-governance': Risk,
  finance: Finance,
  'growth-change': Growth,
  people: People,
  advisory: Advisory,
};
