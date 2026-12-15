import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createFundedTestApp as createApp } from './support/funded-app.mjs';

let app, store, server, base;
const adminEmail = 'extensions-admin@lamidgrowth.test';
before(async () => {
  ({ app, store } = await createApp({
    filename: ':memory:',
    rateLimits: {
      api: { max: 1000 },
      auth: { max: 1000 },
      mutation: { max: 1000 },
      spend: { max: 1000 },
    },
    ecosystemAdminEmails: [adminEmail],
    // The AI-human-handoff test below drives a real companion message through context-curator (a
    // paid specialist), so it needs AI configured the way production would have it — same stub
    // pattern as tests/agents.test.mjs.
    aiProvider: {
      name: 'test',
      model: 'test',
      async review(context) {
        return {
          review: {
            summary: `AI summary: ${context.question}`,
            assumptions: [],
            suggestions: [],
            evidenceIds: (context.sources || []).map((s) => s.id),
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
async function request(path, body, cookie, method = 'POST') {
  const response = await fetch(`${base}/api${path}`, {
    method: body === undefined ? 'GET' : method,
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
async function signup(name, email) {
  const result = await request('/auth/signup', {
    name,
    email,
    password: `a-long-${name.toLowerCase()}-password`,
    context: 'Founder',
  });
  assert.equal(result.status, 201);
  // External AI requires a verified account (see aiPolicy.mjs) — verify immediately using the
  // dev-mode token the signup response includes, same as tests/ai.test.mjs's fixture.
  await request('/auth/verify', { token: result.data.verificationToken }, result.cookie);
  return result.cookie;
}
async function makeExpert(name, email) {
  const cookie = await signup(name, email);
  const profile = await request(
    '/talent/profile',
    { headline: `${name} — consultant`, skills: ['strategy'] },
    cookie,
  );
  assert.equal(profile.status, 200);
  return cookie;
}
// An expert an ecosystem admin has vetted. Only vetted experts may see or take handoffs from the
// open pool, which carries clients' own words on regulated matters.
async function makeVettedExpert(name, email) {
  const cookie = await makeExpert(name, email);
  await store.db
    .prepare("UPDATE talent_profiles SET vetting_status = 'verified' WHERE user_id = ?")
    .run(await userId(cookie));
  return cookie;
}
async function userId(cookie) {
  return (await request('/state', undefined, cookie, 'GET')).data.user.id;
}

test('booking: an expert publishes availability and a client books it', async () => {
  const expert = await makeExpert('Booking Expert', 'booking-expert@example.test');
  const client = await signup('Booking Client', 'booking-client@example.test');

  const slot = await request(
    '/booking/availability',
    {
      startAt: '2027-01-10T10:00:00.000Z',
      endAt: '2027-01-10T11:00:00.000Z',
      format: 'advisory_session',
    },
    expert,
  );
  assert.equal(slot.status, 201);
  assert.equal(slot.data.status, 'open');

  const expertUserId = await userId(expert);

  const open = await request(`/booking/availability/${expertUserId}`, undefined, client, 'GET');
  assert.equal(open.data.length, 1);

  const booked = await request(
    `/booking/slots/${slot.data.id}/book`,
    { notes: 'Looking forward to it' },
    client,
  );
  assert.equal(booked.status, 201);
  assert.equal(booked.data.status, 'confirmed');

  const doubleBook = await request(`/booking/slots/${slot.data.id}/book`, {}, client);
  assert.equal(doubleBook.status, 400);

  const cancelled = await request(`/booking/${booked.data.id}/cancel`, {}, client, 'PATCH');
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.status, 'cancelled');

  const reopened = await request(`/booking/availability/${expertUserId}`, undefined, client, 'GET');
  assert.equal(reopened.data.length, 1);
});

test('expert teams: a lead creates a team, adds a member, and only the lead can manage it', async () => {
  const lead = await makeExpert('Team Lead', 'team-lead@example.test');
  const member = await makeExpert('Team Member', 'team-member@example.test');
  const outsider = await signup('Team Outsider', 'team-outsider@example.test');

  const created = await request(
    '/expert-teams',
    { name: 'Growth Pod', description: 'Cross-functional growth team' },
    lead,
  );
  assert.equal(created.status, 201);
  assert.equal(created.data.members.length, 1);

  const memberUserId = await userId(member);

  const deniedAdd = await request(
    `/expert-teams/${created.data.id}/members`,
    { userId: memberUserId },
    outsider,
  );
  assert.equal(deniedAdd.status, 403);

  const added = await request(
    `/expert-teams/${created.data.id}/members`,
    { userId: memberUserId, role: 'Analyst' },
    lead,
  );
  assert.equal(added.status, 201);
  assert.equal(added.data.members.length, 2);

  const removed = await request(
    `/expert-teams/${created.data.id}/members/${memberUserId}`,
    {},
    lead,
    'DELETE',
  );
  assert.equal(removed.status, 200);
  assert.equal(removed.data.members.length, 1);
});

test('expert teams: a team led by the engaged freelancer can be assigned to their project as a unit', async () => {
  const client = await signup('Team Assign Client', 'team-assign-client@example.test');
  const freelancer = await makeExpert(
    'Team Assign Freelancer',
    'team-assign-freelancer@example.test',
  );
  const otherLead = await makeExpert('Other Team Lead', 'team-assign-other@example.test');

  const job = await request(
    '/jobs',
    {
      title: 'Team assignment test project',
      category: 'Marketing and growth',
      projectType: 'Advisory engagement',
      description: 'A project used to test assigning an expert team as a unit.',
      deliverables: 'A summary report.',
      budgetMin: 500,
      budgetMax: 1000,
      currency: 'USD',
      timeline: '1 week',
    },
    client,
  );
  await request(
    `/jobs/${job.data.id}/bids`,
    {
      coverLetter: 'I lead a small team that can deliver this quickly and well.',
      proposedAmount: 750,
      currency: 'USD',
      timeline: '1 week',
    },
    freelancer,
  );
  const freelancerUserId = await userId(freelancer);
  const project = await request(
    '/projects',
    { jobId: job.data.id, title: 'Team assignment test project', freelancerUserId },
    client,
  );
  assert.equal(project.status, 201);

  const freelancerTeam = await request('/expert-teams', { name: 'Freelancer Pod' }, freelancer);
  const otherTeam = await request('/expert-teams', { name: 'Other Pod' }, otherLead);

  const wrongTeam = await request(
    `/projects/${project.data.id}/team`,
    { teamId: otherTeam.data.id },
    client,
    'PATCH',
  );
  assert.equal(wrongTeam.status, 400);

  const notOwner = await request(
    `/projects/${project.data.id}/team`,
    { teamId: freelancerTeam.data.id },
    freelancer,
    'PATCH',
  );
  assert.equal(notOwner.status, 403);

  const assigned = await request(
    `/projects/${project.data.id}/team`,
    { teamId: freelancerTeam.data.id },
    client,
    'PATCH',
  );
  assert.equal(assigned.status, 200);
  assert.equal(assigned.data.assignedTeam.id, freelancerTeam.data.id);

  const detail = await request(`/projects/${project.data.id}`, undefined, client, 'GET');
  assert.equal(detail.data.assignedTeam.id, freelancerTeam.data.id);

  const unassigned = await request(
    `/projects/${project.data.id}/team`,
    { teamId: null },
    client,
    'PATCH',
  );
  assert.equal(unassigned.status, 200);
  assert.equal(unassigned.data.assignedTeam, null);
});

test('F-EX-04: a non-lead pod member assigned to a project can see it and submit work; a stranger still cannot', async () => {
  const client = await signup('Pod Access Client', 'pod-access-client@example.test');
  const lead = await makeExpert('Pod Access Lead', 'pod-access-lead@example.test');
  const podMember = await makeExpert('Pod Access Member', 'pod-access-member@example.test');
  const stranger = await makeExpert('Pod Access Stranger', 'pod-access-stranger@example.test');

  const job = await request(
    '/jobs',
    {
      title: 'Pod access test project',
      category: 'Marketing and growth',
      projectType: 'Advisory engagement',
      description: 'A project used to test pod-member scoped access.',
      deliverables: 'A summary report.',
      budgetMin: 500,
      budgetMax: 1000,
      currency: 'USD',
      timeline: '1 week',
    },
    client,
  );
  await request(
    `/jobs/${job.data.id}/bids`,
    { coverLetter: 'My pod can deliver this.', proposedAmount: 750, currency: 'USD', timeline: '1 week' },
    lead,
  );
  const leadUserId = await userId(lead);
  const project = await request(
    '/projects',
    { jobId: job.data.id, title: 'Pod access test project', freelancerUserId: leadUserId },
    client,
  );
  const team = await request('/expert-teams', { name: 'Access Pod' }, lead);
  const memberUserId = await userId(podMember);
  await request(`/expert-teams/${team.data.id}/members`, { userId: memberUserId, role: 'Analyst' }, lead);
  await request(`/projects/${project.data.id}/team`, { teamId: team.data.id }, client, 'PATCH');

  // Added but not yet accepted: an invited expert gets no access to the client's project.
  const invitedRead = await request(`/projects/${project.data.id}`, undefined, podMember, 'GET');
  assert.equal(invitedRead.status, 403, 'an invitation alone grants no project access');
  const joined = await request(`/expert-teams/${team.data.id}/accept`, {}, podMember);
  assert.equal(joined.status, 200);

  // Before pod fix, a stranger and a pod member were treated identically — both 403.
  const strangerRead = await request(`/projects/${project.data.id}`, undefined, stranger, 'GET');
  assert.equal(strangerRead.status, 403, 'someone outside the pod and not the client is still denied');

  const memberRead = await request(`/projects/${project.data.id}`, undefined, podMember, 'GET');
  assert.equal(memberRead.status, 200, 'a pod member assigned to the project can now see it');

  const milestone = await request(
    `/projects/${project.data.id}/milestones`,
    { title: 'Phase 1', description: '', amount: 750, currency: 'USD' },
    client,
  );
  const deliverable = await request(
    `/milestones/${milestone.data.id}/deliverables`,
    { title: 'Deliverable', description: '', criteria: ['Work is complete'] },
    client,
  );
  void deliverable;

  const strangerSubmit = await request(
    `/milestones/${milestone.data.id}/submissions`,
    { notes: 'Trying to submit as a stranger.' },
    stranger,
  );
  assert.equal(strangerSubmit.status, 403);

  const memberSubmit = await request(
    `/milestones/${milestone.data.id}/submissions`,
    { notes: 'Submitted by the pod member, not the lead.' },
    podMember,
  );
  assert.equal(memberSubmit.status, 201, 'a pod member can submit work on the project, not only the lead');
});

test('AI-human handoff: the Companion agent automatically raises a handoff for a regulated-sounding message', async () => {
  const client = await signup('Auto Handoff Client', 'auto-handoff-client@example.test');
  const expert = await makeVettedExpert('Auto Handoff Expert', 'auto-handoff-expert@example.test');
  // External AI is disabled by default (see ai.mjs); enable it for this workspace before driving
  // a real companion message through context-curator.
  await request('/ai/settings', { enabled: true, dailyLimit: 10, version: 0 }, client, 'PATCH');

  const plain = await request(
    '/companion/messages',
    { confirm: true, message: 'What is going on right now?', consent: true },
    client,
  );
  assert.equal(plain.status, 201);
  assert.equal(plain.data.humanHandoffRequested, undefined);

  const regulated = await request(
    '/companion/messages',
    { confirm: true,
      message: 'I need licensed legal review of this vendor contract before signing.',
      consent: true,
    },
    client,
  );
  assert.equal(regulated.status, 201);
  assert.equal(regulated.data.humanHandoffRequested, true);
  assert.ok(regulated.data.handoffId);

  const inbox = await request('/handoffs/inbox', undefined, expert, 'GET');
  assert.ok(inbox.data.some((h) => h.id === regulated.data.handoffId));

  const mine = await request('/handoffs/mine', undefined, client, 'GET');
  assert.ok(
    mine.data.some((h) => h.id === regulated.data.handoffId && h.source.startsWith('companion.')),
  );
});

test('AI-human handoff: an agent-raised handoff can be accepted and completed by an expert', async () => {
  const client = await signup('Handoff Client', 'handoff-client@example.test');
  const expert = await makeVettedExpert('Handoff Expert', 'handoff-expert@example.test');

  const created = await request(
    '/handoffs',
    {
      source: 'companion-agent',
      contextSummary: 'User needs a licensed review of a contract clause.',
      contextSnapshot: { thread: 'abc' },
    },
    client,
  );
  assert.equal(created.status, 201);
  assert.equal(created.data.status, 'pending');

  const inbox = await request('/handoffs/inbox', undefined, expert, 'GET');
  assert.ok(inbox.data.some((h) => h.id === created.data.id));

  const accepted = await request(`/handoffs/${created.data.id}/accept`, {}, expert);
  assert.equal(accepted.status, 200);
  assert.equal(accepted.data.status, 'accepted');

  const completed = await request(`/handoffs/${created.data.id}/complete`, {}, expert);
  assert.equal(completed.status, 200);
  assert.equal(completed.data.status, 'completed');
});

// EX-02: an unassigned handoff — which can carry the raw user message and AI response — must not
// be visible to, acceptable by, or declinable by any signed-in account. Only a registered expert
// (or the exact routed target, if one was set) may act on it.
test('EX-02: an unrelated account with no expert profile cannot see, accept or decline an unassigned handoff', async () => {
  const client = await signup('EX02 Client', 'ex02-client@example.test');
  const stranger = await signup('EX02 Stranger', 'ex02-stranger@example.test');

  const created = await request(
    '/handoffs',
    {
      source: 'companion-agent',
      contextSummary: 'Confidential context that must not leak to an unrelated account.',
      contextSnapshot: { thread: 'confidential-thread' },
    },
    client,
  );
  assert.equal(created.status, 201);

  const inbox = await request('/handoffs/inbox', undefined, stranger, 'GET');
  assert.equal(inbox.status, 403, 'a non-expert must not even see the inbox, let alone its content');

  const declined = await request(`/handoffs/${created.data.id}/decline`, {}, stranger);
  assert.equal(declined.status, 403, 'declining requires the same eligibility as accepting');

  const accepted = await request(`/handoffs/${created.data.id}/accept`, {}, stranger);
  assert.equal(accepted.status, 403);

  // A registered expert (but not the routed target of a *targeted* handoff) is still correctly
  // blocked, proving the fix isn't merely "any expert profile bypasses everything."
  const routedTarget = await makeExpert('EX02 Routed Target', 'ex02-target@example.test');
  const otherExpert = await makeExpert('EX02 Other Expert', 'ex02-other@example.test');
  const targetUserId = await userId(routedTarget);
  const routed = await request(
    '/handoffs',
    { source: 'companion-agent', contextSummary: 'Routed to a specific expert.', contextSnapshot: {}, targetUserId },
    client,
  );
  assert.equal(routed.status, 201);
  const otherExpertDeclineAttempt = await request(`/handoffs/${routed.data.id}/decline`, {}, otherExpert);
  assert.equal(otherExpertDeclineAttempt.status, 403, 'a different expert cannot decline a handoff routed to someone else');

  const routedDecline = await request(`/handoffs/${routed.data.id}/decline`, {}, routedTarget);
  assert.equal(routedDecline.status, 200);
});

test('return-to-OS: an outcome can be recorded once per project and read back from the workspace feed', async () => {
  const client = await signup('Outcome Client', 'outcome-client@example.test');
  const freelancer = await signup('Outcome Freelancer', 'outcome-freelancer@example.test');

  const job = await request(
    '/jobs',
    {
      title: 'Outcome test project',
      category: 'Marketing and growth',
      projectType: 'Advisory engagement',
      description: 'A project used to test the return-to-OS outcome endpoint.',
      deliverables: 'A summary report.',
      budgetMin: 500,
      budgetMax: 1000,
      currency: 'USD',
      timeline: '1 week',
    },
    client,
  );
  const bidResult = await request(
    `/jobs/${job.data.id}/bids`,
    {
      coverLetter: 'I have delivered similar summary reports before and can start immediately.',
      proposedAmount: 750,
      currency: 'USD',
      timeline: '1 week',
    },
    freelancer,
  );
  assert.equal(bidResult.status, 201);
  const freelancerUserId = await userId(freelancer);
  const project = await request(
    '/projects',
    { jobId: job.data.id, title: 'Outcome test project', freelancerUserId },
    client,
  );
  assert.equal(project.status, 201);

  const missing = await request(`/projects/${project.data.id}/outcome`, undefined, client, 'GET');
  assert.equal(missing.data, null);

  const recorded = await request(
    `/projects/${project.data.id}/outcome`,
    {
      summary: 'Delivered the summary report on time.',
      learnings: 'Scope was clear from the start.',
    },
    client,
  );
  assert.equal(recorded.status, 201);

  const duplicate = await request(
    `/projects/${project.data.id}/outcome`,
    { summary: 'Second attempt', learnings: '' },
    client,
  );
  assert.equal(duplicate.status, 400);

  const feed = await request('/workspace/outcomes', undefined, client, 'GET');
  assert.ok(feed.data.some((o) => o.project_id === project.data.id));
});

test('governance: a jurisdiction rule forces a scoping case to red, and the review queue can be claimed', async () => {
  const admin = await signup('Extensions Admin', adminEmail);
  const client = await signup('Governance Client', 'governance-client@example.test');
  const expert = await makeExpert('Governance Expert', 'governance-expert@example.test');
  // F-SC-02, tightened by the 2026-10-05 audit (H6): the review queue is gated on a verified
  // profile whose domain covers the case and — for a red case under a licence-required
  // jurisdiction rule — a current, admin-verified licence for that jurisdiction. A declared
  // jurisdiction is no longer enough, so the expert submits a licence and the admin verifies it.
  await request(
    '/talent/profile',
    { headline: 'Governance Expert — consultant', skills: ['strategy'], domains: ['Legal and compliance'], jurisdiction: 'Germany' },
    expert,
  );
  await store.db
    .prepare("UPDATE talent_profiles SET vetting_status = 'verified' WHERE user_id = ?")
    .run(await userId(expert));
  const licence = await request(
    '/talent/credentials',
    {
      type: 'license',
      title: 'Rechtsanwalt (admitted lawyer)',
      issuer: 'Rechtsanwaltskammer Berlin',
      jurisdiction: 'Germany',
      scope: 'Legal and compliance',
    },
    expert,
  );
  assert.equal(licence.status, 201);
  const verifiedLicence = await request(
    `/admin/talent/credentials/${licence.data[0].id}`, // the route returns the expert's credentials
    { decision: 'verified' },
    admin,
    'PATCH',
  );
  assert.equal(verifiedLicence.status, 200);

  const rule = await request(
    '/admin/jurisdiction-rules',
    {
      jurisdiction: 'Germany',
      category: 'Legal and compliance',
      requiresLicense: true,
      notes: 'Requires a licensed local reviewer.',
    },
    admin,
  );
  assert.equal(rule.status, 201);

  const deniedRule = await request(
    '/admin/jurisdiction-rules',
    { jurisdiction: 'France', category: 'Legal and compliance', requiresLicense: true },
    client,
  );
  assert.equal(deniedRule.status, 403);

  const created = await request(
    '/scoping-cases',
    { objective: 'Draft a data processing agreement', problemStatement: '' },
    client,
  );
  const flagged = await request(
    `/scoping-cases/${created.data.id}`,
    {
      deliverables: 'A signed DPA',
      category: 'Legal and compliance',
      budgetContext: '$2000',
      timelineContext: '2 weeks',
      jurisdiction: 'Germany',
    },
    client,
    'PATCH',
  );
  assert.equal(flagged.data.risk_band, 'red');

  const queued = await request(`/scoping-cases/${created.data.id}/request-review`, {}, client);
  assert.equal(queued.status, 201);
  assert.equal(queued.data.status, 'pending');

  const duplicateQueue = await request(
    `/scoping-cases/${created.data.id}/request-review`,
    {},
    client,
  );
  assert.equal(duplicateQueue.status, 400);

  const notExpert = await request('/review-queue', undefined, client, 'GET');
  assert.equal(notExpert.status, 403);

  const queue = await request('/review-queue', undefined, expert, 'GET');
  assert.ok(queue.data.some((entry) => entry.id === queued.data.id));

  const claimed = await request(`/review-queue/${queued.data.id}/claim`, {}, expert);
  assert.equal(claimed.status, 200);
  assert.equal(claimed.data.status, 'claimed');

  const completed = await request(
    `/review-queue/${queued.data.id}/complete`,
    { notes: 'Reviewed and cleared for a licensed local reviewer.' },
    expert,
  );
  assert.equal(completed.status, 200);
  assert.equal(completed.data.status, 'completed');
});
