// Goal Navigator's deterministic parts — routing, goal matching, prefill and lifecycle moves.
// No database: these run anywhere `npm test` does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  scoreTools,
  scoreDestinations,
  matchGoal,
  goalFromText,
  goalPrefill,
  proposeAdvance,
  healthSignal,
  replyFor,
  TOOL_PHRASES,
  STAGE_PLAYS,
  STAGE_EVIDENCE,
  GOAL_TYPES,
  CONCEPTS,
  classifyGoal,
  playFor,
  stem,
} from '../src/app/goalNavigator.mjs';
import { ROUTING_CORPUS } from './fixtures/goal-routing-corpus.mjs';
import { TOOLS } from '../src/app/toolCatalog/catalog.mjs';
import { STAGES, TRANSITIONS } from '../src/app/goals.mjs';
import { aiRulesSchema } from '../src/app/aiRules.mjs';

const top = (message) => scoreTools(message)[0]?.toolId;

test('every catalog tool has everyday phrasing, and every phrase points at a real tool', () => {
  assert.deepEqual(Object.keys(TOOL_PHRASES).sort(), Object.keys(TOOLS).sort());
});

test('plain requests route to the tool that answers them', () => {
  const cases = {
    'am I going to run out of money before June?': 'T57',
    'my team is overloaded and missing deadlines': 'T09',
    'what could go wrong with the launch': 'T29',
    'why do customers keep cancelling': 'T11',
    'staff turnover is getting worse': 'T43',
    'are we on track with our OKRs': 'T04',
    'how much is the business worth': 'T60',
    'too many meetings': 'T12',
    'we keep getting hacked': 'T37',
    'who decides on spending approvals': 'T20',
  };
  for (const [message, toolId] of Object.entries(cases))
    assert.equal(top(message), toolId, `${message} → ${top(message)}, expected ${toolId}`);
});

test('a choice between options reaches the comparison tools, not only a market scan', () => {
  const ids = scoreTools('which of these three markets should we enter first').map((r) => r.toolId);
  assert.ok(ids.includes('T21') && ids.includes('T03'), ids.join(','));
});

test('requests that belong to a workspace area are recognised', () => {
  assert.equal(scoreDestinations('need to hire two developers')[0]?.id, 'opportunities');
  assert.equal(scoreDestinations('help me learn financial modelling')[0]?.id, 'learning');
  assert.equal(scoreDestinations('remind me every week to update the numbers')[0]?.id, 'workflows');
});

test('nonsense routes nowhere rather than to a random tool', () => {
  assert.deepEqual(scoreTools('hello there'), []);
});

const goals = [
  {
    id: 'g1',
    title: 'Grow revenue 20% by December',
    description: 'Expand into Ghana',
    success: 'Monthly revenue reaches 12m NGN',
    priority: 'High',
    targetDate: '2026-12-31',
    createdAt: '2026-09-01T00:00:00.000Z',
    status: 'Active',
  },
  {
    id: 'g2',
    title: 'Hire a head of operations',
    description: '',
    success: '',
    priority: 'Medium',
    targetDate: '',
    status: 'Active',
  },
];

test('a request about a recorded goal finds that goal — including different word forms', () => {
  assert.equal(matchGoal('how do we get revenue growth going', goals)?.goal.id, 'g1');
  assert.equal(matchGoal('the head of operations hire is stuck', goals)?.goal.id, 'g2');
  assert.equal(matchGoal('cash flow', goals), null);
});

test('a goal statement becomes a clean goal title; a question does not', () => {
  assert.equal(
    goalFromText('I want to grow revenue 20% by December.'),
    'Grow revenue 20% by December',
  );
  assert.equal(goalFromText('Our goal is to launch in Accra by Q3'), 'Launch in Accra by Q3');
  assert.equal(goalFromText('what could go wrong with the launch?'), null);
  assert.equal(goalFromText('too many meetings'), null);
});

test('prefill copies what the person recorded — never invented figures', () => {
  const okr = goalPrefill('T04', { goal: goals[0], goals, ownerName: 'Ada', today: '2026-12-13' });
  assert.deepEqual(okr.input, {
    periodStart: '2026-09-01',
    periodEnd: '2026-12-31',
    asOf: '2026-12-13',
    keyResults: [
      {
        objective: 'Grow revenue 20% by December',
        keyResult: 'Monthly revenue reaches 12m NGN',
        owner: 'Ada',
      },
    ],
  });
  // No start/target/current numbers: those are the person's to give.
  assert.ok(!('current' in okr.input.keyResults[0]));
  // A tool with nothing goal-shaped to fill is left blank, not guessed.
  assert.equal(goalPrefill('T57', { goal: goals[0], goals }), null);
});

