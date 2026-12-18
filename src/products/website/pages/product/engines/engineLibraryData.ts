import {
  ChartNoAxesCombined,
  ClipboardCheck,
  Compass,
  MessagesSquare,
  ShieldCheck,
  Sprout,
  UsersRound,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import { audiences } from '../../../../../shared/brand';
import { ROLE_VISUALS } from '../../audience/AnimatedRoleVector';
import { productSuites } from '../productSuitesData';
import type { ProductEngineItem, ProductSuiteConfig } from '../ProductSuitePage';

/** Plans, mirrored from src/app/plans.mjs (PLANS) and the public pricing page. */
export type TierId = 'free' | 'personal' | 'professional' | 'team' | 'enterprise';
export interface Tier {
  id: TierId;
  name: string;
  price: string;
  note: string;
  forWho: string;
  seats: string[];
}
export const TIERS: Tier[] = [
  {
    id: 'free',
    name: 'Free',
    price: '$0',
    note: '100 points a month + 500 welcome',
    forWho: 'To try LAMID ONE',
    seats: ['Clarity'],
  },
  {
    id: 'personal',
    name: 'Personal',
    price: '$25',
    note: 'a month · 600 points',
    forWho: 'Individuals and creators',
    seats: ['Clarity', 'Consistency'],
  },
  {
    id: 'professional',
    name: 'Professional',
    price: '$39',
    note: 'a month · 1,500 points',
    forWho: 'Professionals and founders',
    seats: ['Clarity', 'Consistency', 'Growth', 'Finance'],
  },
  {
    id: 'team',
    name: 'Team',
    price: '$29',
    note: 'per person a month · 3–10 people',
    forWho: 'Teams and small businesses',
    seats: ['Clarity', 'Consistency', 'Growth', 'Finance', 'Capability'],
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    price: 'Custom',
    note: 'by agreement',
    forWho: 'Organisations and institutions',
    seats: ['Clarity', 'Consistency', 'Growth', 'Finance', 'Capability'],
  },
];
const tierIndex = (id: TierId) => TIERS.findIndex((t) => t.id === id);

/** Points each engine run uses (the catalog's flat cost; src/app/engines.mjs). */
export const ENGINE_POINTS = 35;

export interface LibrarySuite {
  id: string;
  name: string;
  icon: LucideIcon;
  /** The seat (home engine group) that opens this suite's engines. */
  seat: string;
  /** The first plan that includes the seat. */
  tier: TierId;
  thumb: string;
  config: ProductSuiteConfig;
  engines: ProductEngineItem[];
  /** Expert Advisory is engaged per piece of work, not run as an engine. */
  service: boolean;
}

const SUITE_META: { id: string; icon: LucideIcon; seat: string; tier: TierId }[] = [
  { id: 'strategy', icon: Compass, seat: 'Clarity', tier: 'free' },
  { id: 'decisions', icon: ClipboardCheck, seat: 'Clarity', tier: 'free' },
  { id: 'operations', icon: Workflow, seat: 'Consistency', tier: 'personal' },
  { id: 'risk-governance', icon: ShieldCheck, seat: 'Consistency', tier: 'personal' },
  { id: 'finance', icon: ChartNoAxesCombined, seat: 'Finance', tier: 'professional' },
  { id: 'growth-change', icon: Sprout, seat: 'Growth', tier: 'professional' },
  { id: 'people', icon: UsersRound, seat: 'Capability', tier: 'team' },
  { id: 'advisory', icon: MessagesSquare, seat: 'Advisers', tier: 'enterprise' },
];

export const LIBRARY_SUITES: LibrarySuite[] = SUITE_META.map((meta) => {
  const config = productSuites[meta.id];
  return {
    ...meta,
    name: config.name,
    thumb: `/media/suites/${meta.id}-3d.jpg`,
    config,
    engines: config.engines,
    service: meta.id === 'advisory',
  };
});

export const ENGINE_COUNT = LIBRARY_SUITES.filter((s) => !s.service).reduce(
  (n, s) => n + s.engines.length,
  0,
);

/** Which plans open a suite: its first plan and every plan above it. */
export const tiersFor = (suite: LibrarySuite) =>
  TIERS.filter((t) => tierIndex(t.id) >= tierIndex(suite.tier));

/** How each user group works with a tool: the scope they point it at and how they review it. */
interface GroupLens {
  scope: string;
  review: string;
  tier: TierId;
}
const LENSES: Record<string, GroupLens> = {
  individuals: {
    scope: 'your own priorities, money and next steps',
    review: 'Keep the result private, or share it with an adviser you choose.',
    tier: 'free',
  },
  professionals: {
    scope: 'your role, your clients’ briefs and your next career stage',
    review: 'Bring the result to a client, a manager or a mentor.',
    tier: 'professional',
  },
  creators: {
    scope: 'the business behind your work: offers, pricing and audience',
    review: 'Use it to decide what to make next and what to charge.',
    tier: 'personal',
  },
  founders: {
    scope: 'the company: runway, team and the bets you are making',
    review: 'Review it with co-founders, investors or a fractional executive.',
    tier: 'professional',
  },
  teams: {
    scope: 'the team’s shared work, owners and weekly rhythm',
    review: 'Review it together in your next team check-in.',
    tier: 'team',
  },
  smes: {
    scope: 'the business: operations, cash and the people who run it',
    review: 'Take it to your managers and act on the first fix this month.',
    tier: 'team',
  },
  organisations: {
    scope: 'portfolios, divisions and the governance around them',
    review: 'Bring it to the accountable owner, committee or board.',
    tier: 'enterprise',
  },
  social: {
    scope: 'programmes, partners and the communities you serve',
    review: 'Report it to trustees, funders or the accountable committee.',
    tier: 'enterprise',
  },
};

const SUITE_BY_LABEL: Record<string, string> = {
  Strategy: 'strategy',
  Decisions: 'decisions',
  'People & Skills': 'people',
  Operations: 'operations',
  Finance: 'finance',
  'Risk & Governance': 'risk-governance',
  'Growth & Change': 'growth-change',
  'Expert Advisory': 'advisory',
};

export interface LibraryGroup {
  id: string;
  name: string;
  lead: string;
  photo: string;
  photoAlt: string;
  accent: string;
  tier: TierId;
  suites: string[];
  lens: GroupLens;
}

export const LIBRARY_GROUPS: LibraryGroup[] = audiences.map((a) => {
  const visual = ROLE_VISUALS[a.id] ?? ROLE_VISUALS.founders;
  const lens = LENSES[a.id] ?? LENSES.individuals;
  return {
    id: a.id,
    name: a.name,
    lead: a.lead.words,
    photo: visual.photo,
    photoAlt: visual.photoAlt,
    accent: visual.accent,
    tier: lens.tier,
    suites: visual.suites.map((s) => SUITE_BY_LABEL[s.label]).filter(Boolean),
    lens,
  };
});

/** "How {group} use {engine}", built from the group's lens and the engine's own purpose. */
export function groupUse(group: LibraryGroup, engine: ProductEngineItem, suite: LibrarySuite) {
  const opens = TIERS[Math.max(tierIndex(group.tier), tierIndex(suite.tier))];
  return {
    point: `Point ${engine.name} at ${group.lens.scope}.`,
    does: engine.purpose,
    review: group.lens.review,
    plan: opens,
    included: tierIndex(group.tier) >= tierIndex(suite.tier),
  };
}
