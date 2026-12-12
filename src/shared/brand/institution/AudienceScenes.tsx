import { useSketchDraw } from './useSketchDraw';
import { useId, useRef, type ReactNode } from 'react';
import { LamidSignature } from '../LamidSignature';
import {
  BRAND,
  HAIR,
  InstitutionHeroScene,
  InstitutionPatternLayer,
  Person,
  SKIN,
} from './InstitutionArt';
import './institution-art.css';

/**
 * One illustrated scene per audience, in the institution artwork's language: brand palette,
 * the orbit and pattern backdrop, mixed people (skin, hair, dress, age, ability), and the
 * LAMID ONE logo and name. Each scene draws that audience's own idea (shared/brand/audiences.ts)
 * so no two audiences share a picture.
 */

export type AudienceSceneId =
  | 'individuals'
  | 'professionals'
  | 'creators'
  | 'founders'
  | 'teams'
  | 'smes'
  | 'organisations'
  | 'institution';

function Frame({
  title,
  accent,
  children,
}: {
  title?: string;
  accent: string;
  children: ReactNode;
}) {
  const id = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  useSketchDraw(svgRef);
  return (
    <svg
      ref={svgRef}
      className="inst-art inst-hero aud-scene"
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
      <circle
        className="inst-orbit"
        cx="320"
        cy="200"
        r="182"
        fill="none"
        stroke={accent}
        strokeOpacity="0.4"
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
      {children}
      <path
        d="M40 446 H600"
        stroke={BRAND.ink}
        strokeOpacity="0.15"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <LamidSignature width={640} height={480} corner="tl" size={18} />
    </svg>
  );
}

/** A floating paper card with a coloured border. */
function Card({
  x,
  y,
  w,
  h,
  color,
  className = 'inst-float',
  children,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <g className={className}>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx="10"
        fill={BRAND.paper}
        stroke={color}
        strokeWidth="2"
      />
      {children}
    </g>
  );
}

/** Two text lines inside a card. */
const Lines = ({ x, y, w }: { x: number; y: number; w: number }) => (
  <path
    d={`M${x} ${y} H${x + w} M${x} ${y + 11} H${x + w * 0.65}`}
    stroke={BRAND.ink}
    strokeOpacity="0.3"
    strokeWidth="3"
    strokeLinecap="round"
  />
);

const Check = ({ x, y, color, s = 1 }: { x: number; y: number; color: string; s?: number }) => (
  <path
    d={`M${x - 6 * s} ${y} L${x - 1 * s} ${y + 5 * s} L${x + 8 * s} ${y - 5 * s}`}
    stroke={color}
    strokeWidth={2.8 * s}
    fill="none"
    strokeLinecap="round"
    strokeLinejoin="round"
  />
);

/** Individuals — competing priorities brought into one clear view. */
function Individuals({ accent }: { accent: string }) {
  const priorities = [
    { y: 108, c: BRAND.clarity },
    { y: 186, c: BRAND.capability },
    { y: 264, c: BRAND.growth },
  ];
  return (
    <>
      <g
        stroke={BRAND.stone}
        strokeWidth="2"
        strokeDasharray="3 6"
        fill="none"
        className="inst-links"
      >
        {priorities.map((p) => (
          <path key={p.y} d={`M176 ${p.y + 26} C300 ${p.y + 26} 330 172 430 172`} />
        ))}
      </g>
      {priorities.map((p) => (
        <Card key={p.y} x={70} y={p.y} w={106} h={52} color={p.c}>
          <circle cx={90} cy={p.y + 18} r="6" fill={p.c} />
          <Lines x={104} y={p.y + 16} w={58} />
        </Card>
      ))}
      <Card x={430} y={128} w={150} h={92} color={accent} className="inst-float inst-float-b">
        <rect x={430} y={128} width={150} height={22} rx="10" fill={accent} />
        <circle
          cx={505}
          cy={182}
          r="18"
          fill="none"
          stroke={accent}
          strokeWidth="3"
          className="inst-pulse"
        />
        <Check x={504} y={182} color={accent} s={1.2} />
      </Card>
      <Person
        x={262}
        y={432}
        scale={1.55}
        skin={SKIN[1]}
        hair={HAIR.black}
        style="locs"
        top={accent}
      />
      {/* desk and laptop in front of the person */}
      <rect x="186" y="394" width="290" height="12" rx="4" fill={BRAND.ink} />
      <path
        d="M206 406 V444 M456 406 V444"
        stroke={BRAND.ink}
        strokeWidth="6"
        strokeLinecap="round"
      />
      <rect x="318" y="342" width="96" height="52" rx="6" fill={BRAND.ink} />
      <path d="M330 358 H390 M330 370 H370" stroke={accent} strokeWidth="3" strokeLinecap="round" />
      <path d="M300 393 L430 393" stroke={BRAND.stone} strokeWidth="4" strokeLinecap="round" />
    </>
  );
}