test('portfolio tools start from all of the person’s open goals', () => {
  const alignment = goalPrefill('T02', { goal: goals[0], goals });
  assert.deepEqual(
    alignment.input.objectives.map((o) => [o.name, o.weight]),
    [
      ['Grow revenue 20% by December', 3],
      ['Hire a head of operations', 2],
    ],
  );
  assert.equal(goalPrefill('T24', { goal: goals[0], goals }).input.objectives.length, 2);
  assert.equal(goalPrefill('T03', { goal: goals[0], goals }).input.options.length, 2);
  const done = [...goals, { ...goals[1], id: 'g3', title: 'Old goal', status: 'Complete' }];
  assert.equal(goalPrefill('T02', { goal: goals[0], goals: done }).input.objectives.length, 2);
});

test('a completed result moves a goal one early stage on; a provisional one does not', () => {
  assert.deepEqual(proposeAdvance('captured', 'T26', { status: 'completed' }), {
    from: 'captured',
    to: 'clarified',
    reason: 'Force Field Analysis clarifies what the goal is and what shapes it.',
  });
  assert.equal(proposeAdvance('captured', 'T26', { status: 'provisional' }), null);
  assert.equal(proposeAdvance('captured', 'T04', { status: 'completed' }), null); // wrong kind of evidence
  assert.equal(
    proposeAdvance('clarified', 'T04', { status: 'completed' }).to,
    'baseline_established',
  );
  assert.equal(
    proposeAdvance('baseline_established', 'T53', { status: 'completed' }).to,
    'path_defined',
  );
});

test('committing to a path is never automatic, and terminal goals never move', () => {
  for (const toolId of Object.keys(TOOLS)) {
    assert.equal(
      proposeAdvance('path_defined', toolId, { status: 'completed', summary: {} }),
      null,
    );
    assert.equal(proposeAdvance('achieved', toolId, { status: 'completed', summary: {} }), null);
  }
});

test('monitoring results move an active goal between on-course and at-risk', () => {
  const behind = {
    status: 'completed',
    summary: { keyResults: [{ status: 'off track' }, { status: 'on track' }] },
  };
  const onPace = { status: 'completed', summary: { keyResults: [{ status: 'on track' }] } };
  assert.equal(proposeAdvance('active', 'T04', behind).to, 'at_risk');
  assert.equal(proposeAdvance('at_risk', 'T04', onPace).to, 'progressing');
  assert.equal(proposeAdvance('progressing', 'T04', onPace), null); // already there
  assert.equal(healthSignal('T28', { counts: { red: 1, amber: 0, green: 2 } }).health, 'at_risk');
  assert.equal(healthSignal('T50', { milestones: [{ state: 'overdue' }] }).health, 'at_risk');
  assert.equal(healthSignal('T29', { aboveAppetite: [] }), null);
});

test('every proposed move is one the goal lifecycle allows', () => {
  for (const [from, rule] of Object.entries(STAGE_EVIDENCE))
    assert.ok(TRANSITIONS[from].includes(rule.to), `${from} → ${rule.to}`);
  for (const stage of STAGES) {
    assert.ok(STAGE_PLAYS[stage], stage);
    for (const t of STAGE_PLAYS[stage].tools) assert.ok(TOOLS[t], `${stage}: ${t}`);
  }
});

test('goal moves default to "ask" in the AI rules', () => {
  assert.equal(aiRulesSchema.parse({}).changes['goal.advance'], 'ask');
});

test('the reply speaks to the goal and the next move, never the route', () => {
  const reply = replyFor({
    goal: { title: 'Grow revenue 20% by December' },
    stage: 'captured',
    capture: null,
    suggestions: [{ kind: 'tool', title: 'Force Field Analysis', prefilled: true }],
  });
  assert.match(reply, /Grow revenue 20% by December/);
  assert.match(reply, /Force Field Analysis/);
  assert.doesNotMatch(reply, /\/os\/|\/api\/|T\d\d/);
});

test('growth pathways start from the goal as the first pathway', () => {
  const growth = goalPrefill('T52', { goal: goals[0], goals });
  assert.deepEqual(growth.input, { pathways: [{ name: 'Grow revenue 20% by December' }] });
});

test('Companion agents put the active goal, its actions and its results first', async () => {
  const { focusOnGoal } = await import('../src/app/agents.mjs');
  const sources = [
    { kind: 'objective', id: 'a', data: { title: 'Other goal' } },
    { kind: 'action', id: 'x', data: { objectiveId: 'b' } },
    { kind: 'tool_result', id: 't-a', data: { subject: { kind: 'goal', id: 'a' } } },
    { kind: 'objective', id: 'b', data: { title: 'Active goal' } },
    { kind: 'tool_result', id: 't-b', data: { subject: { kind: 'goal', id: 'b' } } },
  ];
  const { sources: ordered, focus } = focusOnGoal(sources, 'b');
  assert.equal(focus.id, 'b');
  assert.deepEqual(
    ordered.map((s) => s.id),
    ['b', 'x', 't-b', 'a', 't-a'],
  );
  // A goal id not among this workspace's own sources focuses nothing.
  const none = focusOnGoal(sources, 'not-mine');
  assert.equal(none.focus, null);
  assert.equal(none.sources, sources);
});

