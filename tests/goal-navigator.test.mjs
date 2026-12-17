// Goal Navigator over HTTP: routing a request to the right tool for a goal, prefilling from the
// goal or its last run, and moving the goal on after a run as the user's AI rules allow.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createFundedTestApp as createApp } from './support/funded-app.mjs';

let app, store, server, base;
before(async () => {
  ({ app, store } = await createApp({
    filename: ':memory:',
    rateLimits: { api: { max: 1000 }, auth: { max: 1000 }, mutation: { max: 1000 } },
  }));
  server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await store.dropSchema();
});
async function request(path, body, cookie, method) {
  const verb = method || (body === undefined ? 'GET' : 'POST');
  const response = await fetch(`${base}/api${path}`, {
    method: verb,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: response.status,
    data: response.status === 204 ? null : await response.json(),
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  };
}
async function demo() {
  const result = await request('/auth/demo', {});
  assert.equal(result.status, 201);
  const state = (await request('/state', undefined, result.cookie)).data;
  return { cookie: result.cookie, goal: state.objectives[0], state };
}
async function setAdvanceRule(cookie, mode) {
  const settings = (await request('/ai/settings', undefined, cookie)).data;
  const saved = await request(
    '/ai/settings',
    {
      enabled: false,
      dailyLimit: 10,
      version: settings.version,
      rules: { changes: { 'goal.advance': mode } },
    },
    cookie,
    'PATCH',
  );
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
}
const stageOf = async (cookie, goalId) =>
  (await request(`/objectives/${goalId}/goal`, undefined, cookie)).data.stage;
async function runForGoal(cookie, code, goalId) {
  const detail = await request(`/engines/${code}`, undefined, cookie);
  const run = await request(
    `/engines/${code}/run`,
    { input: detail.data.example, subject: { kind: 'goal', id: goalId } },
    cookie,
  );
  assert.equal(run.status, 200, JSON.stringify(run.data));
  return { run: run.data, example: detail.data.example };
}

test('navigator routes require a session', async () => {
  assert.equal((await request('/navigator/route', { message: 'cash' })).status, 401);
});

test('a plain request is routed to the right tool, against the active goal, with its next move', async () => {
  const { cookie, goal } = await demo();
  const routed = await request(
    '/navigator/route',
    { message: 'am I going to run out of money before June?', goalId: goal.id },
    cookie,
  );
  assert.equal(routed.status, 200);
  assert.equal(routed.data.goal.id, goal.id);
  assert.equal(routed.data.goal.matchedBy, 'selected');
  const first = routed.data.suggestions[0];
  assert.equal(first.kind, 'tool');
  assert.equal(first.id, 'T57');
  assert.equal(first.accessible, true);
  assert.equal(routed.data.nextMove.stage, 'captured');
  // The goal's own next step is offered as well, not only the answer to the question.
  assert.ok(routed.data.suggestions.some((s) => /Next step for this goal/.test(s.why)));
  // The person is answered in plain words, without the route map.
  assert.doesNotMatch(routed.data.reply, /\/os\/|\/api\//);
});

test('a request that states a new goal offers to save it, and saving needs no form', async () => {
  const { cookie } = await demo();
  const routed = await request(
    '/navigator/route',
    { message: 'I want to launch our product in Accra by Q3' },
    cookie,
  );
  assert.equal(routed.data.captureGoal.title, 'Launch our product in Accra by Q3');
  const saved = await request(
    '/navigator/goals',
    { message: 'I want to launch our product in Accra by Q3' },
    cookie,
  );
  assert.equal(saved.status, 201);
  assert.equal(saved.data.title, 'Launch our product in Accra by Q3');
  const state = (await request('/state', undefined, cookie)).data;
  assert.ok(state.objectives.some((o) => o.id === saved.data.id));
  assert.equal(await stageOf(cookie, saved.data.id), 'captured');
});

test('a tool opens filled from the goal, then from that goal’s last run — never typed twice', async () => {
  const { cookie, goal } = await demo();
  const fromGoal = await request(
    `/navigator/prefill?tool=S06&goalId=${goal.id}`,
    undefined,
    cookie,
  );
  assert.equal(fromGoal.status, 200);
  assert.equal(fromGoal.data.source, 'goal');
  assert.equal(fromGoal.data.input.keyResults[0].objective, goal.title);

  const { example } = await runForGoal(cookie, 's06', goal.id);
  const fromRun = await request(`/navigator/prefill?tool=S06&goalId=${goal.id}`, undefined, cookie);
  assert.equal(fromRun.data.source, 'previous_run');
  assert.deepEqual(fromRun.data.input, example);
});

test('with goal moves on "ask", a supporting run proposes the move and the person confirms it once', async () => {
  const { cookie, goal } = await demo();
  const { run } = await runForGoal(cookie, 's08', goal.id); // Force Field Analysis (T26)
  assert.deepEqual(
    {
      mode: run.goalAdvance.mode,
      applied: run.goalAdvance.applied,
      from: run.goalAdvance.from,
      to: run.goalAdvance.to,
    },
    { mode: 'ask', applied: false, from: 'captured', to: 'clarified' },
  );
  assert.equal(await stageOf(cookie, goal.id), 'captured'); // nothing changes until confirmed

  const body = { toolId: 'T26', runId: run.runId, from: 'captured', to: 'clarified' };
  const confirmed = await request(`/navigator/goals/${goal.id}/advance`, body, cookie);
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.data));
  assert.equal(await stageOf(cookie, goal.id), 'clarified');
  // A second confirmation of the same move is refused: the goal has moved on.
  assert.equal((await request(`/navigator/goals/${goal.id}/advance`, body, cookie)).status, 409);

  // The result that justified the move stays current — it is the evidence, not outdated by it.
  const results = await request(
    `/intelligence-results?subjectKind=goal&subjectId=${goal.id}`,
    undefined,
    cookie,
  );
  assert.ok(results.data.some((r) => r.agentId === 'tool:T26'));
});