/** Professionals — a career goal turned into a living path. */
function Professionals({ accent }: { accent: string }) {
  const steps = [0, 1, 2, 3, 4].map((i) => ({ x: 120 + 82 * i, h: 34 + 30 * i }));
  return (
    <>
      {steps.map((s, i) => (
        <g key={s.x}>
          <rect
            x={s.x}
            y={440 - s.h}
            width="78"
            height={s.h}
            rx="4"
            fill={BRAND.paper}
            stroke={BRAND.ink}
            strokeOpacity="0.25"
            strokeWidth="1.5"
          />
          <rect
            x={s.x}
            y={440 - s.h}
            width="78"
            height="7"
            rx="3"
            fill={[BRAND.clarity, BRAND.capability, accent, BRAND.consistency, BRAND.growth][i]}
          />
        </g>
      ))}
      {/* flag on the top step */}
      <path d="M492 290 V218" stroke={BRAND.ink} strokeWidth="3" strokeLinecap="round" />
      <path d="M492 218 L530 230 L492 242 Z" fill={BRAND.growth} className="inst-pulse" />
      {/* skills earned along the way */}
      <path
        d="M160 250 C200 200 230 230 250 214 S310 168 340 182 S440 150 492 206"
        stroke={BRAND.stone}
        strokeWidth="2"
        strokeDasharray="3 6"
        fill="none"
        className="inst-links"
      />
      {[
        { x: 160, y: 250, c: BRAND.capability },
        { x: 250, y: 214, c: accent },
        { x: 340, y: 182, c: BRAND.consistency },
      ].map((b) => (
        <g key={b.x} className="inst-float">
          <circle cx={b.x} cy={b.y} r="16" fill={BRAND.paper} stroke={b.c} strokeWidth="3" />
          <Check x={b.x} y={b.y} color={b.c} />
        </g>
      ))}
      <Person x={325} y={346} skin={SKIN[3]} hair={HAIR.black} style="short" top={accent} card />
      <Person
        x={70}
        y={440}
        scale={0.95}
        skin={SKIN[0]}
        hair={HAIR.black}
        style="hijab"
        top={BRAND.ink}
        cloth={BRAND.consistency}
      />
    </>
  );
}

