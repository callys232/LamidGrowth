import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createFundedTestApp as createApp } from './support/funded-app.mjs';

// A scripted model. Plan mode proposes a mix of valid and invalid steps; agent mode follows the
// script set by each test; every other call is a specialist answering, which we record so the
// collaboration test can see what the specialist was told.
let agentScript = [];
const specialistQuestions = [];
const planRequests = [];
let app, store, server, base;
before(async () => {
  ({ app, store } = await createApp({
    filename: ':memory:',
    rateLimits: { api: { max: 5000 }, auth: { max: 1000 }, mutation: { max: 5000 } },
    aiProvider: {
      name: 'test',
      model: 'test',
      async review(context, options = {}) {
        if (options.mode === 'plan') {
          planRequests.push(context);
          const tool = context.options.tools[0].ref;
          return {
            review: {
              summary: 'Measure where the goal stands, then act on it.',
              steps: [
                { id: 'a', kind: 'tool', ref: tool, inputJson: '{}', dependsOn: [], rationale: 'Baseline first.' },
                { id: 'b', kind: 'tool', ref: 'T99', inputJson: '{}', dependsOn: [], rationale: 'Invented.' },
                { id: 'c', kind: 'specialist', ref: 'agent:market-intelligence', inputJson: '{"message":"Who else does this?"}', dependsOn: ['a'], rationale: 'Context.' },
                { id: 'd', kind: 'action', ref: 'action', inputJson: '{"title":"Book three customer calls"}', dependsOn: ['c', 'zz'], rationale: 'Act.' },
                { id: 'e', kind: 'specialist', ref: 'agent:contract-builder', inputJson: '{}', dependsOn: [], rationale: 'Not offered.' },
              ],
              assumptions: [],
              evidenceIds: [],
            },
          };
        }
        if (options.mode === 'agent') {
          const next = agentScript.shift() ?? { decision: 'finish', answer: 'Done.' };
          return {
            review: {
              decision: next.decision,
              tool: next.tool ?? '',
              inputJson: next.inputJson ?? '{}',
              thought: next.thought ?? 'Next step.',
              answer: next.answer ?? '',
              evidenceIds: [],
            },
          };
        }
        specialistQuestions.push(context.question);
        return {
          review: {
            summary: 'Specialist view: two competitors, both priced higher.',
            assumptions: [],
            suggestions: [],
            evidenceIds: [],
          },
        };
      },
    },
  }));
  server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await store.db.close();
});

async function request(path, body, cookie, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: response.status,
    data: await response.json(),
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  };
}
let counter = 0;
async function owner(name = 'Orchestrator Owner') {
  const result = await request('/auth/signup', {
    name,
    email: `orch-${++counter}-${Date.now()}@example.test`,
    password: `a-long-orchestrator-password-${counter}`,
    context: 'Founder',
  });
  assert.equal(result.status, 201, JSON.stringify(result.data));
  const cookie = result.cookie;
  const state = (await request('/state', undefined, cookie)).data;
  await store.db
    .prepare('UPDATE users SET verified_at = ?, points_balance = 100000 WHERE id = ?')
    .run(Date.now(), state.user.id);
  const settings = (await request('/ai/settings', undefined, cookie)).data;
  const enabled = await request(
    '/ai/settings',
    { enabled: true, dailyLimit: 100, version: settings.version },
    cookie,
    'PATCH',
  );
  assert.equal(enabled.status, 200);
  return { cookie, state };
}
async function goal(cookie, title = 'Grow monthly revenue to 50k') {
  const created = await request(
    '/objectives',
    {
      title,
      context: 'Founder',
      priority: 'High',
      status: 'Active',
      success: 'Revenue of 50k a month',
      constraints: 'This quarter',
    },
    cookie,
  );
  assert.equal(created.status, 201);
  return created.data;
}
/** Saves AI rules for the workspace, on top of whatever is set now. */
async function setRules(cookie, patch) {
  const settings = (await request('/ai/settings', undefined, cookie)).data;
  const saved = await request(
    '/ai/settings',
    { enabled: true, dailyLimit: 100, version: settings.version, rules: { ...settings.rules, ...patch } },
    cookie,
    'PATCH',
  );
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
}
const allowAll = { sessions: { lookups: 'allow', toolRuns: 'allow', consults: 'allow' } };
const balance = async (state) =>
  (await store.db.prepare('SELECT points_balance FROM users WHERE id = ?').get(state.user.id))
    .points_balance;