test('a confirmation cannot claim a move the cited run does not support', async () => {
  const { cookie, goal } = await demo();
  const { run } = await runForGoal(cookie, 's06', goal.id); // OKR review: baseline evidence, not clarity
  assert.equal(run.goalAdvance, null);
  const forged = await request(
    `/navigator/goals/${goal.id}/advance`,
    { toolId: 'T26', runId: run.runId, from: 'captured', to: 'clarified' },
    cookie,
  );
  assert.equal(forged.status, 409);
  assert.equal(await stageOf(cookie, goal.id), 'captured');
});

test('with goal moves on "allow", the move is applied and logged; on "block", nothing moves', async () => {
  const allowed = await demo();
  await setAdvanceRule(allowed.cookie, 'allow');
  const { run } = await runForGoal(allowed.cookie, 's08', allowed.goal.id);
  assert.equal(run.goalAdvance.applied, true);
  assert.equal(await stageOf(allowed.cookie, allowed.goal.id), 'clarified');
  const audit = (await request('/state', undefined, allowed.cookie)).data.audit;
  assert.ok(audit.some((a) => a.action === 'Goal stage changed' && a.objectId === allowed.goal.id));

  const blocked = await demo();
  await setAdvanceRule(blocked.cookie, 'block');
  const second = await runForGoal(blocked.cookie, 's08', blocked.goal.id);
  assert.equal(second.run.goalAdvance, null);
  assert.equal(await stageOf(blocked.cookie, blocked.goal.id), 'captured');
  const confirm = await request(
    `/navigator/goals/${blocked.goal.id}/advance`,
    { toolId: 'T26', runId: second.run.runId, from: 'captured', to: 'clarified' },
    blocked.cookie,
  );
  assert.equal(confirm.status, 403);
});

test('a goal brief shows its stage, next tools and the results already on file', async () => {
  const { cookie, goal } = await demo();
  await runForGoal(cookie, 's08', goal.id);
  const brief = await request(`/navigator/goals/${goal.id}/brief`, undefined, cookie);
  assert.equal(brief.status, 200);
  assert.equal(brief.data.stage, 'captured');
  assert.equal(brief.data.advanceMode, 'ask');
  assert.ok(brief.data.next.length >= 1);
  assert.ok(brief.data.results.some((r) => r.toolId === 'T26'));
});

test('another workspace’s goal cannot be briefed, prefilled or advanced', async () => {
  const mine = await demo();
  const theirs = await demo();
  const { run } = await runForGoal(theirs.cookie, 's08', theirs.goal.id);
  assert.equal(
    (await request(`/navigator/goals/${theirs.goal.id}/brief`, undefined, mine.cookie)).status,
    404,
  );
  assert.equal(
    (await request(`/navigator/prefill?tool=S06&goalId=${theirs.goal.id}`, undefined, mine.cookie))
      .status,
    404,
  );
  assert.equal(
    (
      await request(
        `/navigator/goals/${theirs.goal.id}/advance`,
        { toolId: 'T26', runId: run.runId, from: 'captured', to: 'clarified' },
        mine.cookie,
      )
    ).status,
    404,
  );
});

test('a newly stated goal gets the first step for its kind of goal, even when no tool matched the words', async () => {
  const { cookie } = await demo();
  const routed = await request(
    '/navigator/route',
    { message: 'I want to get promoted to senior manager within a year' },
    cookie,
  );
  assert.equal(routed.status, 200);
  assert.equal(routed.data.captureGoal.goalType, 'career');
  const tools = routed.data.suggestions.filter((s) => s.kind === 'tool').map((s) => s.id);
  assert.ok(tools.includes('T48'), `expected Next-Role Readiness, got ${tools.join(', ')}`);

  const saved = await request(
    '/navigator/goals',
    { message: 'I want to get promoted to senior manager within a year' },
    cookie,
  );
  assert.equal(saved.status, 201);
  const brief = await request(`/navigator/goals/${saved.data.id}/brief`, undefined, cookie);
  assert.equal(brief.data.goalType, 'career');
  assert.equal(brief.data.next[0].id, 'T48');
});
