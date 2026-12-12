import { useSketchDraw } from './useSketchDraw';
import { useId, useRef } from 'react';
import './institution-art.css';

/**
 * LAMID ONE institution artwork — vector, brand palette only.
 *
 * The message stays LAMID ONE's: an institution stands on the pillars (Clarity, Capability,
 * Consistency) and Growth is what they produce; the people it serves and employs are connected to
 * it through one network; a person, not the system, signs off (the review badge). The people are
 * deliberately mixed in skin tone, hair, dress, age and ability.
 *
 * Every piece is decorative (aria-hidden) unless given a `title`, and all motion stops under
 * prefers-reduced-motion (institution-art.css).
 */

export const BRAND = {
  clarity: '#c12129',
  capability: '#6b7a3a',
  consistency: '#2f6f73',
  growth: '#b8923a',
  ink: '#0d1a2b',
  stone: '#c7c1b8',
  paper: '#fbfaf7',
} as const;

/** The navbar's LAMID ONE logo (shared/ui/Brand.tsx, `full`) and its "1" mark. The light
 * version is used on every surface: its ring, "1" and name are all brand red, legible on paper
 * and on dark backgrounds alike (the dark version's "1" is white and would vanish on paper). */
const LOGO = {
  full: '/brand/lamidone-full-logo.png',
  mark: '/brand/lamidone-icon.png',
  ratio: 958 / 182,
};

/** LAMID ONE logo with its name, `h` units tall, top-left at (x, y). */
export function LamidLogo({ x, y, h }: { x: number; y: number; h: number }) {
  return (
    <image href={LOGO.full} x={x} y={y} width={h * LOGO.ratio} height={h} className="inst-logo" />
  );
}

/** The "1" mark alone, `size` units square, centred on (cx, cy). */
function LamidMark({
  cx,
  cy,
  size,
  className,
}: {
  cx: number;
  cy: number;
  size: number;
  className?: string;
}) {
  return (
    <image
      href={LOGO.mark}
      x={cx - size / 2}
      y={cy - size / 2}
      width={size}
      height={size}
      className={className}
    />
  );
}

/** Skin tones, deepest to lightest — every scene draws from across the range. */
export const SKIN = ['#3b2219', '#5c3a21', '#8d5524', '#c68642', '#e0ac69', '#f1c27d'] as const;
export const HAIR = {
  black: '#1b1410',
  brown: '#4a2e1c',
  grey: '#cfcac2',
  auburn: '#7a3b1e',
} as const;

export type HairStyle = 'afro' | 'locs' | 'hijab' | 'short' | 'bun' | 'long' | 'bald' | 'headwrap';

export interface PersonSpec {
  x: number;
  y: number;
  scale?: number;
  skin: string;
  hair: string;
  style: HairStyle;
  top: string;
  /** Headwrap or hijab cloth colour. */
  cloth?: string;
  glasses?: boolean;
  chair?: boolean;
  /** Holds a review card up (the human sign-off). */
  card?: boolean;
  className?: string;
}

