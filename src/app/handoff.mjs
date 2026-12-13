import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const createSchema = z
  .object({
    source: z.string().trim().min(1).max(200),
    contextSummary: z.string().trim().min(1).max(4000),
    contextSnapshot: z.record(z.any()).default({}),
    targetUserId: z.string().uuid().nullish(),
    scopingCaseId: z.string().uuid().nullish(),
    projectId: z.string().uuid().nullish(),
  })
  .strict();

const fail = (message, status) => {
  throw Object.assign(new Error(message), { status });
};

// AI agents propose a handoff with the exact context that led to it; a human always decides
// whether to accept. This never lets an agent act as the expert itself — it only hands the
// already-gathered context to one.
export function mountHandoff(app, store) {
  const { db, log } = store;

  async function handoffFor(id) {
    const row = await db.prepare('SELECT * FROM handoffs WHERE id = ?').get(id);
    if (!row) fail('Handoff not found.', 404);
    return row;
  }
  // EX-02 fix: an unassigned handoff is only claimable by a registered expert, never by any
  // signed-in account. A routed (target_user_id set) handoff is only claimable by that exact
  // user. This same rule applies to accept AND decline — declining requires the same eligibility
  // as accepting, since it exposes the same context snapshot.
  // Who may see and act on a handoff. A routed handoff (target_user_id set by the client) is only
  // for that exact user. An unassigned handoff is an open pool, and holding a talent profile is
  // not enough to join it: anyone can create a profile for free, and these handoffs carry the
  // client's own words on legal, medical, tax and compliance matters. Only an expert an
  // ecosystem administrator has vetted ('verified') may see or accept from the open pool.
  async function vettedExpert(userId) {
    return Boolean(
      await db
        .prepare("SELECT 1 FROM talent_profiles WHERE user_id = ? AND vetting_status = 'verified'")
        .get(userId),
    );
  }
  async function requireEligible(handoff, userId) {
    if (handoff.target_user_id) {
      if (handoff.target_user_id !== userId) fail('This handoff was routed to a different expert.', 403);
      return;
    }
    if (!(await vettedExpert(userId)))
      fail('Only a vetted expert can act on an unassigned handoff.', 403);
  }
  // The open pool shows only what an expert needs to decide whether to pick a handoff up. The
  // client's message and the AI context are released to the one expert who accepts it.
  const poolView = (row) => ({
    id: row.id,
    source: row.source,
    status: row.status,
    createdAt: row.created_at,
    routedToYou: false,
  });

  async function requireOwned(table, id, workspaceId, label) {
    if (!id) return;
    const row = await db
      .prepare(`SELECT 1 FROM ${table} WHERE id = ? AND workspace_id = ?`)
      .get(id, workspaceId);
    if (!row) fail(`That ${label} is not in your workspace.`, 404);
  }

  app.post('/api/handoffs', async (req, res) => {
    const input = createSchema.parse(req.body);
    // Every id the client names must be its own, and a routed handoff can only go to a real
    // expert — otherwise a handoff could be pinned to another workspace's project or case.
    await requireOwned('projects', input.projectId, req.workspace.id, 'project');
    await requireOwned('scoping_cases', input.scopingCaseId, req.workspace.id, 'scoping case');
    if (
      input.targetUserId &&
      !(await db.prepare('SELECT 1 FROM talent_profiles WHERE user_id = ?').get(input.targetUserId))
    )
      fail('That expert was not found.', 404);
    const id = randomUUID();
    const now = new Date().toISOString();
    await db
      .prepare('INSERT INTO handoffs VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(
        id,
        req.workspace.id,
        req.user.id,
        input.source,
        input.contextSummary,
        JSON.stringify(input.contextSnapshot),
        input.targetUserId ?? null,
        'pending',
        input.scopingCaseId ?? null,
        input.projectId ?? null,
        now,
        null,
      );
    await log(req.workspace.id, req.user.name, 'AI-to-human handoff requested', id, input.source);
    res.status(201).json(await handoffFor(id));
  });

  app.get('/api/handoffs/mine', async (req, res) => {
    res.json(
      await db
        .prepare('SELECT * FROM handoffs WHERE workspace_id = ? ORDER BY created_at DESC')
        .all(req.workspace.id),
    );
  });

  // Handoffs routed to this user in full (the client chose them), plus — for vetted experts
  // only — the open pool, without the client's content.
  app.get('/api/handoffs/inbox', async (req, res) => {
    const expert = await db.prepare('SELECT 1 FROM talent_profiles WHERE user_id = ?').get(req.user.id);
    if (!expert) return res.status(403).json({ error: 'Only registered experts can view the handoff inbox.' });
    const routed = await db
      .prepare(
        "SELECT * FROM handoffs WHERE status = 'pending' AND target_user_id = ? ORDER BY created_at",
      )
      .all(req.user.id);
    const pool = (await vettedExpert(req.user.id))
      ? await db
          .prepare(
            "SELECT * FROM handoffs WHERE status = 'pending' AND target_user_id IS NULL ORDER BY created_at",
          )
          .all()
      : [];
    res.json([...routed.map((row) => ({ ...row, routedToYou: true })), ...pool.map(poolView)]);
  });

  app.post('/api/handoffs/:id/accept', async (req, res) => {
    const handoff = await handoffFor(req.params.id);
    if (handoff.status !== 'pending')
      return res.status(400).json({ error: 'This handoff is no longer pending.' });
    await requireEligible(handoff, req.user.id);
    // Claim atomically: two experts accepting at once must not both win.
    const claimed = await db
      .prepare(
        "UPDATE handoffs SET status = 'accepted', target_user_id = ?, resolved_at = ? WHERE id = ? AND status = 'pending' AND (target_user_id IS NULL OR target_user_id = ?)",
      )
      .run(req.user.id, new Date().toISOString(), handoff.id, req.user.id);
    if (claimed.changes === 0)
      return res.status(409).json({ error: 'Another expert has already taken this handoff.' });
    res.json(await handoffFor(handoff.id));
  });

  // Declining is for the expert a handoff was routed to. An open-pool handoff belongs to no one
  // expert, so no single expert can close it for everyone — they simply leave it for others.
  app.post('/api/handoffs/:id/decline', async (req, res) => {
    const handoff = await handoffFor(req.params.id);
    if (handoff.status !== 'pending')
      return res.status(400).json({ error: 'This handoff is no longer pending.' });
    await requireEligible(handoff, req.user.id);
    if (!handoff.target_user_id)
      return res.status(400).json({
        error: 'This handoff is open to all vetted experts. Leave it for another expert instead.',
      });
    const declined = await db
      .prepare(
        "UPDATE handoffs SET status = 'declined', resolved_at = ? WHERE id = ? AND status = 'pending' AND target_user_id = ?",
      )
      .run(new Date().toISOString(), handoff.id, req.user.id);
    if (declined.changes === 0)
      return res.status(409).json({ error: 'This handoff is no longer pending.' });
    res.json(await handoffFor(handoff.id));
  });

  app.post('/api/handoffs/:id/complete', async (req, res) => {
    const handoff = await handoffFor(req.params.id);
    if (handoff.status !== 'accepted')
      return res.status(400).json({ error: 'Only an accepted handoff can be completed.' });
    if (handoff.target_user_id !== req.user.id)
      return res.status(403).json({ error: 'You did not accept this handoff.' });
    await db
      .prepare("UPDATE handoffs SET status = 'completed', resolved_at = ? WHERE id = ?")
      .run(new Date().toISOString(), handoff.id);
    res.json(await handoffFor(handoff.id));
  });
}