test('a template plan needs no AI and costs nothing', async () => {
  const { cookie, state } = await owner();
  const g = await goal(cookie);
  const before = await balance(state);
  const plan = await request('/orchestrator/plans', { goalId: g.id, mode: 'template' }, cookie);
  assert.equal(plan.status, 201);
  assert.equal(plan.data.method, 'template');
  assert.equal(plan.data.status, 'proposed');
  assert.ok(plan.data.steps.length >= 2);
  assert.equal(plan.data.steps.at(-1).kind, 'review');
  assert.equal(await balance(state), before);
});

test('AI planning needs consent, keeps only offered steps, and charges once', async () => {
  const { cookie, state } = await owner();
  const g = await goal(cookie);
  assert.equal(
    (await request('/orchestrator/plans', { goalId: g.id, consent: false }, cookie)).status,
    403,
  );
  const before = await balance(state);
  const plan = await request('/orchestrator/plans', { goalId: g.id, consent: true }, cookie);
  assert.equal(plan.status, 201, JSON.stringify(plan.data));
  assert.equal(plan.data.method, 'ai');
  assert.equal(plan.data.pointsCharged, 20);
  assert.equal(await balance(state), before - 20);
  // The invented tool and the specialist it was not offered are dropped, not run.
  assert.deepEqual(
    plan.data.steps.map((s) => s.kind),
    ['tool', 'specialist', 'action'],
  );
  assert.ok(plan.data.dropped.some((d) => d.startsWith('T99')));
  assert.ok(plan.data.dropped.some((d) => d.includes('contract-builder')));
  // Steps are renumbered and a dependency on a step that does not exist is removed.
  assert.deepEqual(plan.data.steps[2].dependsOn, ['s2']);
  // The planner was told what the goal was and which tools it could choose from.
  const sent = planRequests.at(-1);
  assert.equal(sent.goal.id, g.id);
  assert.ok(sent.options.tools.length > 0 && sent.options.tools.length <= 12);
});

test('an adopted plan becomes a draft workflow only the owner can create', async () => {
  const { cookie, state } = await owner();
  const g = await goal(cookie);
  const plan = (await request('/orchestrator/plans', { goalId: g.id, consent: true }, cookie)).data;

  // A member can propose plans but not turn them into workflows.
  const member = await request('/auth/signup', {
    name: 'Plan Member',
    email: `orch-member-${Date.now()}@example.test`,
    password: 'a-long-plan-member-password',
    context: 'Founder',
  });
  const memberState = (await request('/state', undefined, member.cookie)).data;
  await store.db.prepare('UPDATE workspaces SET member_limit = 10 WHERE id = ?').run(state.workspace.id);
  assert.equal(
    (await request('/admin/members', { email: memberState.user.email }, cookie)).status,
    201,
  );
  await request(`/workspace/invitations/${state.workspace.id}/accept`, {}, member.cookie);
  await request('/workspace/switch', { workspaceId: state.workspace.id }, member.cookie);
  assert.equal(
    (await request(`/orchestrator/plans/${plan.id}/adopt`, { version: plan.version }, member.cookie))
      .status,
    403,
  );

  const adopted = await request(`/orchestrator/plans/${plan.id}/adopt`, { version: plan.version }, cookie);
  assert.equal(adopted.status, 201, JSON.stringify(adopted.data));
  const run = adopted.data.workflow;
  assert.equal(run.state, 'draft');
  assert.equal(run.objective_id, g.id);
  // Specialists and unready tools become tasks for a person; nothing runs until the owner starts it.
  assert.ok(run.steps.some((s) => s.toolId === 'action.prepare'));
  assert.equal(
    (await request(`/orchestrator/plans/${plan.id}/adopt`, { version: plan.version + 1 }, cookie))
      .status,
    409,
  );
});