/** Creators — the structure that gives creative work room to grow. */
function Creators({ accent }: { accent: string }) {
  return (
    <>
      {/* easel and canvas */}
      <path
        d="M200 260 L158 444 M200 260 L242 444 M200 260 V444"
        stroke={BRAND.ink}
        strokeWidth="4"
        strokeLinecap="round"
      />
      <rect
        x="114"
        y="142"
        width="172"
        height="128"
        rx="6"
        fill={BRAND.paper}
        stroke={BRAND.ink}
        strokeWidth="2.4"
      />
      <circle cx="166" cy="196" r="28" fill={accent} opacity="0.85" />
      <path d="M196 252 L236 184 L276 252 Z" fill={BRAND.growth} opacity="0.85" />
      <path
        d="M124 246 C150 228 170 262 196 244"
        stroke={BRAND.consistency}
        strokeWidth="4"
        fill="none"
        strokeLinecap="round"
      />
      {/* from the work to the business behind it */}
      <path
        d="M296 206 C340 206 360 160 420 160"
        stroke={BRAND.stone}
        strokeWidth="2"
        strokeDasharray="3 6"
        fill="none"
        className="inst-links"
      />
      {[
        { y: 106, c: accent },
        { y: 176, c: BRAND.capability },
        { y: 246, c: BRAND.consistency },
      ].map((p, i) => (
        <Card key={p.y} x={430 + i * 14} y={p.y} w={128} h={56} color={p.c}>
          <circle cx={452 + i * 14} cy={p.y + 28} r="11" fill={BRAND.growth} />
          <path
            d={`M447 ${p.y + 28} h10`}
            transform={`translate(${i * 14} 0)`}
            stroke={BRAND.paper}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          {[0, 1, 2].map((b) => (
            <rect
              key={b}
              x={476 + i * 14 + b * 22}
              y={p.y + 40 - (b + 1) * 8}
              width="14"
              height={(b + 1) * 8}
              rx="2"
              fill={p.c}
              opacity="0.8"
            />
          ))}
        </Card>
      ))}
      <Person
        x={340}
        y={440}
        scale={1.4}
        skin={SKIN[2]}
        hair={HAIR.black}
        style="headwrap"
        top={BRAND.ink}
        cloth={accent}
      />
      <path
        d="M360 372 L292 262"
        stroke={BRAND.ink}
        strokeWidth="5"
        strokeLinecap="round"
        className="inst-card-raise"
      />
      <circle cx="290" cy="258" r="5" fill={accent} />
      <Person
        x={566}
        y={440}
        scale={0.86}
        skin={SKIN[5]}
        hair={HAIR.auburn}
        style="long"
        top={BRAND.capability}
      />
    </>
  );
}

/** Founders — runway, cash flow and scenarios with transparent assumptions. */
function Founders({ accent }: { accent: string }) {
  const bars = [120, 108, 96, 82, 70, 56, 44, 30];
  return (
    <>
      <rect
        x="160"
        y="84"
        width="320"
        height="214"
        rx="12"
        fill={BRAND.paper}
        stroke={BRAND.ink}
        strokeWidth="2.4"
      />
      <rect x="160" y="84" width="320" height="26" rx="12" fill={BRAND.ink} />
      <circle cx="178" cy="97" r="4" fill={accent} />
      {bars.map((h, i) => (
        <rect
          key={i}
          x={186 + i * 34}
          y={272 - h}
          width="22"
          height={h}
          rx="3"
          fill={BRAND.consistency}
          opacity={0.35 + i * 0.07}
        />
      ))}
      {/* three scenarios */}
      <path
        d="M186 168 C260 170 330 196 452 240"
        stroke={accent}
        strokeWidth="3.4"
        fill="none"
        strokeLinecap="round"
        className="inst-line"
      />
      <path
        d="M186 168 C260 160 340 150 452 150"
        stroke={BRAND.growth}
        strokeWidth="2.4"
        strokeDasharray="6 6"
        fill="none"
      />
      <path
        d="M186 168 C250 190 320 240 420 272"
        stroke={BRAND.clarity}
        strokeWidth="2.4"
        strokeDasharray="6 6"
        fill="none"
      />
      <circle cx="452" cy="240" r="6" fill={accent} className="inst-pulse" />
      <Card x={60} y={150} w={84} h={54} color={BRAND.growth}>
        <Lines x={74} y={168} w={54} />
      </Card>
      <Card x={500} y={110} w={96} h={60} color={accent} className="inst-float inst-float-b">
        <Check x={548} y={140} color={accent} s={1.3} />
      </Card>
      <Person
        x={200}
        y={440}
        scale={1.1}
        skin={SKIN[0]}
        hair={HAIR.black}
        style="afro"
        top={accent}
      />
      <Person
        x={440}
        y={440}
        scale={1.08}
        skin={SKIN[4]}
        hair={HAIR.brown}
        style="bun"
        top={BRAND.ink}
        card
      />
    </>
  );
}

