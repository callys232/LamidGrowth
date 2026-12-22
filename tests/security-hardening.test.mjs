// Regression tests for the December 2026 security review. Each test replays an attack that worked
// against the app before its fix: reading other companies' handoffs, taking over a workspace's
// AI rules, downloading a colleague's passport scan, claiming admin by registering its address
// first, and joining a client's project without consent.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createFundedTestApp as createApp } from './support/funded-app.mjs';
import { attachmentHeader } from '../src/app/files.mjs';

const adminEmail = 'security-admin@lamidgrowth.test';
// Configured as an admin address but not yet registered by its real owner.
const unclaimedAdminEmail = 'security-ops@lamidgrowth.test';
let app, store, server, base;
before(async () => {
  ({ app, store } = await createApp({
    filename: ':memory:',
    rateLimits: {
      api: { max: 1000 },
      auth: { max: 1000 },
      mutation: { max: 1000 },
      spend: { max: 1000 },
    },
    ecosystemAdminEmails: [adminEmail, unclaimedAdminEmail],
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
  const type = response.headers.get('content-type') || '';
  return {
    status: response.status,
    headers: response.headers,
    data: type.includes('json') ? await response.json() : Buffer.from(await response.arrayBuffer()),
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  };
}
let counter = 0;
async function signup(name, email = `security-${++counter}-${Date.now()}@example.test`) {
  const result = await request('/auth/signup', {
    name,
    email,
    password: `a-long-security-password-${counter}`,
    context: 'Founder',
  });
  assert.equal(result.status, 201);
  return result.cookie;
}
// Public signup refuses admin addresses, so an admin account is provisioned the way operations
// would: an ordinary account whose address is then set to the admin one, verified.
async function adminAccount(name, email, { verified = true } = {}) {
  const cookie = await signup(name);
  await store.db
    .prepare('UPDATE users SET email = ?, verified_at = ? WHERE id = ?')
    .run(email, verified ? Date.now() : null, await userId(cookie));
  return cookie;
}
const state = async (cookie) => (await request('/state', undefined, cookie)).data;
const userId = async (cookie) => (await state(cookie)).user.id;
async function expert(name, { vetted = false } = {}) {
  const cookie = await signup(name);
  const profile = await request(
    '/talent/profile',
    { headline: `${name} — consultant`, skills: ['law'] },
    cookie,
  );
  assert.equal(profile.status, 200);
  if (vetted)
    await store.db
      .prepare("UPDATE talent_profiles SET vetting_status = 'verified' WHERE user_id = ?")
      .run(await userId(cookie));
  return cookie;
}
// An org workspace owned by `owner`, with `members` added and switched into it.
async function orgWith(owner, ...members) {
  const workspaceId = (await state(owner)).workspace.id;
  await store.db.prepare('UPDATE workspaces SET member_limit = 10 WHERE id = ?').run(workspaceId);
  for (const member of members) {
    const added = await request(
      '/admin/members',
      { email: (await state(member)).user.email },
      owner,
    );
    assert.equal(added.status, 201);
    assert.equal((await request(`/workspace/invitations/${workspaceId}/accept`, {}, member)).status, 200);
    await request('/workspace/switch', { workspaceId }, member);
  }
  return workspaceId;
}

test('handoffs: a stranger with a fresh talent profile cannot read or close other companies’ handoffs', async () => {
  const client = await signup('Handoff Victim');
  const created = await request(
    '/handoffs',
    {
      source: 'companion.context-curator',
      contextSummary: 'CONFIDENTIAL: we are being sued by our former CFO.',
      contextSnapshot: { response: 'AI advice about the lawsuit' },
    },
    client,
  );
  assert.equal(created.status, 201);

  const stranger = await expert('Unvetted Stranger');
  const strangerInbox = await request('/handoffs/inbox', undefined, stranger);
  assert.equal(strangerInbox.status, 200);
  assert.ok(
    !strangerInbox.data.some((h) => h.id === created.data.id),
    'unvetted: open pool hidden',
  );
  assert.equal((await request(`/handoffs/${created.data.id}/accept`, {}, stranger)).status, 403);
  assert.equal((await request(`/handoffs/${created.data.id}/decline`, {}, stranger)).status, 403);

  const vetted = await expert('Vetted Expert', { vetted: true });
  const pool = (await request('/handoffs/inbox', undefined, vetted)).data;
  const listed = pool.find((h) => h.id === created.data.id);
  assert.ok(listed, 'a vetted expert sees the handoff exists');
  assert.ok(!JSON.stringify(listed).includes('CONFIDENTIAL'), 'but not the client’s words');
  assert.equal(listed.context_snapshot, undefined);

  const declined = await request(`/handoffs/${created.data.id}/decline`, {}, vetted);
  assert.equal(
    declined.status,
    400,
    'no single expert can close an open-pool handoff for everyone',
  );

  const accepted = await request(`/handoffs/${created.data.id}/accept`, {}, vetted);
  assert.equal(accepted.status, 200);
  assert.ok(
    accepted.data.context_summary.includes('CONFIDENTIAL'),
    'released to the one who accepts',
  );

  const second = await expert('Second Vetted', { vetted: true });
  const late = await request(`/handoffs/${created.data.id}/accept`, {}, second);
  assert.notEqual(late.status, 200, 'a handoff is taken once');
});

test('handoffs: ids the client names must be its own', async () => {
  const client = await signup('Handoff Ids Client');
  const foreign = await request(
    '/handoffs',
    {
      source: 'companion',
      contextSummary: 'Pin me to someone else’s project.',
      projectId: '00000000-0000-4000-8000-000000000000',
    },
    client,
  );
  assert.equal(foreign.status, 404);
  const notExpert = await request(
    '/handoffs',
    {
      source: 'companion',
      contextSummary: 'Route me to a random user.',
      targetUserId: await userId(client),
    },
    client,
  );
  assert.equal(notExpert.status, 404);
});

test('context transfer: settings records cannot be copied, and members cannot carry org records out', async () => {
  const owner = await signup('Transfer Org Owner');
  const member = await signup('Transfer Plain Member');
  const personalWorkspaceId = (await state(member)).workspace.id;
  const orgId = await orgWith(owner, member);

  // The takeover: a member copied an ai_policy from their own workspace into the org, where the
  // newest ai_policy wins — overriding the owner's AI rules.
  await request('/workspace/switch', { workspaceId: personalWorkspaceId }, member);
  const takeover = await request(
    '/context-transfers',
    {
      targetWorkspaceId: orgId,
      recordKind: 'ai_policy',
      recordId: '00000000-0000-4000-8000-000000000000',
      action: 'copy',
    },
    member,
  );
  assert.equal(takeover.status, 400);

  // Exfiltration: a member copying an org goal out into their personal workspace.
  const orgGoal = await request(
    '/objectives',
    {
      title: 'Secret acquisition plan',
      description: '',
      context: 'Founder',
      priority: 'High',
      status: 'Active',
      targetDate: '',
      constraints: '',
      success: '',
    },
    owner,
  );
  assert.equal(orgGoal.status, 201);
  await request('/workspace/switch', { workspaceId: orgId }, member);
  const exfiltrate = await request(
    '/context-transfers',
    {
      targetWorkspaceId: personalWorkspaceId,
      recordKind: 'objective',
      recordId: orgGoal.data.id,
      action: 'copy',
    },
    member,
  );
  assert.equal(exfiltrate.status, 403);
});

test('files: identity documents stay with their uploader; the activity feed does not name files', async () => {
  const owner = await signup('Files Org Owner');
  const employee = await signup('Files Employee');
  const colleague = await signup('Files Colleague');
  await orgWith(owner, employee, colleague);

  const jpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.from('PASSPORT-BYTES'),
  ]);
  const upload = await request(
    '/files',
    {
      filename: 'passport-employee.jpg',
      mimeType: 'image/jpeg',
      base64Content: jpeg.toString('base64'),
    },
    employee,
  );
  assert.equal(upload.status, 201);
  const kyc = await request('/kyc/cases', { provider: 'manual' }, employee);
  assert.equal(kyc.status, 201);
  const evidence = await request(
    `/kyc/cases/${kyc.data.id}/evidence`,
    { kind: 'government_id', fileId: upload.data.id },
    employee,
  );
  assert.equal(evidence.status, 201);

  const feed = (await state(colleague)).audit;
  assert.ok(!JSON.stringify(feed).includes('passport-employee'), 'no filenames in the shared feed');

  assert.equal((await request(`/files/${upload.data.id}`, undefined, colleague)).status, 404);
  assert.equal((await request(`/files/${upload.data.id}`, {}, colleague, 'DELETE')).status, 404);
  assert.equal(
    (await request(`/files/${upload.data.id}`, undefined, owner)).status,
    404,
    'not even the owner opens someone’s identity evidence',
  );
  const own = await request(`/files/${upload.data.id}`, undefined, employee);
  assert.equal(own.status, 200);
  assert.ok(own.data.toString().includes('PASSPORT-BYTES'));

  // An ecosystem admin reviews the evidence through the KYC route, from any workspace.
  const admin = await adminAccount('Security Admin', adminEmail);
  const evidenceId = evidence.data.evidence[0].id;
  const reviewed = await request(
    `/admin/kyc/cases/${kyc.data.id}/evidence/${evidenceId}`,
    undefined,
    admin,
  );
  assert.equal(reviewed.status, 200);
  assert.ok(reviewed.data.toString().includes('PASSPORT-BYTES'));
  assert.equal(
    (await request(`/admin/kyc/cases/${kyc.data.id}/evidence/${evidenceId}`, undefined, colleague))
      .status,
    403,
  );

  // An ordinary file: its uploader and the workspace owner can open it, other members cannot.
  const notes = await request(
    '/files',
    {
      filename: 'Résumé 日本.txt',
      mimeType: 'text/plain',
      base64Content: Buffer.from('notes').toString('base64'),
    },
    employee,
  );
  const ownerRead = await request(`/files/${notes.data.id}`, undefined, owner);
  assert.equal(ownerRead.status, 200, 'non-Latin filenames download instead of crashing');
  assert.ok(ownerRead.headers.get('content-disposition').includes("filename*=UTF-8''"));
  assert.equal((await request(`/files/${notes.data.id}`, undefined, colleague)).status, 404);
});

test('attachmentHeader keeps a header-safe ASCII fallback', () => {
  assert.equal(
    attachmentHeader('a"bé.pdf'),
    `attachment; filename="ab_.pdf"; filename*=UTF-8''a%22b%C3%A9.pdf`,
  );
});

test('admin: registering the admin address first gives nothing until the email is verified', async () => {
  // Public signup refuses an admin address outright.
  const squat = await request('/auth/signup', {
    name: 'Admin Squatter',
    email: unclaimedAdminEmail.toUpperCase(),
    password: 'a-long-security-password-squat',
    context: 'Founder',
  });
  assert.equal(squat.status, 409);
  // And an account that holds the address without having verified it still gets nothing.
  const claimed = await adminAccount('Admin Squatter', unclaimedAdminEmail, { verified: false });
  const id = await userId(claimed);
  const workspaceId = (await state(claimed)).workspace.id;
  const tier = await request(
    `/admin/workspaces/${workspaceId}/tier`,
    { tier: 'enterprise' },
    claimed,
  );
  assert.equal(tier.status, 403);
  assert.equal((await request('/admin/kyc/cases', undefined, claimed)).status, 403);
  assert.equal((await request('/admin/welcome-rewards', undefined, claimed)).status, 403);

  await store.db.prepare('UPDATE users SET verified_at = ? WHERE id = ?').run(Date.now(), id);
  assert.equal((await request('/admin/kyc/cases', undefined, claimed)).status, 200);
});

test('expert teams: rosters are private, and an added expert must accept', async () => {
  const lead = await expert('Roster Lead');
  const invitee = await expert('Roster Invitee');
  const outsider = await signup('Roster Outsider');
  const team = await request('/expert-teams', { name: 'Private Pod' }, lead);
  assert.equal(team.status, 201);
  assert.equal((await request(`/expert-teams/${team.data.id}`, undefined, outsider)).status, 404);

  const added = await request(
    `/expert-teams/${team.data.id}/members`,
    { userId: await userId(invitee), role: 'Analyst' },
    lead,
  );
  assert.equal(added.status, 201);
  const invited = added.data.members.find((m) => m.role === 'Analyst');
  assert.equal(invited.status, 'invited');
  assert.equal((await request(`/expert-teams/${team.data.id}/accept`, {}, outsider)).status, 404);
  const joined = await request(`/expert-teams/${team.data.id}/accept`, {}, invitee);
  assert.equal(joined.status, 200);
  assert.equal(joined.data.members.find((m) => m.role === 'Analyst').status, 'active');
});

test('workspace members: an invitation grants nothing until the person accepts, and they can decline', async () => {
  const owner = await signup('Invite Owner');
  const invitee = await signup('Invitee');
  const decliner = await signup('Decliner');
  const workspaceId = (await state(owner)).workspace.id;
  await store.db.prepare('UPDATE workspaces SET member_limit = 3 WHERE id = ?').run(workspaceId);
  const inviteeId = await userId(invitee);

  const invited = await request('/admin/members', { email: (await state(invitee)).user.email }, owner);
  assert.equal(invited.status, 201);
  assert.equal(invited.data.status, 'invited');

  // No access before consent: no switch, and the owner cannot force them in.
  assert.notEqual((await request('/workspace/switch', { workspaceId }, invitee)).status, 200);
  assert.equal(
    (await request(`/admin/members/${inviteeId}`, { status: 'active' }, owner, 'PATCH')).status,
    409,
  );
  // Only the invited person sees the invitation.
  const pending = await request('/workspace/invitations', undefined, invitee);
  assert.equal(pending.status, 200);
  assert.ok(pending.data.some((i) => i.workspaceId === workspaceId));
  assert.equal(
    (await request('/workspace/invitations', undefined, decliner)).data.some(
      (i) => i.workspaceId === workspaceId,
    ),
    false,
  );
  assert.equal(
    (await request(`/workspace/invitations/${workspaceId}/accept`, {}, decliner)).status,
    404,
  );

  // Pending invitations hold seats: owner + invitee + decliner fills a 3-seat plan.
  assert.equal(
    (await request('/admin/members', { email: (await state(decliner)).user.email }, owner)).status,
    201,
  );
  const third = await signup('Over Limit');
  assert.equal(
    (await request('/admin/members', { email: (await state(third)).user.email }, owner)).status,
    409,
  );

  // Declining removes the invitation and frees the seat.
  assert.equal(
    (await request(`/workspace/invitations/${workspaceId}/decline`, {}, decliner)).status,
    200,
  );
  assert.notEqual((await request('/workspace/switch', { workspaceId }, decliner)).status, 200);

  // Accepting grants access.
  assert.equal(
    (await request(`/workspace/invitations/${workspaceId}/accept`, {}, invitee)).status,
    200,
  );
  assert.equal((await request('/workspace/switch', { workspaceId }, invitee)).status, 200);

  // The owner can withdraw a pending invitation, freeing its seat.
  const thirdId = await userId(third);
  assert.equal(
    (await request('/admin/members', { email: (await state(third)).user.email }, owner)).status,
    201,
  );
  const withdrawn = await request(`/admin/members/${thirdId}`, { status: 'disabled' }, owner, 'PATCH');
  assert.equal(withdrawn.status, 200);
  assert.equal(withdrawn.data.status, 'withdrawn');
  assert.equal(
    (await request(`/workspace/invitations/${workspaceId}/accept`, {}, third)).status,
    404,
  );
});
