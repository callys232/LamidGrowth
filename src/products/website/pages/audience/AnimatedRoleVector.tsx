import type { AudienceSceneId } from '../../../../shared/brand/institution/AudienceScenes';

export interface RoleVisualConfig {
  accent: string;
  tint: string;
  photo: string;
  photoAlt: string;
  /** Describes the drawn scene (shared/brand/institution/AudienceScenes). */
  sceneAlt?: string;
  suites: Array<{ label: string; to: string }>;
  characterVariant: 'solo' | 'pair' | 'builder' | 'leader';
  /** Draws this LAMID ONE illustration in place of the photo (shared/brand/institution). */
  scene?: AudienceSceneId;
}

/** Institutions and social/community organisations: brand Consistency teal (their lead pillar),
 * with the institution illustration set instead of a stock enterprise photo. */
const INSTITUTION_VISUAL: RoleVisualConfig = {
  accent: '#2f6f73',
  tint: 'light-dark(#eef5f4, rgba(47, 111, 115, 0.16))',
  photo: '/media/people/institutions.jpg',
  photoAlt:
    'A mixed group of young community members working through a plan together on laptops',
  sceneAlt:
    'An institution standing on the LAMID ONE pillars, connected to a diverse group of staff and community members, with a person signing off the review',
  suites: [
    { label: 'Risk & Governance', to: '/product/risk-governance' },
    { label: 'Operations', to: '/product/operations' },
    { label: 'People & Skills', to: '/product/people' },
    { label: 'Expert Advisory', to: '/product/advisory' },
  ],
  characterVariant: 'pair',
  scene: 'institution',
};

export const ROLE_VISUALS: Record<string, RoleVisualConfig> = {
  individuals: {
    accent: '#0284c7',
    tint: 'light-dark(#f0f9ff, rgba(2, 132, 199, 0.14))',
    photo: '/media/people/individuals.jpg',
    photoAlt: 'A Black woman working on a tablet in a bright, glass-walled office',
    sceneAlt: 'Illustration: a person at a desk bringing three competing priorities into one clear focus',
    suites: [
      { label: 'Decisions', to: '/product/decisions' },
      { label: 'People & Skills', to: '/product/people' },
    ],
    scene: 'individuals',
    characterVariant: 'solo',
  },
  professionals: {
    accent: '#0d9488',
    tint: 'light-dark(#f0fdfa, rgba(13, 148, 136, 0.14))',
    photo: '/media/people/professionals.jpg',
    photoAlt: 'A Black professional woman reviewing notes at her laptop in a boardroom',
    sceneAlt: 'Illustration: a professional climbing a stepped career path, earning skills on the way to a goal flag, with a mentor nearby',
    suites: [
      { label: 'Strategy', to: '/product/strategy' },
      { label: 'Expert Advisory', to: '/product/advisory' },
    ],
    scene: 'professionals',
    characterVariant: 'solo',
  },
  creators: {
    accent: '#c12129',
    tint: 'light-dark(#fff1f2, rgba(193, 33, 41, 0.14))',
    photo: '/media/people/creators.jpg',
    photoAlt: 'An African fashion designer sewing vibrant fabric on a sewing machine in her Lagos studio',
    sceneAlt: 'Illustration: a creator at an easel whose artwork connects to priced products and sales growth',
    suites: [
      { label: 'Growth & Change', to: '/product/growth-change' },
      { label: 'Finance', to: '/product/finance' },
    ],
    scene: 'creators',
    characterVariant: 'builder',
  },
  founders: {
    accent: '#d97706',
    tint: 'light-dark(#fffbeb, rgba(217, 119, 6, 0.14))',
    photo: '/media/people/founders.jpg',
    photoAlt: 'Two Black women founders smiling, each holding a laptop',
    sceneAlt: 'Illustration: two founders either side of a cash runway chart showing three scenarios',
    suites: [
      { label: 'Strategy', to: '/product/strategy' },
      { label: 'Finance', to: '/product/finance' },
      { label: 'Decisions', to: '/product/decisions' },
    ],
    scene: 'founders',
    characterVariant: 'leader',
  },
  teams: {
    accent: '#059669',
    tint: 'light-dark(#ecfdf5, rgba(5, 150, 105, 0.14))',
    photo: '/media/people/teams.jpg',
    photoAlt: 'A diverse team, including a woman in a hijab, meeting around a table in front of a LAMID ONE screen',
    sceneAlt: 'Illustration: four team members, one using a wheelchair, in front of a shared delivery board, passing signals between them',
    suites: [
      { label: 'Operations', to: '/product/operations' },
      { label: 'People & Skills', to: '/product/people' },
    ],
    scene: 'teams',
    characterVariant: 'pair',
  },
  smes: {
    accent: '#4f46e5',
    tint: 'light-dark(#eef2ff, rgba(79, 70, 229, 0.14))',
    photo: '/media/people/smes.jpg',
    photoAlt: 'A smiling Black business owner leaning out of her café window',
    sceneAlt: 'Illustration: a small business shopfront with its owner and staff and a margin gauge',
    suites: [
      { label: 'Operations', to: '/product/operations' },
      { label: 'Finance', to: '/product/finance' },
      { label: 'Growth & Change', to: '/product/growth-change' },
    ],
    scene: 'smes',
    characterVariant: 'pair',
  },
  enterprises: {
    accent: '#7c3aed',
    tint: 'light-dark(#f5f3ff, rgba(124, 58, 237, 0.14))',
    photo: '/media/people/organisations.jpg',
    photoAlt: 'A young Black woman leading a discussion with senior colleagues over documents and a laptop',
    sceneAlt: 'Illustration: an organisation’s tower with lit floors linked to a governance shield and an accountability chart, with three leaders in front',
    suites: [
      { label: 'Risk & Governance', to: '/product/risk-governance' },
      { label: 'Strategy', to: '/product/strategy' },
      { label: 'Decisions', to: '/product/decisions' },
    ],
    scene: 'organisations',
    characterVariant: 'leader',
  },
  organisations: {
    accent: '#7c3aed',
    tint: 'light-dark(#f5f3ff, rgba(124, 58, 237, 0.14))',
    photo: '/media/people/organisations.jpg',
    photoAlt: 'A young Black woman leading a discussion with senior colleagues over documents and a laptop',
    sceneAlt: 'Illustration: an organisation’s tower with lit floors linked to a governance shield and an accountability chart, with three leaders in front',
    suites: [
      { label: 'Risk & Governance', to: '/product/risk-governance' },
      { label: 'Strategy', to: '/product/strategy' },
      { label: 'Decisions', to: '/product/decisions' },
    ],
    scene: 'organisations',
    characterVariant: 'leader',
  },
  institutions: INSTITUTION_VISUAL,
  // The /who-its-for/institutions page is the 'social' audience (shared/brand/audiences.ts); it
  // used to miss this table and fall back to the founders photo and colours.
  social: INSTITUTION_VISUAL,
  'social-community': {
    accent: '#0891b2',
    tint: 'light-dark(#ecfeff, rgba(8, 145, 178, 0.14))',
    photo: '/media/people/institutions.jpg',
    photoAlt: 'Community and mission teams coordinating programmes reliably',
    suites: [
      { label: 'Operations', to: '/product/operations' },
      { label: 'Risk & Governance', to: '/product/risk-governance' },
    ],
    characterVariant: 'pair',
  },
};