test('an agent session looks things up, consults a specialist that sees earlier findings, and finishes', async () => {
  const { cookie, state } = await owner();
  await setRules(cookie, allowAll);
  const g = await goal(cookie);
  agentScript = [
    { decision: 'call', tool: 'workspace.search', inputJson: '{"kind":"objective","text":"revenue"}' },
    { decision: 'call', tool: 'consult.market-intelligence', inputJson: '{"message":"Who competes with us?"}' },
    { decision: 'finish', answer: 'Revenue goal is captured; competitors price higher, so test a price rise.' },
  ];
  specialistQuestions.length = 0;
  const before = await balance(state);
  const session = await request(
    '/orchestrator/sessions',
    { question: 'How do we reach 50k a month?', goalId: g.id, consent: true, maxSteps: 5, pointsBudget: 100 },
    cookie,
  );
  assert.equal(session.status, 201, JSON.stringify(session.data));
  assert.equal(session.data.status, 'completed');
  assert.match(session.data.answer, /competitors price higher/);
  assert.deepEqual(
    session.data.steps.map((s) => s.tool),
    ['workspace.search', 'consult.market-intelligence'],
  );
  assert.ok(session.data.steps[0].output.found.some((r) => r.id === g.id));
  // Collaboration: the specialist was told what the earlier steps found.
  assert.equal(specialistQuestions.length, 1);
  assert.match(specialistQuestions[0], /Found so far in this session/);
  // Three reasoning steps at 10 points plus the 65-point specialist, inside the 100 budget.
  assert.equal(session.data.pointsSpent, 3 * 10 + 65);
  assert.equal(await balance(state), before - (3 * 10 + 65));
});

test('a session stops at its points budget and never calls a tool it was not offered', async () => {
  const { cookie } = await owner();
  await setRules(cookie, allowAll);
  const g = await goal(cookie);
  agentScript = [
    // Over budget: with 20 points the specialist (65) is not offered, so this call is refused.
    { decision: 'call', tool: 'consult.market-intelligence', inputJson: '{"message":"x"}' },
    { decision: 'call', tool: 'workspace.search', inputJson: '{"kind":"objective","text":"x"}' },
    { decision: 'finish', answer: 'unused' },
  ];
  const session = await request(
    '/orchestrator/sessions',
    { question: 'Anything?', goalId: g.id, consent: true, maxSteps: 5, pointsBudget: 20 },
    cookie,
  );
  assert.equal(session.status, 201, JSON.stringify(session.data));
  assert.equal(session.data.status, 'stopped');
  assert.match(session.data.stopReason, /budget/);
  assert.match(session.data.steps[0].output.error, /not an offered tool/);
  assert.ok(session.data.pointsSpent <= 20);
  agentScript = [];
});

test('sessions need consent, and plans and sessions each have their own switch', async () => {
  const { cookie } = await owner();
  const g = await goal(cookie);
  assert.equal(
    (await request('/orchestrator/sessions', { question: 'Hi', consent: false }, cookie)).status,
    400,
  );
  await setRules(cookie, { agentSessions: false });
  assert.equal(
    (await request('/orchestrator/sessions', { question: 'Hi', consent: true }, cookie)).status,
    403,
  );
  // Plans still work while sessions are off.
  assert.equal(
    (await request('/orchestrator/plans', { goalId: g.id, consent: true }, cookie)).status,
    201,
  );
  await setRules(cookie, { agentSessions: true, goalPlans: false });
  assert.equal(
    (await request('/orchestrator/plans', { goalId: g.id, consent: true }, cookie)).status,
    403,
  );
  // The free template plan uses no AI, so it stays available.
  assert.equal(
    (await request('/orchestrator/plans', { goalId: g.id, mode: 'template' }, cookie)).status,
    201,
  );
});