/** One person, drawn with feet at (x, y). Head ~ 26 units across at scale 1. */
export function Person({
  x,
  y,
  scale = 1,
  skin,
  hair,
  style,
  top,
  cloth,
  glasses,
  chair,
  card,
  className,
}: PersonSpec) {
  const lift = chair ? -8 : 0;
  return (
    <g className={className} transform={`translate(${x} ${y}) scale(${scale})`}>
      {chair && (
        <g stroke={BRAND.ink} strokeWidth="2.4" fill="none" strokeLinecap="round">
          <circle cx="4" cy="-12" r="12" />
          <circle cx="4" cy="-12" r="2" fill={BRAND.ink} />
          <circle cx="-20" cy="-4" r="4" />
          <path d="M-20 -8 L-20 -22 L10 -22 M-20 -22 L-24 -44" />
        </g>
      )}
      <g transform={`translate(0 ${lift})`}>
        {/* hair or cloth behind the head */}
        {style === 'afro' && <circle cx="0" cy="-60" r="17.5" fill={hair} />}
        {style === 'long' && (
          <path d="M-15 -60 C-15 -78 15 -78 15 -60 L16 -38 L-16 -38 Z" fill={hair} />
        )}
        {style === 'locs' && (
          <g stroke={hair} strokeWidth="4" strokeLinecap="round">
            <path d="M-12 -62 L-15 -38 M-7 -66 L-9 -40 M7 -66 L9 -40 M12 -62 L15 -38" />
          </g>
        )}
        {style === 'hijab' && (
          <path
            d="M-17 -56 C-17 -80 17 -80 17 -56 L19 -36 C10 -31 -10 -31 -19 -36 Z"
            fill={cloth ?? BRAND.consistency}
          />
        )}
        {/* body */}
        <path d="M-22 0 C-22 -26 -12 -38 0 -38 C12 -38 22 -26 22 0 Z" fill={top} />
        <path
          d="M-6 -37 L0 -29 L6 -37"
          stroke={BRAND.paper}
          strokeWidth="1.6"
          fill="none"
          opacity="0.7"
        />
        {/* head */}
        <circle cx="0" cy="-57" r={style === 'hijab' ? 10.5 : 13} fill={skin} />
        {/* hair on top */}
        {(style === 'short' || style === 'long' || style === 'locs') && (
          <path d="M-13.5 -57 C-14 -74 14 -74 13.5 -57 C8 -64 -8 -64 -13.5 -57 Z" fill={hair} />
        )}
        {style === 'bun' && (
          <>
            <circle cx="0" cy="-73" r="6" fill={hair} />
            <path d="M-13.5 -57 C-14 -73 14 -73 13.5 -57 C8 -63 -8 -63 -13.5 -57 Z" fill={hair} />
          </>
        )}
        {style === 'headwrap' && (
          <path
            d="M-14.5 -58 C-16 -80 16 -80 14.5 -58 C9 -64 -9 -64 -14.5 -58 Z M-6 -76 C-2 -86 8 -84 6 -74"
            fill={cloth ?? BRAND.growth}
          />
        )}
        {glasses && (
          <g stroke={BRAND.ink} strokeWidth="1.4" fill="none">
            <circle cx="-5" cy="-57" r="3.6" />
            <circle cx="5" cy="-57" r="3.6" />
            <path d="M-1.4 -57 L1.4 -57" />
          </g>
        )}
        {card && (
          <g className="inst-card-raise">
            <path d="M14 -20 L26 -46" stroke={top} strokeWidth="6" strokeLinecap="round" />
            <rect
              x="18"
              y="-70"
              width="26"
              height="20"
              rx="4"
              fill={BRAND.paper}
              stroke={BRAND.ink}
              strokeWidth="1.6"
            />
            <path
              d="M24 -60 L29 -55 L38 -65"
              stroke={BRAND.consistency}
              strokeWidth="2.6"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        )}
      </g>
    </g>
  );
}

/** The six people of the institution scene — staff, leadership, community and partners. */
const CROWD: PersonSpec[] = [
  { x: 112, y: 440, skin: SKIN[4], hair: HAIR.grey, style: 'short', top: BRAND.ink, glasses: true },
  {
    x: 186,
    y: 444,
    scale: 1.08,
    skin: SKIN[0],
    hair: HAIR.black,
    style: 'afro',
    top: BRAND.clarity,
  },
  {
    x: 262,
    y: 440,
    skin: SKIN[2],
    hair: HAIR.black,
    style: 'hijab',
    top: BRAND.capability,
    cloth: BRAND.consistency,
  },
  {
    x: 340,
    y: 446,
    scale: 1.12,
    skin: SKIN[5],
    hair: HAIR.auburn,
    style: 'bun',
    top: BRAND.consistency,
    card: true,
    className: 'inst-lead',
  },
  {
    x: 428,
    y: 444,
    skin: SKIN[1],
    hair: HAIR.black,
    style: 'locs',
    top: BRAND.growth,
    chair: true,
  },
  {
    x: 512,
    y: 440,
    scale: 1.02,
    skin: SKIN[3],
    hair: HAIR.brown,
    style: 'headwrap',
    top: BRAND.ink,
    cloth: BRAND.clarity,
  },
];

