import type { ReactElement } from 'react';
import './engine-glyph.css';

/**
 * A small animated icon for each engine, chosen from what the engine does (its name),
 * drawn in currentColor on a 44×44 grid.
 */
type Glyph =
  | 'compare'
  | 'register'
  | 'matrix'
  | 'ranking'
  | 'clock'
  | 'target'
  | 'radar'
  | 'tree'
  | 'pulse'
  | 'gauge'
  | 'cash'
  | 'flow'
  | 'network'
  | 'shield'
  | 'scan'
  | 'magnify'
  | 'forces'
  | 'roadmap'
  | 'funnel'
  | 'compass'
  | 'escrow'
  | 'cycle'
  | 'curve';

/** First match wins, so the more specific patterns come first. */
const RULES: [RegExp, Glyph][] = [
  [/escrow|milestone/i, 'escrow'],
  [/option comparison|method selector|scenario/i, 'compare'],
  [/quality|calibration/i, 'target'],
  [/register|commitments|obligations/i, 'register'],
  [/matrix|grid|alignment/i, 'matrix'],
  [/funnel|innovation|opportunity/i, 'funnel'],
  [/ranking|priority|scoring/i, 'ranking'],
  [/timing|delay|rhythm|meeting/i, 'clock'],
  [/skills gap|competency|readiness|maturity/i, 'radar'],
  [/workforce|succession|driver tree|operating model/i, 'tree'],
  [/survey|engagement|culture|values|ethics|integrity/i, 'pulse'],
  [/root cause/i, 'magnify'],
  [/force field/i, 'forces'],
  [/early warning|drift|monitor|scan|environment/i, 'scan'],
  [/risk|compliance|governance|cyber|continuity|resilience|controls/i, 'shield'],
  [/metrics|ratios|health|productivity|posture/i, 'gauge'],
  [/cash|forecast|valuation|cost|spend|roi|finance/i, 'cash'],
  [/process|bottleneck|flow|capacity|workload|concierge|operations/i, 'flow'],
  [/network|stakeholder|dependency|collaboration|peer|advis|fractional|leadership/i, 'network'],
  [/roadmap|pathway|tracker|programme|transformation|modernisation|feasibility/i, 'roadmap'],
  [/purpose|direction|strategy|okr/i, 'compass'],
  [/review|after-action|benefits/i, 'cycle'],
  [/change|growth|adoption|capital/i, 'curve'],
];

export function glyphFor(name: string): Glyph {
  return RULES.find(([re]) => re.test(name))?.[1] ?? 'flow';
}