/** Teams — alignment becomes visible in the work. */
function Teams({ accent }: { accent: string }) {
  const cols = [
    { x: 160, c: BRAND.clarity, n: 3 },
    { x: 272, c: accent, n: 2 },
    { x: 384, c: BRAND.growth, n: 3 },
  ];
  return (
    <>
      <rect
        x="140"
        y="70"
        width="360"
        height="210"
        rx="12"
        fill={BRAND.paper}
        stroke={BRAND.ink}
        strokeWidth="2.4"
      />
      {cols.map((c) => (
        <g key={c.x}>
          <rect x={c.x} y="86" width="96" height="10" rx="5" fill={c.c} />
          {Array.from({ length: c.n }, (_, i) => (
            <g key={i} className={i === 0 ? 'inst-float' : undefined}>
              <rect
                x={c.x}
                y={106 + i * 52}
                width="96"
                height="42"
                rx="6"
                fill={BRAND.paper}
                stroke={c.c}
                strokeOpacity="0.6"
                strokeWidth="1.6"
              />
              <Lines x={c.x + 10} y={120 + i * 52} w={64} />
            </g>
          ))}
        </g>
      ))}
      {/* signals passing between the team */}
      <g
        stroke={accent}
        strokeWidth="2.2"
        strokeDasharray="4 4"
        fill="none"
        strokeLinecap="round"
        className="inst-links"
      >
        <path d="M192 352 C220 322 252 322 280 352" />
        <path d="M300 352 C328 322 362 322 390 352" />
        <path d="M410 352 C438 322 470 322 498 352" />
      </g>
      <Person
        x={170}
        y={440}
        skin={SKIN[5]}
        hair={HAIR.grey}
        style="short"
        top={BRAND.ink}
        glasses
      />
      <Person
        x={290}
        y={440}
        scale={1.06}
        skin={SKIN[1]}
        hair={HAIR.black}
        style="bun"
        top={accent}
        card
      />
      <Person
        x={400}
        y={440}
        skin={SKIN[3]}
        hair={HAIR.black}
        style="hijab"
        top={BRAND.capability}
        cloth={BRAND.clarity}
      />
      <Person
        x={510}
        y={440}
        scale={1.04}
        skin={SKIN[0]}
        hair={HAIR.black}
        style="locs"
        top={BRAND.consistency}
        chair
      />
    </>
  );
}

/** SMEs — more capability, less fragmentation. */
function Smes({ accent }: { accent: string }) {
  const stripes = [
    BRAND.clarity,
    BRAND.paper,
    accent,
    BRAND.paper,
    BRAND.growth,
    BRAND.paper,
    BRAND.consistency,
    BRAND.paper,
  ];
  return (
    <>
      <rect
        x="170"
        y="150"
        width="300"
        height="236"
        rx="6"
        fill={BRAND.paper}
        stroke={BRAND.ink}
        strokeWidth="2.4"
      />
      {/* awning */}
      {stripes.map((c, i) => (
        <path
          key={i}
          d={`M${160 + i * 40} 150 h40 v26 a20 14 0 0 1 -40 0 Z`}
          fill={c}
          stroke={BRAND.ink}
          strokeWidth="1.6"
        />
      ))}
      <rect x="220" y="108" width="200" height="34" rx="6" fill={BRAND.ink} />
      <path
        d="M240 125 H400"
        stroke={BRAND.paper}
        strokeOpacity="0.7"
        strokeWidth="4"
        strokeLinecap="round"
      />
      {/* windows and door */}
      <rect
        x="190"
        y="214"
        width="96"
        height="80"
        rx="4"
        fill="#eef3f2"
        stroke={BRAND.ink}
        strokeWidth="2"
      />
      <rect
        x="354"
        y="214"
        width="96"
        height="80"
        rx="4"
        fill="#eef3f2"
        stroke={BRAND.ink}
        strokeWidth="2"
      />
      {[204, 230, 256].map((x) => (
        <rect key={x} x={x} y="260" width="18" height="30" rx="2" fill={accent} opacity="0.7" />
      ))}
      <path
        d="M368 270 L394 248 L414 258 L440 230"
        stroke={BRAND.growth}
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="298" y="246" width="44" height="140" rx="4" fill={BRAND.ink} />
      <circle cx="332" cy="318" r="3" fill={BRAND.growth} />
      {/* margin gauge */}
      <Card x={498} y={96} w={98} h={70} color={BRAND.growth} className="inst-float inst-float-b">
        <path
          d="M518 150 A29 29 0 0 1 576 150"
          stroke={BRAND.stone}
          strokeWidth="6"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d="M518 150 A29 29 0 0 1 568 132"
          stroke={BRAND.growth}
          strokeWidth="6"
          fill="none"
          strokeLinecap="round"
        />
      </Card>
      <Person
        x={120}
        y={440}
        scale={1.08}
        skin={SKIN[2]}
        hair={HAIR.black}
        style="short"
        top={accent}
        glasses
        card
      />
      <Person
        x={520}
        y={440}
        skin={SKIN[5]}
        hair={HAIR.auburn}
        style="bun"
        top={BRAND.capability}
      />
      <Person
        x={586}
        y={440}
        scale={0.9}
        skin={SKIN[0]}
        hair={HAIR.black}
        style="afro"
        top={BRAND.ink}
      />
    </>
  );
}