/** The institution itself: four pillars — Clarity, Capability, Consistency, and Growth on top. */
function CivicBuilding({ x = 320, y = 92 }: { x?: number; y?: number }) {
  const cols = [
    { dx: -72, c: BRAND.clarity },
    { dx: -24, c: BRAND.capability },
    { dx: 24, c: BRAND.consistency },
    { dx: 72, c: BRAND.growth },
  ];
  return (
    <g transform={`translate(${x} ${y})`}>
      {/* pediment drawn as a network: three nodes, linked */}
      <path
        d="M-104 62 L0 6 L104 62 Z"
        fill={BRAND.paper}
        stroke={BRAND.ink}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M-50 48 L0 24 L50 48 M0 24 L0 52"
        stroke={BRAND.stone}
        strokeWidth="2"
        strokeLinecap="round"
        fill="none"
      />
      <LamidMark className="inst-pulse" cx={0} cy={24} size={20} />
      <circle cx="-50" cy="48" r="4.5" fill={BRAND.capability} />
      <circle cx="50" cy="48" r="4.5" fill={BRAND.consistency} />
      <circle cx="0" cy="52" r="3.5" fill={BRAND.growth} />
      {/* entablature, carrying the LAMID ONE name as on the navbar */}
      <rect
        x="-112"
        y="54"
        width="224"
        height="24"
        rx="3"
        fill={BRAND.paper}
        stroke={BRAND.ink}
        strokeWidth="2.4"
      />
      <LamidLogo x={-42} y={58} h={16} />
      {/* pillars */}
      {cols.map(({ dx, c }) => (
        <g key={dx}>
          <rect
            x={dx - 11}
            y="80"
            width="22"
            height="104"
            rx="3"
            fill={BRAND.paper}
            stroke={BRAND.ink}
            strokeWidth="2"
          />
          <path
            d={`M${dx - 4} 86 V178 M${dx + 4} 86 V178`}
            stroke={BRAND.stone}
            strokeWidth="1.4"
          />
          <rect x={dx - 15} y="76" width="30" height="7" rx="2" fill={c} />
          <rect x={dx - 15} y="181" width="30" height="6" rx="2" fill={c} />
        </g>
      ))}
      {/* steps */}
      <rect x="-120" y="187" width="240" height="9" rx="2" fill={BRAND.ink} opacity="0.85" />
      <rect x="-132" y="196" width="264" height="9" rx="2" fill={BRAND.ink} opacity="0.6" />
    </g>
  );
}

/** Large hero illustration for institution pages (replaces a stock photo). 4:3. */
export function InstitutionHeroScene({ title, className }: { title?: string; className?: string }) {
  const id = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  useSketchDraw(svgRef);
  return (
    <svg
      ref={svgRef}
      className={`inst-art inst-hero ${className ?? ''}`}
      viewBox="0 0 640 480"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f3efe7" />
          <stop offset="1" stopColor={BRAND.paper} />
        </linearGradient>
      </defs>
      <rect width="640" height="480" fill={`url(#${id}-sky)`} className="inst-bg" />
      <InstitutionPatternLayer id={`${id}-pat`} opacity={0.09} />

      {/* the orbit — LAMID ONE's continuous-intelligence ring */}
      <circle
        className="inst-orbit"
        cx="320"
        cy="200"
        r="182"
        fill="none"
        stroke={BRAND.consistency}
        strokeOpacity="0.45"
        strokeWidth="2"
        strokeDasharray="4 12"
      />
      <circle
        cx="320"
        cy="200"
        r="236"
        fill="none"
        stroke={BRAND.stone}
        strokeWidth="1.5"
        opacity="0.6"
      />

      <CivicBuilding />

      {/* one network from the institution to the people it serves */}
      <g
        stroke={BRAND.stone}
        strokeWidth="2"
        strokeDasharray="3 6"
        fill="none"
        className="inst-links"
      >
        {CROWD.map((p) => (
          <path key={p.x} d={`M320 297 C320 330 ${p.x} 330 ${p.x} 362`} />
        ))}
      </g>

      {/* floating signals: a decision in view, a capability gap, progress */}
      <g className="inst-float inst-float-a">
        <rect
          x="54"
          y="118"
          width="92"
          height="58"
          rx="10"
          fill={BRAND.paper}
          stroke={BRAND.clarity}
          strokeWidth="2"
        />
        <circle cx="74" cy="138" r="7" fill={BRAND.clarity} />
        <path
          d="M88 134 H134 M88 144 H122 M66 160 H134"
          stroke={BRAND.ink}
          strokeOpacity="0.35"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </g>
      <g className="inst-float inst-float-b">
        <rect
          x="494"
          y="104"
          width="96"
          height="66"
          rx="10"
          fill={BRAND.paper}
          stroke={BRAND.growth}
          strokeWidth="2"
        />
        <path
          d="M506 156 L526 140 L542 148 L566 122 L578 128"
          stroke={BRAND.growth}
          strokeWidth="3"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="566" cy="122" r="4" fill={BRAND.growth} />
      </g>
      <g className="inst-float inst-float-c">
        <rect x="506" y="206" width="84" height="40" rx="20" fill={BRAND.consistency} />
        <circle cx="526" cy="226" r="11" fill={BRAND.paper} />
        <path
          d="M520 226 L525 231 L533 221"
          stroke={BRAND.consistency}
          strokeWidth="2.6"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M545 220 H578 M545 232 H568"
          stroke={BRAND.paper}
          strokeWidth="3"
          strokeLinecap="round"
        />
      </g>

      {/* ground */}
      <path
        d="M40 446 H600"
        stroke={BRAND.ink}
        strokeOpacity="0.15"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {CROWD.map((p) => (
        <Person key={p.x} {...p} />
      ))}
    </svg>
  );
}

