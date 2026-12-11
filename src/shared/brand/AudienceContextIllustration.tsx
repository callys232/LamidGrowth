import type { ReactNode } from 'react';
import './audience-context-illustration.css';

/** Where the glass card sits, chosen per photo so it never covers a face or the logo chip. */
type Place = 'bl' | 'br' | 'tr';

interface SceneMeta {
  kicker: string;
  title: string;
  photo: string;
  alt: string;
  place: Place;
  /** Drop the diagram where faces sit low in the frame, so the card stays beneath them. */
  compact?: boolean;
  viz: ReactNode;
  chips: [string, string, string?];
  /** Index of the chip that carries the accent. */
  lead: number;
}

const SCENES: Record<string, SceneMeta> = {
  individuals: {
    kicker: 'Personal clarity',
    title: 'Competing priorities → one calm timeline',
    photo: '/media/people/individuals.jpg',
    alt: 'A woman planning on a tablet at a table by tall office windows',
    place: 'bl',
    viz: (
      <svg className="aud-vec" viewBox="0 0 260 96" aria-hidden="true">
        <path className="aud-flow-line" d="M22 18 C 86 18, 96 48, 134 48" />
        <path className="aud-flow-line aud-delay-1" d="M22 48 L 134 48" />
        <path className="aud-flow-line aud-delay-2" d="M22 78 C 86 78, 96 48, 134 48" />
        <path className="aud-flow-line aud-flow-strong" d="M134 48 L 236 48" />
        <circle cx="22" cy="18" r="5" className="aud-dot-muted" />
        <circle cx="22" cy="48" r="5" className="aud-dot-muted" />
        <circle cx="22" cy="78" r="5" className="aud-dot-muted" />
        <circle cx="134" cy="48" r="9" className="aud-dot-accent aud-pulse" />
        <circle cx="236" cy="48" r="7" className="aud-dot-teal" />
      </svg>
    ),
    chips: ['3 priorities', '1 clear focus'],
    lead: 1,
  },
  professionals: {
    kicker: 'Capability path',
    title: 'Current role → next stage readiness',
    photo: '/media/people/professionals.jpg',
    alt: 'A professional taking notes beside her laptop at a desk',
    place: 'br',
    viz: (
      <svg className="aud-vec" viewBox="0 0 260 96" aria-hidden="true">
        <defs>
          <linearGradient id="aud-prof-grad" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.2" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d="M20 84 C 85 80, 120 46, 236 14 L 236 84 Z" fill="url(#aud-prof-grad)" />
        <path className="aud-flow-line aud-flow-strong" d="M20 84 C 85 80, 120 46, 236 14" />
        <circle cx="26" cy="82" r="6" className="aud-dot-muted" />
        <circle cx="126" cy="50" r="7" className="aud-dot-accent aud-pulse" />
        <circle cx="232" cy="16" r="8" className="aud-dot-teal" />
      </svg>
    ),
    chips: ['Current', 'Gap closed', 'Next stage'],
    lead: 1,
  },
  creators: {
    kicker: 'Studio + business',
    title: 'Creative craft backed by clear pricing',
    photo: '/media/people/creators.jpg',
    alt: 'A designer sewing a bold printed garment in her studio',
    place: 'bl',
    viz: (
      <svg className="aud-vec" viewBox="0 0 260 96" aria-hidden="true">
        {/* A three-tier price ladder with the margin line it protects. */}
        <line x1="16" y1="84" x2="244" y2="84" className="aud-axis" />
        <rect x="30" y="54" width="46" height="30" rx="6" className="aud-wire-box" />
        <rect x="106" y="36" width="46" height="48" rx="6" className="aud-wire-box is-active" />
        <rect x="182" y="16" width="46" height="68" rx="6" className="aud-wire-box" />
        <path className="aud-flow-line aud-flow-strong" d="M53 46 L 129 28 L 205 9" />
        <circle cx="129" cy="28" r="6" className="aud-dot-accent aud-pulse" />
        <text x="53" y="74" className="aud-vec-label">
          Base
        </text>
        <text x="129" y="64" className="aud-vec-label is-accent">
          Core
        </text>
        <text x="205" y="54" className="aud-vec-label">
          Premium
        </text>
      </svg>
    ),
    chips: ['Craft', 'Pricing', 'Pipeline'],
    lead: 1,
  },
  founders: {
    kicker: 'Scenario modelling',
    title: 'Runway, cash flow & transparent assumptions',
    photo: '/media/people/founders.jpg',
    alt: 'Two founders smiling with their laptops',
    place: 'bl',
    viz: (
      <svg className="aud-vec" viewBox="0 0 260 96" aria-hidden="true">
        <path className="aud-flow-line aud-flow-strong" d="M24 74 C 90 66, 150 34, 236 12" />
        <path className="aud-flow-line aud-delay-1" d="M24 74 C 95 68, 155 54, 236 44" />
        <path className="aud-flow-line aud-delay-2" d="M24 74 C 100 74, 160 78, 236 78" />
        <circle cx="24" cy="74" r="6" className="aud-dot-accent" />
        <circle cx="236" cy="12" r="6" className="aud-dot-teal aud-pulse" />
        <circle cx="236" cy="44" r="5" className="aud-dot-accent" />
        <circle cx="236" cy="78" r="5" className="aud-dot-muted" />
      </svg>
    ),
    chips: ['Upside', 'Base', 'Runway floor'],
    lead: 0,
  },
  teams: {
    kicker: 'Shared rhythm',
    title: 'Priorities, blockers & owners in sync',
    photo: '/media/people/teams.jpg',
    alt: 'A team meeting around a table with a LAMID ONE chart on screen',
    place: 'tr',
    viz: (
      <svg className="aud-vec" viewBox="0 0 260 96" aria-hidden="true">
        <circle cx="130" cy="48" r="34" className="aud-wire-ring" />
        <path className="aud-flow-line aud-flow-strong" d="M62 48 L 130 16 L 198 48 L 130 80 Z" />
        <circle cx="62" cy="48" r="8" className="aud-dot-teal aud-pulse" />
        <circle cx="130" cy="16" r="8" className="aud-dot-accent" />
        <circle cx="198" cy="48" r="8" className="aud-dot-teal aud-pulse" />
        <circle cx="130" cy="80" r="8" className="aud-dot-muted" />
      </svg>
    ),
    chips: ['Priorities', 'Blockers', 'Owners'],
    lead: 1,
  },
  smes: {
    kicker: 'Flow & margin',
    title: 'Clear bottlenecks → steady operating margin',
    photo: '/media/people/smes.jpg',
    alt: 'A small business owner smiling over the counter of her shop',
    place: 'bl',
    viz: (
      <svg className="aud-vec" viewBox="0 0 260 96" aria-hidden="true">
        <rect x="22" y="28" width="46" height="40" rx="10" className="aud-wire-box" />
        <rect x="106" y="34" width="48" height="28" rx="8" className="aud-wire-box is-active" />
        <rect x="192" y="22" width="46" height="52" rx="10" className="aud-wire-box" />
        <path className="aud-flow-line aud-flow-strong" d="M68 48 L 106 48 M154 48 L 192 48" />
        <circle cx="130" cy="48" r="6" className="aud-dot-accent aud-pulse" />
        <circle cx="215" cy="48" r="6" className="aud-dot-teal" />
      </svg>
    ),
    chips: ['Inputs', 'Fix constraint', 'Margin'],
    lead: 1,
  },
  organisations: {
    kicker: 'Scale & control',
    title: 'Strategy, capability & clear accountability',
    photo: '/media/people/organisations.jpg',
    alt: 'Two colleagues reviewing documents together at a laptop',
    place: 'bl',
    compact: true,
    viz: (
      <svg className="aud-vec" viewBox="0 0 260 96" aria-hidden="true">
        <rect x="92" y="8" width="76" height="22" rx="7" className="aud-wire-box is-active" />
        <rect x="24" y="62" width="62" height="24" rx="7" className="aud-wire-box" />
        <rect x="99" y="62" width="62" height="24" rx="7" className="aud-wire-box" />
        <rect x="174" y="62" width="62" height="24" rx="7" className="aud-wire-box" />
        <path
          className="aud-flow-line aud-flow-strong"
          d="M130 30 V46 M55 46 H205 M55 46 V62 M130 46 V62 M205 46 V62"
        />
        <circle cx="130" cy="19" r="5" className="aud-dot-accent aud-pulse" />
      </svg>
    ),
    chips: ['Strategy', 'Teams', 'Audit trail'],
    lead: 0,
  },
  social: {
    kicker: 'Community impact',
    title: 'Programmes, partners & measurable outcomes',
    photo: '/media/people/institutions.jpg',
    alt: 'Three colleagues working through a programme on a laptop',
    place: 'br',
    viz: (
      <svg className="aud-vec" viewBox="0 0 260 96" aria-hidden="true">
        <path className="aud-flow-line" d="M48 70 Q 130 6, 212 70" />
        <path className="aud-flow-line aud-flow-strong aud-delay-1" d="M48 70 Q 130 88, 212 70" />
        <circle cx="48" cy="70" r="8" className="aud-dot-teal" />
        <circle cx="130" cy="28" r="9" className="aud-dot-accent aud-pulse" />
        <circle cx="212" cy="70" r="8" className="aud-dot-teal" />
      </svg>
    ),
    chips: ['Programmes', 'Partners', 'Impact'],
    lead: 1,
  },
};

/**
 * The audience's own people, in a branded photo, with one glass card showing the work LAMID ONE
 * helps them do. The photo carries the only LAMID ONE logo in the frame.
 */
export function AudienceContextIllustration({
  audienceId,
  audienceName,
  ratio = '4 / 3',
}: {
  audienceId: string;
  audienceName: string;
  ratio?: string;
}) {
  const scene = SCENES[audienceId] ?? SCENES.professionals;

  return (
    <figure
      className="aud-context-visual"
      data-audience={audienceId}
      data-place={scene.place}
      data-compact={scene.compact ? '' : undefined}
      style={{ aspectRatio: ratio }}
    >
      <img
        className="aud-context-photo"
        src={scene.photo}
        alt={`${audienceName}: ${scene.alt}`}
        loading="lazy"
        decoding="async"
      />
      <span className="aud-context-scrim" aria-hidden="true" />
      <figcaption className="aud-glass">
        <span className="aud-context-kicker">{scene.kicker}</span>
        <span className="aud-context-caption">{scene.title}</span>
        {scene.viz}
        <span className="aud-chip-row">
          {scene.chips.filter(Boolean).map((chip, i) => (
            <span key={chip} className={i === scene.lead ? 'aud-chip is-accent' : 'aud-chip'}>
              {chip}
            </span>
          ))}
        </span>
      </figcaption>
    </figure>
  );
}