test('outcomes teach the workspace: ratings and finished workflows change what is recommended', async () => {
  const { cookie } = await owner();
  const g = await goal(cookie);
  const plan = (await request('/orchestrator/plans', { goalId: g.id, consent: true }, cookie)).data;
  const toolRef = plan.steps.find((s) => s.kind === 'tool').ref;

  // Only tools the plan used can be rated.
  assert.equal(
    (
      await request(
        '/orchestrator/feedback',
        { source: 'plan', sourceId: plan.id, toolRef: 'T63', outcome: 'helpful' },
        cookie,
      )
    ).status,
    toolRef === 'T63' ? 200 : 400,
  );
  assert.equal(
    (
      await request(
        '/orchestrator/feedback',
        { source: 'plan', sourceId: plan.id, toolRef, outcome: 'helpful' },
        cookie,
      )
    ).status,
    200,
  );

  // Adopt and cancel: the workflow's end is recorded as an outcome for its tools.
  const adopted = (
    await request(`/orchestrator/plans/${plan.id}/adopt`, { version: plan.version }, cookie)
  ).data;
  const run = adopted.workflow;
  assert.equal(
    (
      await request(`/workflows/${run.id}`, { command: 'cancel', version: run.version }, cookie, 'PATCH')
    ).status,
    200,
  );
  const insights = await request(`/orchestrator/insights?goalType=${plan.goalType}`, undefined, cookie);
  assert.equal(insights.status, 200);
  const row = insights.data[0].tools.find((t) => t.ref === toolRef);
  // One person's "helpful" and the cancelled workflow's "abandoned" cancel out.
  assert.equal(row.verdicts, 2);
  assert.equal(row.net, 0);
  const plans = (await request(`/orchestrator/plans?goalId=${g.id}`, undefined, cookie)).data;
  assert.equal(plans.find((p) => p.id === plan.id).outcome, 'abandoned');
});

test('sessions are private to the person who ran them', async () => {
  const a = await owner('Session Owner A');
  await setRules(a.cookie, allowAll);
  const g = await goal(a.cookie);
  agentScript = [
    { decision: 'call', tool: 'goal.status', inputJson: '{}' },
    { decision: 'finish', answer: 'Private answer.' },
  ];
  const s = await request(
    '/orchestrator/sessions',
    { question: 'Private?', goalId: g.id, consent: true, maxSteps: 2 },
    a.cookie,
  );
  assert.equal(s.status, 201);
  assert.equal(s.data.steps[0].output.stage, 'captured');
  const mine = (await request('/orchestrator/sessions', undefined, a.cookie)).data;
  assert.ok(mine.some((x) => x.id === s.data.id));
  const b = await owner('Session Owner B');
  const theirs = (await request('/orchestrator/sessions', undefined, b.cookie)).data;
  assert.ok(!theirs.some((x) => x.id === s.data.id));
});

test('a session can run a catalog tool about its goal through the normal charged path', async () => {
  const { cookie, state } = await owner();
  await setRules(cookie, allowAll);
  const g = await goal(cookie);
  agentScript = [
    { decision: 'call', tool: 'tool.run', inputJson: '{"toolId":"T53","input":{}}' },
    { decision: 'finish', answer: 'Ran the tool.' },
  ];
  const session = await request(
    '/orchestrator/sessions',
    { question: 'Where do we stand?', goalId: g.id, consent: true, maxSteps: 3, pointsBudget: 100 },
    cookie,
  );
  assert.equal(session.status, 201, JSON.stringify(session.data));
  const ran = session.data.steps[0];
  assert.equal(ran.ref, 'T53', JSON.stringify(ran.output));
  assert.ok(ran.output.status);
  // The run is saved against the goal like any other tool run, so later work builds on it.
  const saved = await store.db
    .prepare("SELECT 1 FROM agent_runs WHERE subject_id = ? AND caller LIKE 'orchestrator:%'")
    .get(g.id);
  assert.ok(saved);
  assert.equal(session.data.pointsSpent, 2 * 10 + ran.points);
  void state;
});