/** A repeating tile: a pillar, a node and the network between them. Low contrast background. */
export function InstitutionPatternLayer({ id, opacity = 1 }: { id: string; opacity?: number }) {
  return (
    <>
      <defs>
        <pattern id={id} width="96" height="96" patternUnits="userSpaceOnUse">
          <g fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
            <path d="M14 30 L24 22 L34 30 Z M16 30 V48 M24 30 V48 M32 30 V48 M12 50 H36" />
            <path d="M40 40 C56 40 58 70 76 70" strokeDasharray="2 5" />
            <circle cx="78" cy="70" r="6" strokeWidth="2" />
            <path d="M76 67.5 L78.4 65.5 V74.5" strokeWidth="1.8" strokeLinejoin="round" />
            <circle cx="72" cy="20" r="2.4" fill="currentColor" />
            <circle cx="20" cy="82" r="2.4" fill="currentColor" />
          </g>
        </pattern>
      </defs>
      <rect
        width="100%"
        height="100%"
        fill={`url(#${id})`}
        className="inst-pattern-fill"
        opacity={opacity}
      />
    </>
  );
}

/** Full-bleed background pattern. Colour follows `currentColor`; place inside a positioned box. */
export function InstitutionPattern({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg
      className={`inst-art inst-pattern ${className ?? ''}`}
      aria-hidden="true"
      width="100%"
      height="100%"
    >
      <InstitutionPatternLayer id={`${id}-p`} />
    </svg>
  );
}

export type InstitutionSpotKind = 'clarity' | 'capability' | 'governance' | 'impact';

/** Picks the spot for an institution section from its title. */
export function spotForTitle(title: string): InstitutionSpotKind {
  const t = title.toLowerCase();
  if (/clarity|priorit|decision|overview/.test(t)) return 'clarity';
  if (/capabilit|workforce|skill|team|people/.test(t)) return 'capability';
  if (/govern|oversight|accountab|responsib|technology|control/.test(t)) return 'governance';
  return 'impact';
}