/* ── How each kind of user states goals (tests/fixtures/goal-routing-corpus.mjs) ─────────── */

const topThree = (text) =>
  scoreTools(text, { limit: 3 })
    .filter((r) => r.confidence >= 0.5)
    .map((r) => r.toolId);

for (const who of [...new Set(ROUTING_CORPUS.map((c) => c.who))])
  test(`${who} goals reach a tool that answers them`, () => {
    for (const c of ROUTING_CORPUS.filter((x) => x.who === who)) {
      const got = topThree(c.text);
      assert.ok(
        c.expect.some((t) => got.includes(t)),
        `"${c.text}" → ${got.join(', ') || 'nothing'}; expected one of ${c.expect.join(', ')}`,
      );
    }
  });

test('a saved goal is recognised as the kind of goal it is', () => {
  for (const c of ROUTING_CORPUS.filter((x) => x.type)) {
    const want = [c.type].flat();
    const got = classifyGoal({ title: c.text });
    assert.ok(want.includes(got), `"${c.text}" classified ${got}; expected ${want.join(' or ')}`);
  }
});

test('requests about the app itself are not sent to a calculator', () => {
  for (const text of [
    'can you change my password',
    'how do I invite my team',
    'where are my notification settings',
    'log me out',
    'hello',
    'what can you do',
  ])
    assert.deepEqual(topThree(text), [], text);
});

test('word families meet in the middle (promoted/promotion, decide/decisions, digital/digitally)', () => {
  for (const [a, b] of [
    ['promoted', 'promotion'],
    ['decide', 'decisions'],
    ['digitally', 'digital'],
    ['automation', 'automate'],
    ['transformation', 'transform'],
    ['compliance', 'compliant'],
    ['hiring', 'hire'],
  ])
    assert.equal(stem(a), stem(b), `${a} / ${b}`);
  // Ambiguous everyday words do not drag requests to the wrong tool.
  assert.notEqual(top('buy a house in five years'), 'T25');
  assert.notEqual(top('make sure we comply with the data protection law'), 'T17');
});

test('every goal type tailors the three early stages with real tools', () => {
  for (const [type, def] of Object.entries(GOAL_TYPES)) {
    assert.deepEqual(
      Object.keys(def.plays).sort(),
      ['baseline_established', 'captured', 'clarified'],
      type,
    );
    for (const play of Object.values(def.plays)) {
      assert.ok(play.next.length > 20, `${type} guidance`);
      for (const id of play.tools) assert.ok(TOOLS[id], `${type}: ${id}`);
    }
    for (const c of def.concepts) assert.ok(CONCEPTS[c], `${type}: concept ${c}`);
  }
  for (const c of Object.values(CONCEPTS)) for (const id of c.tools) assert.ok(TOOLS[id], id);
});

test('the next step depends on the kind of goal, and later stages are shared', () => {
  const promotion = playFor({ title: 'Get promoted to senior manager within a year' }, 'captured');
  assert.equal(promotion.type, 'career');
  assert.equal(promotion.tools[0], 'T48');
  const raise = playFor({ title: 'Raise a seed round by March' }, 'clarified');
  assert.equal(raise.type, 'fundraising');
  assert.deepEqual(raise.tools.slice(0, 2), ['T56', 'T57']);
  const audit = playFor({ title: 'Pass the external audit' }, 'clarified');
  assert.equal(audit.type, 'compliance');
  assert.equal(audit.tools[0], 'T34');
  // An unclear goal keeps the general playbook; every type shares it from path_defined on.
  assert.deepEqual(
    playFor({ title: 'Make things better' }, 'captured').tools,
    STAGE_PLAYS.captured.tools,
  );
  assert.deepEqual(playFor({ title: 'Get promoted' }, 'active').tools, STAGE_PLAYS.active.tools);
});

test('the step a goal type suggests is evidence that moves that goal on', () => {
  const done = { status: 'completed', summary: {} };
  for (const [type, def] of Object.entries(GOAL_TYPES))
    for (const [stage, play] of Object.entries(def.plays))
      for (const toolId of play.tools) {
        const move = proposeAdvance(stage, toolId, done, { goalType: type });
        assert.equal(move?.to, STAGE_EVIDENCE[stage].to, `${type} ${stage} ${toolId}`);
      }
  // Without the goal's type, a type-specific tool is not general evidence.
  assert.equal(proposeAdvance('captured', 'T48', done), null);
});

test('an edited goal is re-read: its description and success measure inform its type', () => {
  assert.equal(
    classifyGoal({ title: 'Next year', description: 'Close a seed round with two investors' }),
    'fundraising',
  );
  assert.equal(classifyGoal({ title: '' }), 'general');
});