test('with "ask", a session pauses at a paid step and only runs it once the person approves', async () => {
  const { cookie, state } = await owner();
  const g = await goal(cookie);
  agentScript = [
    { decision: 'call', tool: 'consult.market-intelligence', inputJson: '{"message":"Who competes?"}', thought: 'Need the market view.' },
    { decision: 'finish', answer: 'Competitors price higher.' },
  ];
  specialistQuestions.length = 0;
  const before = await balance(state);
  const paused = await request(
    '/orchestrator/sessions',
    { question: 'Where do we stand?', goalId: g.id, consent: true, maxSteps: 4, pointsBudget: 100 },
    cookie,
  );
  assert.equal(paused.status, 201, JSON.stringify(paused.data));
  assert.equal(paused.data.status, 'awaiting_approval');
  assert.equal(paused.data.pending.tool, 'consult.market-intelligence');
  assert.equal(paused.data.pending.cost, 65);
  // Nothing ran: only the one reasoning step was charged, and the specialist was never asked.
  assert.equal(specialistQuestions.length, 0);
  assert.equal(await balance(state), before - 10);

  // Someone else cannot decide for them, and a stale version is refused.
  const other = await owner('Someone Else');
  assert.equal(
    (await request(`/orchestrator/sessions/${paused.data.id}/decide`, { version: paused.data.version, decision: 'approve' }, other.cookie)).status,
    404,
  );
  const approved = await request(
    `/orchestrator/sessions/${paused.data.id}/decide`,
    { version: paused.data.version, decision: 'approve' },
    cookie,
  );
  assert.equal(approved.status, 200, JSON.stringify(approved.data));
  assert.equal(approved.data.status, 'completed');
  assert.equal(specialistQuestions.length, 1);
  assert.equal(approved.data.pointsSpent, 2 * 10 + 65);
  // A second click on the same decision does nothing.
  assert.equal(
    (await request(`/orchestrator/sessions/${paused.data.id}/decide`, { version: paused.data.version, decision: 'approve' }, cookie)).status,
    409,
  );
});

test('a declined step is skipped and the AI carries on; stop ends the session', async () => {
  const { cookie } = await owner();
  const g = await goal(cookie);
  agentScript = [
    { decision: 'call', tool: 'consult.market-intelligence', inputJson: '{}' },
    { decision: 'finish', answer: 'Answered without the specialist.' },
  ];
  specialistQuestions.length = 0;
  const paused = (
    await request('/orchestrator/sessions', { question: 'Q', goalId: g.id, consent: true, pointsBudget: 100 }, cookie)
  ).data;
  const declined = await request(
    `/orchestrator/sessions/${paused.id}/decide`,
    { version: paused.version, decision: 'decline' },
    cookie,
  );
  assert.equal(declined.data.status, 'completed');
  assert.match(declined.data.steps[0].output.error, /declined/);
  assert.equal(specialistQuestions.length, 0);

  agentScript = [{ decision: 'call', tool: 'consult.market-intelligence', inputJson: '{}' }];
  const again = (
    await request('/orchestrator/sessions', { question: 'Q2', goalId: g.id, consent: true, pointsBudget: 100 }, cookie)
  ).data;
  const stopped = await request(
    `/orchestrator/sessions/${again.id}/decide`,
    { version: again.version, decision: 'stop' },
    cookie,
  );
  assert.equal(stopped.data.status, 'stopped');
  assert.match(stopped.data.stopReason, /You stopped/);
  agentScript = [];
});

