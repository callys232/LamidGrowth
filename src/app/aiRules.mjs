import { z } from 'zod';

export const sourceKinds = [
  'objective',
  'action',
  'knowledge',
  'progress',
  'review',
  'notification',
  'job',
  'proposal',
  'submission',
  'kpi',
  'opportunity',
  'experiment',
  // Current, subject-bound results of catalog tool runs (see capabilities.mjs).
  'tool_result',
];
export const changeModes = ['block', 'ask', 'allow'];
export const aiRulesSchema = z
  .object({
    pathways: z.boolean().default(true),
    reviews: z.boolean().default(true),
    specialists: z.boolean().default(true),
    documents: z.boolean().default(true),
    deliverableReviews: z.boolean().default(true),
    workflowCommands: z.boolean().default(true),
    // The dashboard's AI briefing (dashboardBriefing.mjs), separate from goal reviews.
    briefings: z.boolean().default(true),
    // The orchestrator (orchestrator.mjs): AI plans for a goal, and multi-step agent sessions.
    goalPlans: z.boolean().default(true),
    agentSessions: z.boolean().default(true),
    // Whether ratings and finished workflows may reorder suggestions and steer AI plans.
    learnFromOutcomes: z.boolean().default(true),
    humanHandoffs: z.boolean().default(true),
    // Companion specialists this workspace has switched off, and whether a paid specialist runs at
    // once ('allow') or first shows its name and price for approval ('ask'). Every gate defaults to
    // asking the person: a workspace opts in to running things unasked, never the other way round.
    blockedSpecialists: z.array(z.string().max(80)).max(50).default([]),
    specialistRuns: z.enum(['ask', 'allow']).default('ask'),
    // Multi-step sessions: the most steps one may take, and what each kind of step needs.
    // 'ask' pauses the session until the person approves that step; 'block' never offers it.
    maxSessionSteps: z.number().int().min(1).max(6).default(4),
    sessions: z
      .object({
        lookups: z.enum(changeModes).default('ask'),
        toolRuns: z.enum(changeModes).default('ask'),
        consults: z.enum(changeModes).default('ask'),
      })
      .strict()
      .default({}),
    allowedSources: z.array(z.enum(sourceKinds)).max(sourceKinds.length).default(sourceKinds),
    maxPointsPerRequest: z.number().int().min(0).max(10000).default(100),
    instructions: z.string().trim().max(2000).default(''),
    changes: z
      .object({
        'action.prepare': z.enum(changeModes).default('ask'),
        'progress.snapshot': z.enum(changeModes).default('ask'),
        'review.reminder': z.enum(changeModes).default('ask'),
        'capability.run': z.enum(changeModes).default('ask'),
        // Moving a goal to its next lifecycle stage when a completed tool result is evidence for
        // it (see goalNavigator.mjs). "ask" returns the move for the person to confirm.
        'goal.advance': z.enum(changeModes).default('ask'),
      })
      .strict()
      .default({}),
  })
  .strict();

export function rulesFor(policy) {
  return aiRulesSchema.parse(policy?.rules || {});
}
export async function readAIRules(store, workspaceId) {
  const policy = (await store.records(workspaceId, 'ai_policy'))[0];
  return { ...policy, version: policy?.version || 0, rules: rulesFor(policy) };
}
export function enforceFeature(policy, feature, points = 0) {
  const rules = rulesFor(policy);
  if (rules[feature] !== true)
    throw Object.assign(
      new Error(`Your AI rules block ${feature}. Update AI Settings to allow it.`),
      { status: 403 },
    );
  if (points > rules.maxPointsPerRequest)
    throw Object.assign(
      new Error('This request exceeds your AI points limit. Update AI Settings to allow it.'),
      { status: 403 },
    );
  return rules;
}
export function scopeAIPayload(policy, payload, feature) {
  const rules = enforceFeature(policy, feature);
  const sources = payload.sources.filter((source) => rules.allowedSources.includes(source.kind));
  if (payload.sources.length > 0 && !sources.length)
    throw Object.assign(
      new Error('Your AI data rules do not allow any of the context needed for this request.'),
      { status: 403 },
    );
  return { ...payload, sources, planningPreferences: rules.instructions };
}
