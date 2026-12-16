import type { Context } from '../../../types';

/** The demo personas and tiers on their own, so light modules (the demo-session flag, the shell
 * banner) can use them without pulling in the seeded sample content. */
export type DemoProfile = Context | 'Freelancer';
export const PROFILES: DemoProfile[] = [
  'Individual',
  'Professional',
  'Freelancer',
  'Creator',
  'Founder',
  'Team',
  'SME',
  'Enterprise',
  'Institution',
];
/** What a real workspace can be (workspaces.tier). Sample goals and amounts are written per tier. */
export const WORKSPACE_TIERS = ['individual', 'team', 'enterprise'] as const;
export type WorkspaceTier = (typeof WORKSPACE_TIERS)[number];

/** One demo tier per pricing plan. Must match `tiers` in src/shared/demoCapabilities.json, which
 * decides the tools each one opens (tests/demo-tiers.test.mjs). 'individual' is the Personal plan:
 * the value is kept because saved demos and emailed links already store it. */
export const TIERS = ['free', 'individual', 'professional', 'team', 'enterprise'] as const;
export type DemoTier = (typeof TIERS)[number];
export const DEFAULT_TIER: DemoTier = 'individual';
/** Plan names as shown on the pricing page. */
export const TIER_LABELS: Record<DemoTier, string> = {
  free: 'Free',
  individual: 'Personal',
  professional: 'Professional',
  team: 'Team',
  enterprise: 'Enterprise',
};
/** Free, Personal and Professional are all one-person workspaces. */
export const workspaceTierFor = (tier: DemoTier): WorkspaceTier =>
  tier === 'team' || tier === 'enterprise' ? tier : 'individual';