/** Small illustration for a card or panel. 16:10. */
export function InstitutionSpot({
  kind,
  className,
}: {
  kind: InstitutionSpotKind;
  className?: string;
}) {
  return (
    <svg
      className={`inst-art inst-spot ${className ?? ''}`}
      viewBox="0 0 200 125"
      aria-hidden="true"
      data-kind={kind}
    >
      <rect width="200" height="125" rx="14" className="inst-spot-bg" fill="#f1efe9" />
      <LamidLogo x={10} y={8} h={10} />
      {kind === 'clarity' && (
        <>
          {/* scattered priorities brought into one view */}
          <g stroke={BRAND.stone} strokeWidth="2" fill="none">
            <path d="M40 40 L100 60 L160 38 M44 92 L100 60 L156 96 M100 60 L100 30" />
          </g>
          <circle cx="100" cy="60" r="15" fill={BRAND.paper} />
          <LamidMark className="inst-pulse" cx={100} cy={60} size={26} />
          {[
            [40, 40, BRAND.capability],
            [160, 38, BRAND.consistency],
            [44, 92, BRAND.growth],
            [156, 96, BRAND.capability],
            [100, 30, BRAND.consistency],
          ].map(([cx, cy, c]) => (
            <circle
              key={`${cx}-${cy}`}
              cx={cx as number}
              cy={cy as number}
              r="6"
              fill={c as string}
            />
          ))}
          <Person
            x={30}
            y={121}
            scale={0.62}
            skin={SKIN[1]}
            hair={HAIR.black}
            style="short"
            top={BRAND.clarity}
          />
          <Person
            x={172}
            y={121}
            scale={0.62}
            skin={SKIN[4]}
            hair={HAIR.brown}
            style="long"
            top={BRAND.ink}
          />
        </>
      )}
      {kind === 'capability' && (
        <>
          {/* the workforce and the capability each part needs */}
          {[
            {
              x: 40,
              skin: SKIN[0],
              hair: HAIR.black,
              style: 'afro' as const,
              top: BRAND.capability,
              w: 58,
            },
            {
              x: 100,
              skin: SKIN[3],
              hair: HAIR.black,
              style: 'hijab' as const,
              top: BRAND.consistency,
              w: 44,
              cloth: BRAND.growth,
            },
            {
              x: 160,
              skin: SKIN[5],
              hair: HAIR.grey,
              style: 'short' as const,
              top: BRAND.ink,
              w: 30,
              glasses: true,
            },
          ].map(({ w, ...p }) => (
            <g key={p.x}>
              <rect
                x={p.x - 26}
                y="30"
                width="52"
                height="8"
                rx="4"
                fill={BRAND.stone}
                opacity="0.55"
              />
              <rect
                className="inst-bar"
                x={p.x - 26}
                y="30"
                width={w * 0.9}
                height="8"
                rx="4"
                fill={BRAND.capability}
              />
              <Person y={121} scale={0.82} {...p} />
            </g>
          ))}
        </>
      )}
      {kind === 'governance' && (
        <>
          {/* oversight with a person signing off */}
          <path
            d="M76 28 L114 20 L152 28 V60 C152 84 135 98 114 108 C93 98 76 84 76 60 Z"
            fill={BRAND.paper}
            stroke={BRAND.consistency}
            strokeWidth="3"
          />
          <path
            d="M99 62 L110 73 L130 50"
            stroke={BRAND.consistency}
            strokeWidth="5"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="inst-check"
          />
          <Person
            x={42}
            y={121}
            scale={0.86}
            skin={SKIN[2]}
            hair={HAIR.black}
            style="locs"
            top={BRAND.ink}
            card
          />
          <Person
            x={174}
            y={121}
            scale={0.7}
            skin={SKIN[4]}
            hair={HAIR.auburn}
            style="bun"
            top={BRAND.clarity}
          />
        </>
      )}
      {kind === 'impact' && (
        <>
          {/* reliable delivery, measured for the people served */}
          <path
            d="M24 84 L64 70 L104 74 L144 50 L178 36"
            stroke={BRAND.growth}
            strokeWidth="3.4"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="inst-line"
          />
          <circle cx="178" cy="36" r="7" fill={BRAND.growth} className="inst-pulse" />
          {[
            {
              x: 36,
              skin: SKIN[5],
              hair: HAIR.brown,
              style: 'bun' as const,
              top: BRAND.consistency,
              scale: 0.6,
            },
            {
              x: 70,
              skin: SKIN[1],
              hair: HAIR.black,
              style: 'headwrap' as const,
              top: BRAND.capability,
              scale: 0.74,
              cloth: BRAND.clarity,
            },
            {
              x: 106,
              skin: SKIN[3],
              hair: HAIR.black,
              style: 'short' as const,
              top: BRAND.growth,
              scale: 0.52,
            },
            {
              x: 140,
              skin: SKIN[0],
              hair: HAIR.black,
              style: 'afro' as const,
              top: BRAND.ink,
              scale: 0.7,
            },
          ].map((p) => (
            <Person key={p.x} y={121} {...p} />
          ))}
        </>
      )}
    </svg>
  );
}

/** Compact emblem — the pillared building on its orbit — for tabs, chips and small cards. */
export function InstitutionEmblem({ size = 48, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={`inst-art inst-emblem ${className ?? ''}`}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
    >
      <circle
        cx="32"
        cy="32"
        r="29"
        fill="none"
        stroke={BRAND.consistency}
        strokeWidth="2"
        strokeDasharray="3 5"
      />
      <path
        d="M14 26 L32 14 L50 26 Z"
        fill={BRAND.paper}
        stroke={BRAND.ink}
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <LamidMark cx={32} cy={21} size={8} />
      {[
        [20, BRAND.clarity],
        [28, BRAND.capability],
        [36, BRAND.consistency],
        [44, BRAND.growth],
      ].map(([x, c]) => (
        <rect
          key={x as number}
          x={(x as number) - 2.5}
          y="28"
          width="5"
          height="16"
          rx="1"
          fill={c as string}
        />
      ))}
      <rect x="13" y="45" width="38" height="4" rx="1.5" fill={BRAND.ink} />
    </svg>
  );
}