const S = { stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;
const F = { fill: 'currentColor' } as const;
const SOFT = { stroke: 'currentColor', strokeWidth: 1.2, fill: 'none', opacity: 0.35 } as const;

const ART: Record<Glyph, () => ReactElement> = {
  compare: () => (
    <>
      <path {...S} d="M22 8v28M14 36h16" />
      <g className="eg-tilt">
        <path {...S} d="M8 14h28" />
        <path {...S} d="M8 14l-4 9h8zM36 14l-4 9h8z" />
      </g>
    </>
  ),
  register: () => (
    <>
      {[12, 22, 32].map((y, i) => (
        <g key={y}>
          <rect {...SOFT} x="6" y={y - 4} width="8" height="8" rx="2" opacity={0.6} />
          <path {...S} className="eg-tick" style={{ animationDelay: `${i * 0.5}s` }} d={`M7.5 ${y} l2 2 l3.5 -4`} pathLength={1} />
          <path {...S} d={`M18 ${y}h20`} opacity={0.55} />
        </g>
      ))}
    </>
  ),
  matrix: () => (
    <>
      {[0, 1, 2].map((r) =>
        [0, 1, 2].map((c) => <rect key={`${r}${c}`} {...SOFT} x={7 + c * 11} y={7 + r * 11} width="9" height="9" rx="2" opacity={0.5} />),
      )}
      <rect {...F} className="eg-hop" x="7" y="7" width="9" height="9" rx="2" />
    </>
  ),
  ranking: () => (
    <>
      <path {...SOFT} d="M6 38h32" opacity={0.6} />
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} {...F} className="eg-rank" style={{ animationDelay: `${i * -0.6}s` }} x={8 + i * 8} y="10" width="5" height="28" rx="2" />
      ))}
    </>
  ),
  clock: () => (
    <>
      <circle {...S} cx="22" cy="22" r="15" />
      <path {...S} d="M22 22V13" />
      <path {...S} className="eg-spin-slow" d="M22 22h8" />
      <circle {...F} cx="22" cy="22" r="2" />
    </>
  ),
  target: () => (
    <>
      <circle {...SOFT} cx="22" cy="22" r="15" opacity={0.5} />
      <circle {...S} cx="22" cy="22" r="10" />
      <circle {...F} className="eg-pulse" cx="22" cy="22" r="4" />
    </>
  ),
  radar: () => (
    <>
      <polygon {...SOFT} points="22,6 37,17 31,36 13,36 7,17" opacity={0.5} />
      <polygon {...SOFT} points="22,14 29,19 26,29 18,29 15,19" opacity={0.5} />
      <polygon className="eg-breathe" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.8" points="22,10 33,18 26,33 16,31 12,18" />
    </>
  ),
  tree: () => (
    <>
      <path {...S} d="M22 13v7M12 26v-6h20v6" opacity={0.6} />
      <circle {...F} cx="22" cy="10" r="4" />
      {[12, 22, 32].map((x, i) => (
        <circle key={x} {...F} className="eg-pop" style={{ animationDelay: `${i * 0.35}s` }} cx={x} cy={i === 1 ? 26 : 30} r="3.5" />
      ))}
      <path {...S} d="M22 20v6" opacity={0.6} />
    </>
  ),
  pulse: () => (
    <>
      <path {...S} d="M8 10h28a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H20l-7 6v-6H8a3 3 0 0 1-3-3V13a3 3 0 0 1 3-3z" />
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} {...F} className="eg-eq" style={{ animationDelay: `${i * 0.2}s` }} x={12 + i * 6} y="14" width="3.5" height="12" rx="1.5" />
      ))}
    </>
  ),
  gauge: () => (
    <>
      <path {...S} d="M8 30a14 14 0 0 1 28 0" />
      <path {...SOFT} d="M12 30a10 10 0 0 1 20 0" opacity={0.5} />
      <path {...S} className="eg-needle" d="M22 30l8-8" />
      <circle {...F} cx="22" cy="30" r="2.5" />
    </>
  ),
  cash: () => (
    <>
      <path {...SOFT} d="M6 36h32" opacity={0.6} />
      <path {...S} className="eg-draw" d="M6 30l8-6 7 4 8-10 9-4" pathLength={1} />
      <circle {...F} className="eg-pop" cx="38" cy="14" r="3.5" style={{ animationDelay: '1s' }} />
    </>
  ),
  flow: () => (
    <>
      <rect {...S} x="5" y="16" width="9" height="12" rx="3" />
      <rect {...S} x="18" y="16" width="9" height="12" rx="3" />
      <rect {...S} x="31" y="16" width="9" height="12" rx="3" />
      <circle {...F} className="eg-travel" cx="9.5" cy="22" r="2.5" />
    </>
  ),
  network: () => (
    <>
      <path {...S} d="M22 22L10 12M22 22l12-8M22 22l-10 12M22 22l12 10" opacity={0.55} />
      <circle {...F} cx="22" cy="22" r="4.5" />
      {[
        [10, 12],
        [34, 14],
        [12, 34],
        [34, 32],
      ].map(([x, y], i) => (
        <circle key={i} {...F} className="eg-pulse" style={{ animationDelay: `${i * 0.4}s` }} cx={x} cy={y} r="3" />
      ))}
    </>
  ),
  shield: () => (
    <>
      <path {...S} d="M22 6l13 5v10c0 9-6 14-13 17-7-3-13-8-13-17V11z" />
      <path {...S} className="eg-draw" d="M16 22l4 4 8-9" pathLength={1} strokeWidth={2.4} />
    </>
  ),
  scan: () => (
    <>
      <circle {...S} cx="22" cy="22" r="15" />
      <circle {...SOFT} cx="22" cy="22" r="9" opacity={0.5} />
      <g className="eg-spin">
        <path d="M22 22L22 7A15 15 0 0 1 35 15Z" fill="currentColor" fillOpacity="0.25" />
        <path {...S} d="M22 22V7" />
      </g>
      <circle {...F} className="eg-pulse" cx="29" cy="27" r="2.2" />
    </>
  ),
  magnify: () => (
    <g className="eg-search">
      <circle {...S} cx="19" cy="19" r="10" />
      <path {...S} d="M26.5 26.5L36 36" strokeWidth={3} />
      <circle {...F} cx="19" cy="19" r="3" />
    </g>
  ),
  forces: () => (
    <>
      <path {...S} d="M22 6v32" opacity={0.5} />
      {[12, 22, 32].map((y, i) => (
        <g key={y}>
          <path {...S} className="eg-push-r" style={{ animationDelay: `${i * 0.3}s` }} d={`M6 ${y}h10l-3 -3M16 ${y}l-3 3`} />
          <path {...S} className="eg-push-l" style={{ animationDelay: `${i * 0.3}s` }} d={`M38 ${y}h-10l3 -3M28 ${y}l3 3`} opacity={0.6} />
        </g>
      ))}
    </>
  ),
  roadmap: () => (
    <>
      <path {...S} className="eg-draw" d="M6 34c8 0 8-10 16-10s8-12 16-12" pathLength={1} />
      <circle {...F} cx="6" cy="34" r="3" />
      <circle {...F} className="eg-pop" style={{ animationDelay: '0.8s' }} cx="22" cy="24" r="3" />
      <path {...S} d="M38 12V4l6 2.5-6 2.5" />
    </>
  ),
  funnel: () => (
    <>
      <path {...S} d="M6 8h32l-12 14v12l-8 4V22z" />
      {[0, 1, 2].map((i) => (
        <circle key={i} {...F} className="eg-drop" style={{ animationDelay: `${i * 0.5}s` }} cx={14 + i * 8} cy="4" r="2" />
      ))}
    </>
  ),
  compass: () => (
    <>
      <circle {...S} cx="22" cy="22" r="15" />
      <g className="eg-seek">
        <path d="M22 10l4 12h-8z" fill="currentColor" />
        <path d="M22 34l-4-12h8z" fill="currentColor" fillOpacity="0.3" />
      </g>
    </>
  ),
  escrow: () => (
    <>
      <rect {...S} x="12" y="19" width="20" height="16" rx="3" />
      <path {...S} className="eg-unlock" d="M16 19v-5a6 6 0 0 1 12 0v5" />
      <circle {...F} cx="22" cy="27" r="2.5" />
      {[8, 22, 36].map((x, i) => (
        <circle key={x} {...F} className="eg-pop" style={{ animationDelay: `${i * 0.4}s` }} cx={x} cy="41" r="1.8" />
      ))}
    </>
  ),
  cycle: () => (
    <g className="eg-spin-slow">
      <path {...S} d="M34 16a13 13 0 0 0-23-1M10 28a13 13 0 0 0 23 1" />
      <path {...S} d="M11 8v7h7M33 36v-7h-7" />
    </g>
  ),
  curve: () => (
    <>
      <path {...SOFT} d="M6 38h32" opacity={0.6} />
      <path {...S} className="eg-draw" d="M6 34c12 0 10-24 32-26" pathLength={1} />
      <circle {...F} className="eg-ride" r="3" style={{ offsetPath: "path('M6 34c12 0 10-24 32-26')" }} />
    </>
  ),
};

export function EngineGlyph({ name }: { name: string }) {
  const Art = ART[glyphFor(name)];
  return (
    <svg className="eg" viewBox="0 0 44 44" aria-hidden="true">
      <Art />
    </svg>
  );
}
