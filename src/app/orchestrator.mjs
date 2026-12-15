import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requirePermission } from './policy.mjs';
import { scopedProvider } from './aiPolicy.mjs';
import { readAIRules, enforceFeature } from './aiRules.mjs';
import { requireApprovedModel } from './models.mjs';
import { TOOLS, PRIMARY } from './toolCatalog/catalog.mjs';
import { classifyGoal, playFor, scoreTools, goalPrefill, GOAL_TYPES } from './goalNavigator.mjs';
import { hasToolAccess } from './entitlements.mjs';
import { purchasedIds, sourceIds, runEngine, ENGINE_POINTS_COST } from './engines.mjs';
import { resolveCapability, executeCapability } from './capabilities.mjs';
import { agentManifests } from './agents.mjs';
import {
  recordOutcome,
  learnedOutcomes,
  boostFrom,
  applyBoost,
  OUTCOMES,
} from './orchestrationFeedback.mjs';

// The orchestrator: AI planning for a goal, plans a person adopts as governed workflows, a bounded
// multi-step agent loop whose specialists share what they find, and learning from outcomes.
//
// What it will not do, by design: write to goals, actions or workflows on its own. A plan is a
// proposal until a person adopts it; an adopted plan is a draft workflow the owner starts, whose
// writes still wait for approval under the workspace's AI rules. The agent loop can look things
// up, run catalog tools and consult specialists — the same charged, permission-checked paths a
// person uses — inside a step limit and a points budget the person sets.

export const PLAN_POINTS = 20;
export const STEP_POINTS = 10;
const MAX_STEPS = 6;
const SCRATCH_OUTPUT = 1500;

const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};

// Specialists a session may consult: answer from a message (and the session's goal), decide
// nothing, and need no job, proposal or milestone selected.
const CONSULTABLE = [
  'context-curator',
  'diagnostic-intelligence',
  'signal-monitoring',
  'capability-mapper',
  'performance-analytics',
  'market-intelligence',
  'opportunity-signals',
  'experiment-builder',
  'goal-advisor',
];
const SPECIALISTS = Object.fromEntries(
  agentManifests.filter((a) => CONSULTABLE.includes(a.id)).map((a) => [a.id, a]),
);
// Record kinds the lookup tool may search, each still subject to the workspace's allowed sources.
const SEARCHABLE = [
  'objective',
  'action',
  'knowledge',
  'progress',
  'review',
  'kpi',
  'opportunity',
  'experiment',
];

const planInput = z
  .object({
    goalId: z.string().uuid(),
    mode: z.enum(['ai', 'template']).default('ai'),
    consent: z.boolean().default(false),
  })
  .strict();
const adoptInput = z
  .object({
    version: z.number().int().positive(),
    expiresInDays: z.number().int().min(1).max(30).default(14),
  })
  .strict();
const sessionInput = z
  .object({
    question: z.string().trim().min(1).max(2000),
    goalId: z.string().uuid().optional(),
    consent: z.literal(true, {
      errorMap: () => ({ message: 'Confirm consent to share workspace context with external AI.' }),
    }),
    maxSteps: z.number().int().min(1).max(MAX_STEPS).optional(),
    pointsBudget: z.number().int().min(STEP_POINTS).max(10000).default(100),
  })
  .strict();
const decideInput = z
  .object({
    version: z.number().int().positive(),
    decision: z.enum(['approve', 'decline', 'stop']),
  })
  .strict();
const feedbackInput = z
  .object({
    source: z.enum(['plan', 'session']),
    sourceId: z.string().uuid(),
    toolRef: z.string().min(1).max(120),
    outcome: z.enum(['helpful', 'not_helpful']),
  })
  .strict();

