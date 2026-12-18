import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { PLANS } from '../src/app/plans.mjs';
import policy from '../src/shared/demoCapabilities.json' with { type: 'json' };

// The plans, the demo policy and the browser's demo tiers live in three files. If one changes
// without the others, a visitor can pick a tier the server rejects, as happened on the demo form.
const source = ts.transpileModule(
  readFileSync(new URL('../src/products/workspace/demo/personaList.ts', import.meta.url), 'utf8'),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } },
).outputText;
const { TIERS, TIER_LABELS, DEFAULT_TIER, WORKSPACE_TIERS, workspaceTierFor } = await import(
  `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
);

test('the demo offers every pricing plan, in order and under the same name', () => {
  assert.deepEqual(Object.values(policy.tiers), Object.keys(PLANS));
  assert.deepEqual([...TIERS], Object.keys(policy.tiers));
  for (const tier of TIERS) assert.equal(TIER_LABELS[tier], PLANS[policy.tiers[tier]].name);
  assert.ok(TIERS.includes(DEFAULT_TIER));
});

test('each demo tier uses a workspace tier that holds its plan’s people', () => {
  const people = { individual: 1, team: 10, enterprise: 200 };
  for (const tier of TIERS) {
    const workspace = workspaceTierFor(tier);
    assert.ok(WORKSPACE_TIERS.includes(workspace));
    assert.equal(people[workspace], PLANS[policy.tiers[tier]].members, tier);
  }
});