/** Animated SVG vector character with moving nodes, gesturing arm, and floating signals. */
export function AnimatedRoleCharacter({
  variant = 'solo',
  accent = '#0284c7',
}: {
  variant?: 'solo' | 'pair' | 'builder' | 'leader';
  accent?: string;
}) {
  return (
    <svg
      className="aud-char-svg"
      viewBox="0 0 180 140"
      fill="none"
      aria-hidden="true"
      style={{ '--char-accent': accent } as React.CSSProperties}
    >
      {/* Orbiting background pulse rings */}
      <circle className="aud-char-ring" cx="90" cy="70" r="54" stroke={accent} strokeWidth="1.2" strokeDasharray="4 4" opacity="0.35" />
      <circle className="aud-char-node aud-node-1" cx="38" cy="42" r="5" fill={accent} />
      <circle className="aud-char-node aud-node-2" cx="144" cy="38" r="6" fill={accent} opacity="0.7" />
      <circle className="aud-char-node aud-node-3" cx="148" cy="102" r="4.5" fill={accent} opacity="0.85" />

      {variant === 'pair' ? (
        <>
          {/* Left Character */}
          <g className="aud-char-body">
            <circle cx="64" cy="52" r="13" fill={accent} />
            <path d="M44 106C44 86 52 74 64 74C76 74 84 86 84 106" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="2.5" strokeLinecap="round" />
          </g>
          {/* Right Character */}
          <g className="aud-char-body-delay">
            <circle cx="116" cy="54" r="12" fill="#0d1a2b" className="aud-char-ink" />
            <path d="M97 106C97 87 105 76 116 76C127 76 135 87 135 106" fill={accent} fillOpacity="0.14" stroke={accent} strokeWidth="2.5" strokeLinecap="round" />
          </g>
          {/* Passing signal arc between pair */}
          <path className="aud-char-signal" d="M76 62C84 52 96 52 104 62" stroke={accent} strokeWidth="2.2" strokeLinecap="round" strokeDasharray="4 3" />
        </>
      ) : (
        <>
          {/* Center Hero Character */}
          <g className="aud-char-body">
            <circle cx="90" cy="48" r="14" fill={accent} />
            <path d="M64 110C64 85 75 72 90 72C105 72 116 85 116 110" fill={accent} fillOpacity="0.2" stroke={accent} strokeWidth="2.5" strokeLinecap="round" />
            {/* Animated gesturing arm */}
            <path className="aud-char-arm" d="M108 82L130 64" stroke={accent} strokeWidth="3.5" strokeLinecap="round" />
          </g>
          {/* Floating decision card held in air */}
          <g className="aud-char-float-card">
            <rect x="118" y="42" width="38" height="24" rx="6" fill="currentColor" fillOpacity="0.08" stroke={accent} strokeWidth="1.6" />
            <path d="M125 51H148M125 57H140" stroke={accent} strokeWidth="2" strokeLinecap="round" />
          </g>
        </>
      )}
    </svg>
  );
}