/** Organisations — technology strengthens responsibility, not blurs it. */
function Organisations({ accent }: { accent: string }) {
  const lit = new Set([2, 7, 9, 14, 19, 21, 26, 28]);
  const palette = [BRAND.clarity, BRAND.capability, BRAND.consistency, BRAND.growth];
  return (
    <>
      <rect
        x="250"
        y="62"
        width="140"
        height="300"
        rx="6"
        fill={BRAND.paper}
        stroke={BRAND.ink}
        strokeWidth="2.4"
      />
      <rect x="236" y="356" width="168" height="12" rx="3" fill={BRAND.ink} />
      {Array.from({ length: 32 }, (_, i) => {
        const col = i % 4;
        const row = Math.floor(i / 4);
        return (
          <rect
            key={i}
            x={264 + col * 30}
            y={80 + row * 34}
            width="22"
            height="22"
            rx="3"
            fill={lit.has(i) ? palette[(i + row) % 4] : '#e7e4de'}
          />
        );
      })}
      {/* accountability network from the floors to the people responsible */}
      <g
        stroke={BRAND.stone}
        strokeWidth="2"
        strokeDasharray="3 6"
        fill="none"
        className="inst-links"
      >
        <path d="M250 140 C190 140 170 180 140 196" />
        <path d="M390 120 C450 120 470 150 500 164" />
      </g>
      <Card x={62} y={170} w={92} h={76} color={BRAND.consistency}>
        <path
          d="M108 182 L128 188 V206 C128 220 118 228 108 234 C98 228 88 220 88 206 V188 Z"
          fill="none"
          stroke={BRAND.consistency}
          strokeWidth="2.4"
        />
        <Check x={107} y={208} color={BRAND.consistency} s={0.9} />
      </Card>
      <Card x={490} y={140} w={104} h={80} color={accent} className="inst-float inst-float-b">
        <circle cx="542" cy="160" r="7" fill={accent} />
        <path
          d="M542 167 V180 M514 180 H570 M514 180 V190 M542 180 V190 M570 180 V190"
          stroke={BRAND.ink}
          strokeOpacity="0.5"
          strokeWidth="2"
          fill="none"
        />
        {[514, 542, 570].map((x) => (
          <circle key={x} cx={x} cy="198" r="6" fill={BRAND.stone} />
        ))}
      </Card>
      <Person
        x={200}
        y={440}
        skin={SKIN[3]}
        hair={HAIR.black}
        style="headwrap"
        top={BRAND.ink}
        cloth={BRAND.growth}
      />
      <Person
        x={320}
        y={444}
        scale={1.1}
        skin={SKIN[4]}
        hair={HAIR.grey}
        style="short"
        top={accent}
        glasses
        card
      />
      <Person
        x={440}
        y={440}
        skin={SKIN[1]}
        hair={HAIR.black}
        style="afro"
        top={BRAND.capability}
      />
    </>
  );
}

const SCENES: Record<
  Exclude<AudienceSceneId, 'institution'>,
  (p: { accent: string }) => ReactNode
> = {
  individuals: Individuals,
  professionals: Professionals,
  creators: Creators,
  founders: Founders,
  teams: Teams,
  smes: Smes,
  organisations: Organisations,
};

/** The illustrated scene for an audience, in place of a stock photo. */
export function AudienceScene({
  id,
  accent,
  title,
}: {
  id: AudienceSceneId;
  accent: string;
  title?: string;
}) {
  if (id === 'institution') return <InstitutionHeroScene title={title} />;
  const Scene = SCENES[id];
  return (
    <Frame title={title} accent={accent}>
      <Scene accent={accent} />
    </Frame>
  );
}