const parseJson = (text) => {
  try {
    const value = JSON.parse(text || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
};
const clip = (value, n = SCRATCH_OUTPUT) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > n ? `${text.slice(0, n)}…` : text;
};
/** The consultable specialists this workspace has not switched off in its AI settings. */
const allowedSpecialists = (rules) =>
  Object.fromEntries(
    Object.entries(SPECIALISTS).filter(([id]) => !rules.blockedSpecialists.includes(id)),
  );
const toolLabel = (ref) =>
  ref.startsWith('agent:') ? (SPECIALISTS[ref.slice(6)]?.name ?? ref) : (TOOLS[ref]?.name ?? ref);

export function createOrchestrator(store, { aiProvider, agentRuntime, workflowRuntime }) {
  const { db, transaction, log } = store;

  async function goalFor(workspaceId, goalId) {
    const row = await db
      .prepare("SELECT * FROM records WHERE id = ? AND workspace_id = ? AND kind = 'objective'")
      .get(goalId, workspaceId);
    if (!row) fail('Goal not found.', 404);
    const stage =
      (await db.prepare('SELECT stage FROM goal_lifecycle WHERE goal_id = ?').get(goalId))?.stage ??
      'captured';
    return { ...JSON.parse(row.data), id: row.id, version: row.version, stage };
  }
  async function actionsFor(workspaceId, goalId) {
    return (await store.records(workspaceId, 'action')).filter((a) => a.objectiveId === goalId);
  }
  async function accessibleTools(workspace) {
    const purchased = await purchasedIds(store, workspace);
    const out = new Set();
    for (const toolId of Object.keys(TOOLS))
      if (
        (await hasToolAccess(store, workspace, PRIMARY[toolId].toLowerCase())) ||
        sourceIds(toolId).some((id) => purchased.has(id))
      )
        out.add(toolId);
    return out;
  }
  async function readRecord(workspaceId, kind, id) {
    const row = await db
      .prepare('SELECT * FROM records WHERE id = ? AND workspace_id = ? AND kind = ?')
      .get(id, workspaceId, kind);
    if (!row) fail('Not found.', 404);
    return { ...JSON.parse(row.data), id: row.id, version: row.version };
  }
  async function saveRecord(id, data, expectedVersion) {
    const updated = await db
      .prepare(
        'UPDATE records SET data = ?, version = version + 1 WHERE id = ? AND version = ? RETURNING version',
      )
      .get(JSON.stringify(data), id, expectedVersion);
    if (!updated) fail('This changed while you were looking at it. Reload and try again.', 409);
    return updated.version;
  }
  /** Debits after a model call succeeded, so a failed call never costs anything. */
  async function charge(principal, workspaceId, points, reason, referenceId) {
    return transaction(async () => {
      const charged = await db
        .prepare(
          'UPDATE users SET points_balance = points_balance - ? WHERE id = ? AND points_balance >= ?',
        )
        .run(points, principal.id, points);
      if (charged.changes !== 1) return false;
      await db
        .prepare('INSERT INTO points_ledger VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(randomUUID(), principal.id, workspaceId, -points, reason, referenceId, Date.now());
      return true;
    });
  }
  async function balanceOf(principal) {
    return (await db.prepare('SELECT points_balance FROM users WHERE id = ?').get(principal.id))
      .points_balance;
  }

  /* ── 1. Planning ─────────────────────────────────────────────────────── */

  /** A tool step's input: the goal's own details, then whatever the planner proposed on top.
   * Dry-run against the tool's validation so the plan says up front what is still missing. */
  function toolStep(toolId, proposed, goal, goals) {
    const input = { ...(goalPrefill(toolId, { goal, goals })?.input ?? {}), ...proposed };
    try {
      runEngine(resolveCapability(toolId).ref, input);
      return { input, ready: true, needs: '' };
    } catch (error) {
      return { input, ready: false, needs: clip(error.message, 300) };
    }
  }

  function templatePlan(goal, goals, tools) {
    const play = playFor(goal, goal.stage);
    const steps = [];
    for (const toolId of play.tools.filter((t) => tools.has(t)).slice(0, 3)) {
      const checked = toolStep(toolId, {}, goal, goals);
      steps.push({
        id: `s${steps.length + 1}`,
        kind: 'tool',
        ref: toolId,
        title: TOOLS[toolId].name,
        rationale: play.next,
        dependsOn: [],
        ...checked,
      });
    }
    steps.push({
      id: `s${steps.length + 1}`,
      kind: 'action',
      ref: 'action',
      title: play.next.slice(0, 500),
      rationale: 'The next move for this goal at its current stage.',
      dependsOn: steps.map((s) => s.id),
      input: { title: play.next.slice(0, 500), notes: '' },
      ready: true,
      needs: '',
    });
    steps.push({
      id: `s${steps.length + 1}`,
      kind: 'review',
      ref: 'review',
      title: `Review progress on “${goal.title}”`.slice(0, 500),
      rationale: 'Check what the steps above changed before planning the next stage.',
      dependsOn: [steps.at(-1).id],
      input: { message: `Review progress on “${goal.title}”`.slice(0, 500) },
      ready: true,
      needs: '',
    });
    return {
      summary: `A starting plan for this ${GOAL_TYPES[play.type]?.label ?? 'goal'} at the “${goal.stage}” stage: ${play.next}`,
      steps,
      assumptions: [],
      evidenceIds: [goal.id],
    };
  }

  /** Keeps only steps the planner was offered, renumbers them, and checks every dependency. */
  function validatePlan(draft, { goal, goals, offeredTools, specialists }) {
    const steps = [];
    const dropped = [];
    const idMap = new Map();
    for (const step of draft.steps.slice(0, 8)) {
      const proposed = parseJson(step.inputJson);
      let built = null;
      if (step.kind === 'tool') {
        if (!offeredTools.has(step.ref)) {
          dropped.push(`${step.ref}: not an offered tool`);
          continue;
        }
        built = {
          kind: 'tool',
          ref: step.ref,
          title: TOOLS[step.ref].name,
          ...toolStep(step.ref, proposed, goal, goals),
        };
      } else if (step.kind === 'specialist') {
        const id = step.ref.replace(/^agent:/, '');
        if (!specialists[id]) {
          dropped.push(`${step.ref}: not an offered specialist`);
          continue;
        }
        built = {
          kind: 'specialist',
          ref: `agent:${id}`,
          title: `Ask the ${SPECIALISTS[id].name}`,
          input: { message: clip(proposed.message ?? step.rationale, 2000) },
          ready: true,
          needs: '',
        };
      } else if (step.kind === 'action') {
        const title = clip(String(proposed.title ?? step.rationale ?? '').trim(), 500);
        if (!title) {
          dropped.push('action: no title');
          continue;
        }
        built = {
          kind: 'action',
          ref: 'action',
          title,
          input: { title, notes: clip(String(proposed.notes ?? ''), 5000) },
          ready: true,
          needs: '',
        };
      } else if (step.kind === 'review') {
        const message = clip(String(proposed.message ?? step.rationale ?? 'Review progress'), 500);
        built = { kind: 'review', ref: 'review', title: message, input: { message }, ready: true, needs: '' };
      } else {
        const key = clip(String(proposed.correlationKey ?? step.ref ?? step.id), 200);
        built = {
          kind: 'wait',
          ref: 'wait',
          title: `Wait for: ${key}`,
          input: { correlationKey: key },
          ready: true,
          needs: '',
        };
      }
      const id = `s${steps.length + 1}`;
      idMap.set(step.id, id);
      steps.push({
        id,
        ...built,
        rationale: clip(step.rationale, 1000),
        dependsOn: [...new Set(step.dependsOn.map((d) => idMap.get(d)).filter(Boolean))],
      });
    }
    return { steps, dropped };
  }

  async function plan(workspace, principal, body) {
    const input = planInput.parse(body);
    const goal = await goalFor(workspace.id, input.goalId);
    const goals = (await store.records(workspace.id, 'objective')).filter(
      (g) => g.status !== 'Complete',
    );
    const goalType = classifyGoal(goal);
    const tools = await accessibleTools(workspace);
    const policy = await readAIRules(store, workspace.id);
    // Past outcomes steer the plan only if the workspace lets the AI learn from them.
    const outcomes = policy.rules.learnFromOutcomes
      ? await learnedOutcomes(store, workspace.id, goalType)
      : {};
    const specialists = allowedSpecialists(policy.rules);
    let method = 'template';
    let draft;
    let dropped = [];
    let pointsCharged = 0;
    const useAI = input.mode === 'ai' && aiProvider;
    if (!useAI) draft = templatePlan(goal, goals, tools);
    else {
      enforceFeature(policy, 'goalPlans', PLAN_POINTS);
      if ((await balanceOf(principal)) < PLAN_POINTS)
        fail('You do not have enough points to plan with AI. The free template plan is available.', 402);
      const model = await requireApprovedModel(store, 'orchestrator.plan', {
        provider: aiProvider,
        workspaceId: workspace.id,
      });
      // The tools worth offering: this kind of goal's plays, what the goal's own words point to,
      // and what has worked here before — only those this workspace can actually run.
      const play = playFor(goal, goal.stage);
      const text = `${goal.title} ${goal.description ?? ''} ${goal.success ?? ''}`;
      const ranked = applyBoost(scoreTools(text, { limit: 10 }), boostFrom(outcomes));
      const learned = Object.entries(outcomes)
        .filter(([, o]) => o.net > 0)
        .map(([ref]) => ref);
      const candidates = [
        ...new Set([...play.tools, ...ranked.map((r) => r.toolId), ...learned]),
      ]
        .filter((t) => TOOLS[t] && tools.has(t))
        .slice(0, 12);
      const offeredTools = new Set(candidates);
      const actions = await actionsFor(workspace.id, goal.id);
      const provider = scopedProvider(
        store,
        aiProvider,
        workspace.id,
        principal.id,
        input.consent,
        'goalPlans',
      );
      const result = await provider.review(
        {
          question: `Plan the steps that move this goal on from its “${goal.stage}” stage. The usual next move for this kind of goal is: ${play.next}`,
          goal: { id: goal.id, title: goal.title, stage: goal.stage, goalType },
          sources: [
            { id: goal.id, version: goal.version, kind: 'objective', data: goal },
            ...actions.map((a) => ({ id: a.id, version: a.version, kind: 'action', data: a })),
          ],
          options: {
            kinds: ['tool', 'specialist', 'action', 'review', 'wait'],
            tools: candidates.map((t) => ({
              ref: t,
              name: TOOLS[t].name,
              purpose: TOOLS[t].purpose,
              pointsCost: ENGINE_POINTS_COST,
              prefilledFromGoal: goalPrefill(t, { goal, goals })?.filled ?? [],
            })),
            specialists: Object.values(specialists).map((s) => ({
              ref: `agent:${s.id}`,
              name: s.name,
              pointsCost: s.pointsCost,
            })),
          },
          pastOutcomes: Object.entries(outcomes).map(([ref, o]) => ({
            ref,
            name: toolLabel(ref),
            net: o.net,
            verdicts: o.n,
          })),
        },
        { mode: 'plan' },
      );
      ({ steps: draft, dropped } = validatePlan(result.review, {
        goal,
        goals,
        offeredTools,
        specialists,
      }));
      draft = {
        summary: result.review.summary,
        steps: draft,
        assumptions: result.review.assumptions,
        evidenceIds: result.review.evidenceIds,
        model: model.id,
      };
      if (!draft.steps.length) draft = { ...templatePlan(goal, goals, tools), fellBack: true };
      method = 'ai';
      pointsCharged = PLAN_POINTS;
    }
    const record = await transaction(async () => {
      const saved = await store.insert(workspace.id, 'orchestration_plan', {
        goalId: goal.id,
        goalTitle: goal.title,
        goalType,
        stage: goal.stage,
        method,
        summary: draft.summary,
        steps: draft.steps,
        assumptions: draft.assumptions ?? [],
        evidenceIds: draft.evidenceIds ?? [],
        dropped,
        fellBack: Boolean(draft.fellBack),
        modelRegistryId: draft.model ?? null,
        status: 'proposed',
        createdBy: principal.id,
        workflowId: null,
        outcomeRecorded: false,
      });
      await log(workspace.id, principal.name, 'Goal plan proposed', saved.id, goal.title);
      return saved;
    });
    if (pointsCharged && !(await charge(principal, workspace.id, pointsCharged, 'orchestrator_plan', record.id)))
      pointsCharged = 0;
    return { ...record, pointsCharged };
  }

  /* ── 2. Adopting a plan as a governed workflow ───────────────────────── */

  function workflowStep(step) {
    const base = { id: step.id, dependsOn: step.dependsOn };
    if (step.kind === 'tool' && step.ready)
      return {
        ...base,
        toolId: 'capability.run',
        input: { capabilityId: step.ref, input: step.input, sources: [] },
      };
    if (step.kind === 'tool')
      // A tool that still needs figures cannot run unattended; it becomes a task to supply them.
      return {
        ...base,
        toolId: 'action.prepare',
        input: {
          title: `Fill in ${step.title}`.slice(0, 500),
          notes: `Needed before it can run: ${step.needs}`.slice(0, 5000),
        },
      };
    if (step.kind === 'specialist')
      return {
        ...base,
        toolId: 'action.prepare',
        input: {
          title: step.title.slice(0, 500),
          notes: `Ask: ${step.input.message}`.slice(0, 5000),
        },
      };
    if (step.kind === 'action') return { ...base, toolId: 'action.prepare', input: step.input };
    if (step.kind === 'review') return { ...base, toolId: 'review.reminder', input: step.input };
    return { ...base, toolId: 'event.wait', input: step.input };
  }

  async function adopt(workspace, principal, planId, body) {
    const input = adoptInput.parse(body);
    const record = await readRecord(workspace.id, 'orchestration_plan', planId);
    if (record.version !== input.version)
      fail('This plan changed. Reload and review it before adopting.', 409);
    if (record.status !== 'proposed') fail(`This plan is already ${record.status}.`, 409);
    const run = await workflowRuntime.create(workspace.id, principal.id, {
      title: `Plan: ${record.goalTitle}`.slice(0, 500),
      objectiveId: record.goalId,
      steps: record.steps.map(workflowStep),
      expiresAt: new Date(Date.now() + input.expiresInDays * 86400000).toISOString(),
    });
    await transaction(async () => {
      await saveRecord(
        planId,
        { ...stripMeta(record), status: 'adopted', workflowId: run.id, adoptedBy: principal.id },
        record.version,
      );
      await log(workspace.id, principal.name, 'Goal plan adopted', planId, run.id);
    });
    return { planId, workflow: run };
  }

  async function dismiss(workspace, principal, planId, body) {
    const { version } = adoptInput.pick({ version: true }).parse(body);
    const record = await readRecord(workspace.id, 'orchestration_plan', planId);
    if (record.version !== version) fail('This plan changed. Reload and try again.', 409);
    if (record.status !== 'proposed') fail(`This plan is already ${record.status}.`, 409);
    await transaction(async () => {
      await saveRecord(planId, { ...stripMeta(record), status: 'dismissed' }, record.version);
      await log(workspace.id, principal.name, 'Goal plan dismissed', planId, record.goalTitle);
    });
    return { ok: true };
  }

  /* ── 3 & 4. The agent loop, with shared context between specialists ─── */

  /** Which session control covers a step: free read-only lookups, catalog tool runs, or
   * specialist consults. Each is block / ask / allow in the workspace's AI settings. */
  const gateFor = (tool) =>
    tool === 'tool.run' ? 'toolRuns' : tool.startsWith('consult.') ? 'consults' : 'lookups';

  function offeredLoopTools({ goal, tools, budgetLeft, rules }) {
    const mode = (tool) => rules.sessions[gateFor(tool)];
    const offered = [
      {
        name: 'workspace.search',
        cost: 0,
        description:
          'Find saved records. inputJson: {"kind": one of the allowed kinds, "text": words to match}.',
      },
      {
        name: 'navigator.suggest',
        cost: 0,
        description:
          'Which catalog tools fit a need, ranked with what has worked here. inputJson: {"message": the need}.',
      },
    ];
    if (goal)
      offered.push({
        name: 'goal.status',
        cost: 0,
        description: 'The goal’s stage, its actions and current tool results. inputJson: {}.',
      });
    // A tool's result is sent back to the model, so it runs only if results may be shared.
    if (budgetLeft >= ENGINE_POINTS_COST && goal && rules.allowedSources.includes('tool_result'))
      offered.push({
        name: 'tool.run',
        cost: ENGINE_POINTS_COST,
        description: `Run a catalog tool about the goal. inputJson: {"toolId": one of ${[...tools]
          .slice(0, 63)
          .join(', ')}, "input": the tool's input}. Missing input is filled from the goal where possible.`,
      });
    for (const s of Object.values(allowedSpecialists(rules)))
      if (s.pointsCost <= budgetLeft && (s.id !== 'goal-advisor' || goal))
        offered.push({
          name: `consult.${s.id}`,
          cost: s.pointsCost,
          description: `Ask the ${s.name}. It sees the scratchpad so far. inputJson: {"message": the question}.`,
        });
    // Blocked steps are never offered. Steps that need approval are marked, so the model knows
    // choosing one pauses the session for the person.
    return offered
      .filter((t) => mode(t.name) !== 'block')
      .map((t) => ({ ...t, needsApproval: mode(t.name) === 'ask' }));
  }

  async function runLoopTool(ctx, call) {
    const { workspace, principal, goal, goals, rules, tools, scratchpad, sessionId } = ctx;
    const args = parseJson(call.inputJson);
    if (call.tool === 'workspace.search') {
      const kind = String(args.kind ?? '');
      if (!SEARCHABLE.includes(kind) || !rules.allowedSources.includes(kind))
        return { error: `Kind must be one of: ${SEARCHABLE.filter((k) => rules.allowedSources.includes(k)).join(', ')}.` };
      const words = String(args.text ?? '')
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 2);
      const found = (await store.records(workspace.id, kind))
        .filter((r) => {
          const hay = JSON.stringify(r).toLowerCase();
          return !words.length || words.some((w) => hay.includes(w));
        })
        .slice(0, 8)
        .map((r) => ({ id: r.id, kind, title: r.title ?? r.name ?? null, excerpt: clip(r, 300) }));
      return { found };
    }
    if (call.tool === 'navigator.suggest') {
      const outcomes = rules.learnFromOutcomes
        ? await learnedOutcomes(store, workspace.id, ctx.goalType)
        : {};
      return {
        tools: applyBoost(scoreTools(String(args.message ?? ''), { limit: 8 }), boostFrom(outcomes))
          .slice(0, 5)
          .map((r) => ({
            toolId: r.toolId,
            name: TOOLS[r.toolId].name,
            purpose: TOOLS[r.toolId].purpose,
            available: tools.has(r.toolId),
            workedHere: (r.learned ?? 0) > 0,
          })),
      };
    }
    if (call.tool === 'goal.status' && goal) {
      const actions = rules.allowedSources.includes('action')
        ? (await actionsFor(workspace.id, goal.id)).map((a) => ({ title: a.title, status: a.status }))
        : 'not shared under your AI rules';
      const results = rules.allowedSources.includes('tool_result')
        ? (
            await db
              .prepare(
                "SELECT agent_id, status, conclusion FROM intelligence_results WHERE workspace_id = ? AND subject_kind = 'goal' AND subject_id = ? AND expires_at > ? ORDER BY computed_at DESC LIMIT 10",
              )
              .all(workspace.id, goal.id, new Date().toISOString())
          ).map((r) => ({ tool: r.agent_id, status: r.status, conclusion: r.conclusion }))
        : 'not shared under your AI rules';
      return { stage: goal.stage, goalType: ctx.goalType, actions, results };
    }
    if (call.tool === 'tool.run' && goal) {
      const toolId = String(args.toolId ?? '');
      if (!tools.has(toolId)) return { error: `${toolId} is not a tool this workspace can run.` };
      const proposed = args.input && typeof args.input === 'object' ? args.input : {};
      const input = { ...(goalPrefill(toolId, { goal, goals })?.input ?? {}), ...proposed };
      const out = await executeCapability(store, {
        principal,
        workspace,
        capabilityId: toolId,
        subject: { kind: 'goal', id: goal.id },
        input,
        sources: [{ kind: 'objective', id: goal.id }],
        idempotencyKey: `orch-${sessionId}-${ctx.step}`,
        caller: `orchestrator:${sessionId}`,
      });
      return {
        points: out.pointsCharged,
        ref: toolId,
        output: {
          tool: TOOLS[toolId].name,
          status: out.status,
          summary: out.result.summary,
          warnings: out.result.warnings,
          missingEvidence: out.result.missingEvidence,
          nextSteps: out.nextSteps,
        },
      };
    }
    if (call.tool.startsWith('consult.')) {
      const agentId = call.tool.slice('consult.'.length);
      if (!allowedSpecialists(rules)[agentId]) return { error: 'That specialist is switched off.' };
      // Collaboration: the specialist gets what earlier steps found, so it builds on their work.
      const shared = scratchpad
        .filter((s) => s.output && !s.output.error)
        .map((s) => `${s.label}: ${clip(s.output, 400)}`)
        .join('\n');
      const message = clip(
        `${String(args.message ?? ctx.question)}${shared ? `\n\nFound so far in this session:\n${shared}` : ''}`,
        2000,
      );
      // confirm: this step already passed the session's own consult gate (allowed in settings,
      // or approved by the person just now), so the Companion does not ask a second time.
      const out = await agentRuntime.send(
        workspace,
        principal,
        { message, agentId, consent: true, confirm: true, ...(goal ? { objectiveId: goal.id } : {}) },
        `orch-${sessionId}-${ctx.step}`,
      );
      return {
        points: out.pointsCharged ?? 0,
        ref: `agent:${agentId}`,
        output: { specialist: SPECIALISTS[agentId].name, response: clip(out.response ?? '', 3000) },
      };
    }
    return { error: `${call.tool} is not an offered tool.` };
  }

  /** Runs one approved (or ungated) step and records it in the scratchpad. */
  async function executeStep(ctx, state, call) {
    const entry = {
      step: state.stepsTaken,
      tool: call.tool,
      label: call.tool,
      thought: clip(call.thought, 1000),
      points: 0,
    };
    if (call.cost > state.pointsBudget - state.pointsSpent)
      entry.output = { error: 'This step would go over the points budget.' };
    else
      try {
        const out = await runLoopTool({ ...ctx, scratchpad: state.steps, step: state.stepsTaken }, call);
        entry.output = out.output ?? out;
        entry.points = out.points ?? 0;
        entry.ref = out.ref ?? null;
        if (out.ref) entry.label = toolLabel(out.ref);
        state.pointsSpent += entry.points;
      } catch (error) {
        // A refused or failed tool is something the next step can reason about, not a crash.
        entry.output = { error: clip(error.message, 500) };
      }
    state.steps.push(entry);
  }

  /** The context a session needs on every turn, rebuilt fresh so rule changes apply at once. */
  async function sessionContext(workspace, principal, state) {
    const policy = await readAIRules(store, workspace.id);
    const rules = enforceFeature(policy, 'agentSessions');
    const goal = state.goalId ? await goalFor(workspace.id, state.goalId) : null;
    const goals = (await store.records(workspace.id, 'objective')).filter(
      (g) => g.status !== 'Complete',
    );
    return {
      workspace,
      principal,
      goal,
      goals,
      rules,
      tools: await accessibleTools(workspace),
      sessionId: state.id,
      goalType: state.goalType,
      question: state.question,
    };
  }

  /** Reasoning turns until the model finishes, a limit is reached, or a step needs approval. */
  async function drive(ctx, state) {
    const { workspace, principal, goal, rules } = ctx;
    const provider = scopedProvider(store, aiProvider, workspace.id, principal.id, true, 'agentSessions');
    while (state.status === 'running') {
      if (state.stepsTaken >= state.maxSteps) {
        state.status = 'stopped';
        state.stopReason = 'The step limit was reached before a final answer.';
        break;
      }
      const budgetLeft = state.pointsBudget - state.pointsSpent;
      if (budgetLeft < STEP_POINTS) {
        state.status = 'stopped';
        state.stopReason = 'The points budget ran out.';
        break;
      }
      if ((await balanceOf(principal)) < STEP_POINTS) {
        state.status = 'stopped';
        state.stopReason = 'You ran out of points.';
        break;
      }
      const stepsRemaining = state.maxSteps - state.stepsTaken;
      const offered =
        stepsRemaining === 1
          ? []
          : offeredLoopTools({ goal, tools: ctx.tools, rules, budgetLeft: budgetLeft - STEP_POINTS });
      const result = await provider.review(
        {
          question: state.question,
          goal: goal ? { id: goal.id, title: goal.title, stage: goal.stage, goalType: state.goalType } : null,
          sources: goal ? [{ id: goal.id, version: goal.version, kind: 'objective', data: goal }] : [],
          tools: offered,
          scratchpad: state.steps.map((s) => ({ step: s.step, tool: s.tool, thought: s.thought, output: s.output })),
          budget: { pointsRemaining: budgetLeft - STEP_POINTS },
          stepsRemaining,
        },
        { mode: 'agent' },
      );
      state.stepsTaken += 1;
      if (!(await charge(principal, workspace.id, STEP_POINTS, 'orchestrator_step', `${state.id}:${state.stepsTaken}`))) {
        state.status = 'stopped';
        state.stopReason = 'You ran out of points.';
        break;
      }
      state.pointsSpent += STEP_POINTS;
      const turn = result.review;
      if (turn.decision === 'finish' || !offered.length) {
        state.status = 'completed';
        state.answer = turn.answer || turn.thought;
        state.evidenceIds = turn.evidenceIds.filter(
          (id) => id === goal?.id || state.steps.some((s) => s.ref === id),
        );
        break;
      }
      const tool = offered.find((t) => t.name === turn.tool);
      if (!tool) {
        state.steps.push({
          step: state.stepsTaken,
          tool: turn.tool,
          label: turn.tool,
          thought: clip(turn.thought, 1000),
          points: 0,
          output: { error: `${turn.tool} is not an offered tool.` },
        });
        continue;
      }
      const call = { tool: tool.name, inputJson: turn.inputJson, thought: turn.thought, cost: tool.cost };
      if (tool.needsApproval) {
        // The person decides: the session waits here until they approve, decline or stop it.
        state.status = 'awaiting_approval';
        state.pending = {
          ...call,
          label: tool.name.startsWith('consult.')
            ? `Ask the ${SPECIALISTS[tool.name.slice(8)].name}`
            : tool.name === 'tool.run'
              ? `Run ${toolLabel(String(parseJson(turn.inputJson).toolId ?? 'a tool'))}`
              : tool.name,
          input: parseJson(turn.inputJson),
        };
        break;
      }
      await executeStep(ctx, state, call);
    }
    if (state.status === 'stopped' && !state.answer)
      state.answer = `${state.stopReason} What the session found:\n${state.steps
        .map((s) => `• ${s.label}: ${clip(s.output, 300)}`)
        .join('\n')}`;
  }

  async function persistSession(workspace, principal, state, version) {
    const { id, ...data } = state;
    const next = await transaction(async () => {
      const v = await saveRecord(id, data, version);
      if (state.status !== 'running' && state.status !== 'awaiting_approval')
        await log(workspace.id, principal.name, 'Agent session finished', id, `${state.steps.length} step(s), ${state.pointsSpent} points`);
      return v;
    });
    return { ...state, version: next, balance: await balanceOf(principal) };
  }

  async function session(workspace, principal, body) {
    const input = sessionInput.parse(body);
    if (!aiProvider) fail('AI is not configured, so multi-step sessions are unavailable.', 503);
    const policy = await readAIRules(store, workspace.id);
    const rules = enforceFeature(policy, 'agentSessions', input.pointsBudget);
    const goal = input.goalId ? await goalFor(workspace.id, input.goalId) : null;
    const model = await requireApprovedModel(store, 'orchestrator.agent', {
      provider: aiProvider,
      workspaceId: workspace.id,
    });
    const data = {
      question: input.question,
      goalId: goal?.id ?? null,
      goalType: classifyGoal(goal ?? { title: input.question }),
      status: 'running',
      stopReason: '',
      answer: '',
      evidenceIds: [],
      steps: [],
      pending: null,
      stepsTaken: 0,
      // Never more steps than the workspace allows, whatever the request asks for.
      maxSteps: Math.min(input.maxSteps ?? rules.maxSessionSteps, rules.maxSessionSteps),
      pointsSpent: 0,
      pointsBudget: input.pointsBudget,
      modelRegistryId: model.id,
      createdBy: principal.id,
    };
    const saved = await store.insert(workspace.id, 'orchestration_session', data);
    const state = { ...data, id: saved.id };
    await driveSafely(workspace, principal, state, saved.version, async () =>
      drive(await sessionContext(workspace, principal, state), state),
    );
    return persistSession(workspace, principal, state, saved.version);
  }

  /** The person's answer to a paused step: approve it, decline it (the AI carries on without
   * it), or stop the session. */
  async function decide(workspace, principal, sessionId, body) {
    const input = decideInput.parse(body);
    const record = await readRecord(workspace.id, 'orchestration_session', sessionId);
    if (record.createdBy !== principal.id) fail('Session not found.', 404);
    if (record.version !== input.version) fail('This session changed. Reload it.', 409);
    if (record.status !== 'awaiting_approval') fail('This session is not waiting for you.', 409);
    const { version, ...rest } = record;
    const state = { ...rest, status: 'running' };
    // Claim the decision first, so a double click cannot run the same step twice.
    const current = await saveRecord(sessionId, { ...stripMeta(record), status: 'running' }, version);
    const pending = state.pending;
    state.pending = null;
    if (input.decision === 'stop') {
      state.status = 'stopped';
      state.stopReason = 'You stopped the session.';
      state.answer = `${state.stopReason} What the session found:\n${state.steps
        .map((s) => `• ${s.label}: ${clip(s.output, 300)}`)
        .join('\n')}`;
      return persistSession(workspace, principal, state, current);
    }
    let ctx;
    try {
      ctx = await sessionContext(workspace, principal, state);
    } catch (error) {
      state.status = 'stopped';
      state.stopReason = error.message;
      state.answer = error.message;
      return persistSession(workspace, principal, state, current);
    }
    const nowMode = ctx.rules.sessions[gateFor(pending.tool)];
    if (input.decision === 'approve' && nowMode !== 'block') await executeStep(ctx, state, pending);
    else
      state.steps.push({
        step: state.stepsTaken,
        tool: pending.tool,
        label: pending.label,
        thought: clip(pending.thought, 1000),
        points: 0,
        output: {
          error:
            input.decision === 'approve'
              ? 'Your AI rules now block this kind of step.'
              : 'The person declined this step. Do not ask for it again.',
        },
      });
    await driveSafely(workspace, principal, state, current, () => drive(ctx, state));
    return persistSession(workspace, principal, state, current);
  }

  /** A failed turn (provider down, rules changed mid-session) ends the session as stopped, with
   * what it found so far, instead of leaving it marked as running for ever. */
  async function driveSafely(workspace, principal, state, version, work) {
    try {
      await work();
    } catch (error) {
      state.status = 'stopped';
      state.pending = null;
      state.stopReason = error.message;
      state.answer = `${error.message} What the session found:\n${state.steps
        .map((s) => `• ${s.label}: ${clip(s.output, 300)}`)
        .join('\n')}`;
      await persistSession(workspace, principal, state, version).catch(() => {});
      throw error;
    }
  }

  /* ── 5. Learning from outcomes ───────────────────────────────────────── */

  /** Adopted plans whose workflow has ended teach the workspace what worked for that goal type. */
  async function syncOutcomes(workspaceId) {
    for (const p of await store.records(workspaceId, 'orchestration_plan')) {
      if (p.status !== 'adopted' || p.outcomeRecorded || !p.workflowId) continue;
      const run = await db
        .prepare('SELECT state FROM workflow_runs WHERE id = ? AND workspace_id = ?')
        .get(p.workflowId, workspaceId);
      const outcome = !run
        ? 'abandoned'
        : run.state === 'completed'
          ? 'completed'
          : ['cancelled', 'expired', 'compensated'].includes(run.state)
            ? 'abandoned'
            : null;
      if (!outcome) continue;
      await transaction(async () => {
        for (const step of p.steps.filter((s) => s.kind === 'tool' || s.kind === 'specialist'))
          await recordOutcome(store, {
            workspaceId,
            goalType: p.goalType,
            toolRef: step.ref,
            source: 'plan',
            sourceId: p.id,
            outcome,
            createdBy: 'workflow',
          });
        await db
          .prepare('UPDATE records SET data = ?, version = version + 1 WHERE id = ?')
          .run(JSON.stringify({ ...stripMeta(p), outcomeRecorded: true, outcome }), p.id);
      });
    }
  }

  async function feedback(workspace, principal, body) {
    const input = feedbackInput.parse(body);
    const kind = input.source === 'plan' ? 'orchestration_plan' : 'orchestration_session';
    const record = await readRecord(workspace.id, kind, input.sourceId);
    if (input.source === 'session' && record.createdBy !== principal.id) fail('Not found.', 404);
    // Only a tool the plan or session actually used can be rated, so ratings cannot be invented.
    const refs = new Set(record.steps.map((s) => s.ref).filter(Boolean));
    if (!refs.has(input.toolRef)) fail('That tool was not part of this plan or session.', 400);
    await recordOutcome(store, {
      workspaceId: workspace.id,
      goalType: record.goalType,
      toolRef: input.toolRef,
      source: input.source,
      sourceId: record.id,
      outcome: input.outcome,
      createdBy: principal.id,
    });
    return { ok: true };
  }

  async function insights(workspaceId, goalType) {
    await syncOutcomes(workspaceId);
    const types = goalType ? [goalType] : Object.keys(GOAL_TYPES);
    const out = [];
    for (const type of types) {
      const outcomes = await learnedOutcomes(store, workspaceId, type);
      const rows = Object.entries(outcomes)
        .map(([ref, o]) => ({ ref, name: toolLabel(ref), net: o.net, verdicts: o.n }))
        .sort((a, b) => b.net - a.net);
      if (rows.length) out.push({ goalType: type, label: GOAL_TYPES[type]?.label ?? type, tools: rows });
    }
    return out;
  }

  return { plan, adopt, dismiss, session, decide, feedback, insights, syncOutcomes };
}

const stripMeta = ({ id: _id, version: _version, createdAt: _createdAt, ...data }) => data;

export function mountOrchestrator(app, store, orchestrator) {
  app.post('/api/orchestrator/plans', requirePermission('work:write'), async (req, res) => {
    res.status(201).json(await orchestrator.plan(req.workspace, req.user, req.body));
  });
  app.get('/api/orchestrator/plans', async (req, res) => {
    await orchestrator.syncOutcomes(req.workspace.id);
    const goalId = typeof req.query.goalId === 'string' ? req.query.goalId : null;
    res.json(
      (await store.records(req.workspace.id, 'orchestration_plan'))
        .filter((p) => !goalId || p.goalId === goalId)
        .slice(0, 50),
    );
  });
  app.post(
    '/api/orchestrator/plans/:id/adopt',
    requirePermission('workspace:manage'),
    async (req, res) => {
      res.status(201).json(await orchestrator.adopt(req.workspace, req.user, req.params.id, req.body));
    },
  );
  app.post('/api/orchestrator/plans/:id/dismiss', requirePermission('work:write'), async (req, res) => {
    res.json(await orchestrator.dismiss(req.workspace, req.user, req.params.id, req.body));
  });
  app.post('/api/orchestrator/sessions', requirePermission('work:write'), async (req, res) => {
    res.status(201).json(await orchestrator.session(req.workspace, req.user, req.body));
  });
  app.post('/api/orchestrator/sessions/:id/decide', requirePermission('work:write'), async (req, res) => {
    res.json(await orchestrator.decide(req.workspace, req.user, req.params.id, req.body));
  });
  app.get('/api/orchestrator/sessions', async (req, res) => {
    // A session can hold what specialists said about the person's own question: theirs only.
    res.json(
      (await store.records(req.workspace.id, 'orchestration_session'))
        .filter((s) => s.createdBy === req.user.id)
        .slice(0, 50),
    );
  });
  app.post('/api/orchestrator/feedback', requirePermission('work:write'), async (req, res) => {
    res.json(await orchestrator.feedback(req.workspace, req.user, req.body));
  });
  app.get('/api/orchestrator/insights', async (req, res) => {
    const goalType = typeof req.query.goalType === 'string' ? req.query.goalType : null;
    res.json(await orchestrator.insights(req.workspace.id, goalType));
  });
}

export { OUTCOMES };
