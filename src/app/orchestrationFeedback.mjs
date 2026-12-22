import { randomUUID } from 'node:crypto';

// Outcome learning for the orchestrator. Every verdict is about one tool (a catalog tool id like
// T04, or `agent:<id>` for a specialist) used for one kind of goal in one workspace. Verdicts come
// from people (helpful / not helpful) and from workflows adopted from a plan (completed /
// abandoned). They stay inside the workspace: no tenant's results shape another tenant's advice.

const SCORE = { helpful: 1, completed: 1, not_helpful: -1, abandoned: -1 };
export const OUTCOMES = Object.keys(SCORE);
// A tool needs at least this many verdicts before it moves rankings, so one click is not a trend.
const MIN_VERDICTS = 2;

export async function recordOutcome(
  store,
  { workspaceId, goalType, toolRef, source, sourceId, outcome, createdBy },
) {
  if (!Object.hasOwn(SCORE, outcome)) throw new Error(`Unknown outcome "${outcome}".`);
  const inserted = await store.db
    .prepare(
      `INSERT INTO orchestration_feedback VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (workspace_id, source, source_id, tool_ref, created_by)
       DO UPDATE SET outcome = EXCLUDED.outcome, created_at = EXCLUDED.created_at
       RETURNING id`,
    )
    .get(
      randomUUID(),
      workspaceId,
      goalType,
      toolRef,
      source,
      sourceId,
      outcome,
      createdBy,
      Date.now(),
    );
  return Boolean(inserted);
}

/** Net verdict per tool for this kind of goal here: { toolRef: { net, n } }. */
export async function learnedOutcomes(store, workspaceId, goalType) {
  const rows = await store.db
    .prepare(
      `SELECT tool_ref, outcome, COUNT(*) AS n FROM orchestration_feedback
       WHERE workspace_id = ? AND goal_type = ? GROUP BY tool_ref, outcome`,
    )
    .all(workspaceId, goalType);
  const out = {};
  for (const row of rows) {
    const entry = (out[row.tool_ref] ??= { net: 0, n: 0 });
    const n = Number(row.n);
    entry.net += SCORE[row.outcome] * n;
    entry.n += n;
  }
  return out;
}

/** A ranking adjustment between -3 and +3 for each tool with enough verdicts behind it. */
export function boostFrom(outcomes) {
  const boost = {};
  for (const [ref, { net, n }] of Object.entries(outcomes))
    if (n >= MIN_VERDICTS && net !== 0) boost[ref] = Math.max(-3, Math.min(3, net));
  return boost;
}

/** Re-ranks scored tools ({ toolId, score }) with what worked for this kind of goal here. */
export function applyBoost(ranked, boost) {
  if (!Object.keys(boost).length) return ranked;
  const adjusted = ranked
    .map((r) => ({ ...r, score: r.score + (boost[r.toolId] ?? 0), learned: boost[r.toolId] ?? 0 }))
    .filter((r) => r.score >= 2)
    .sort((a, b) => b.score - a.score || a.toolId.localeCompare(b.toolId));
  const best = adjusted[0]?.score || 1;
  return adjusted.map((r) => ({ ...r, confidence: Math.round((r.score / best) * 100) / 100 }));
}