test('blocked steps and switched-off specialists are never offered, and the step limit is capped', async () => {
  const { cookie } = await owner();
  const g = await goal(cookie);
  await setRules(cookie, {
    blockedSpecialists: ['market-intelligence'],
    maxSessionSteps: 2,
    sessions: { lookups: 'block', toolRuns: 'block', consults: 'allow' },
  });
  agentScript = [
    { decision: 'call', tool: 'workspace.search', inputJson: '{"kind":"objective"}' },
    { decision: 'finish', answer: 'Done.' },
  ];
  const s = await request(
    '/orchestrator/sessions',
    { question: 'Q', goalId: g.id, consent: true, maxSteps: 6, pointsBudget: 100 },
    cookie,
  );
  assert.equal(s.status, 201, JSON.stringify(s.data));
  // Asked for 6 steps; the workspace allows 2.
  assert.equal(s.data.maxSteps, 2);
  assert.match(s.data.steps[0].output.error, /not an offered tool/);
  // The switched-off specialist also cannot be reached directly through the Companion.
  const direct = await request(
    '/companion/messages',
    { message: 'market view', agentId: 'market-intelligence', consent: true },
    cookie,
  );
  assert.equal(direct.status, 403);
  assert.match(direct.data.error, /switched off/);
  agentScript = [];
});

test('with "ask" for paid specialists, the Companion names the specialist and price before charging', async () => {
  const { cookie, state } = await owner();
  await setRules(cookie, { specialistRuns: 'ask' });
  const before = await balance(state);
  const asked = await request(
    '/companion/messages',
    { message: 'what is going on right now?', agentId: 'context-curator', consent: true },
    cookie,
  );
  assert.equal(asked.status, 201, JSON.stringify(asked.data));
  assert.equal(asked.data.confirmationRequired, true);
  assert.equal(asked.data.pointsCharged, 0);
  assert.equal(await balance(state), before);
  const ran = await request(
    '/companion/messages',
    { message: 'what is going on right now?', agentId: 'context-curator', consent: true, confirm: true },
    cookie,
  );
  assert.equal(ran.status, 201);
  assert.ok(ran.data.runId);
  assert.equal(await balance(state), before - ran.data.pointsCharged);
});

test('turning off learning stops outcomes from reordering suggestions', async () => {
  const { cookie } = await owner();
  const g = await goal(cookie);
  const plan = (await request('/orchestrator/plans', { goalId: g.id, consent: true }, cookie)).data;
  const sent = () => planRequests.at(-1).pastOutcomes;
  const toolRef = plan.steps.find((s) => s.kind === 'tool').ref;
  await request('/orchestrator/feedback', { source: 'plan', sourceId: plan.id, toolRef, outcome: 'helpful' }, cookie);
  await request('/orchestrator/plans', { goalId: g.id, consent: true }, cookie);
  assert.ok(sent().some((o) => o.ref === toolRef));
  await setRules(cookie, { learnFromOutcomes: false });
  await request('/orchestrator/plans', { goalId: g.id, consent: true }, cookie);
  assert.deepEqual(sent(), []);
});

test('every gate asks first by default, and a request that cannot run is refused rather than offered', async () => {
  const { cookie } = await owner();
  const rules = (await request('/ai/settings', undefined, cookie)).data.rules;
  assert.equal(rules.specialistRuns, 'ask');
  assert.deepEqual(rules.sessions, { lookups: 'ask', toolRuns: 'ask', consults: 'ask' });
  for (const mode of Object.values(rules.changes)) assert.equal(mode, 'ask');
  // Untouched settings: a paid specialist waits for approval.
  const asked = await request(
    '/companion/messages',
    { message: 'what is going on right now?', agentId: 'context-curator', consent: true },
    cookie,
  );
  assert.equal(asked.data.confirmationRequired, true);
  // No job selected: refused now, not presented for approval.
  const refused = await request(
    '/companion/messages',
    { message: 'draft a proposal', agentId: 'proposal-drafter', consent: true },
    cookie,
  );
  assert.equal(refused.status, 422);
});
