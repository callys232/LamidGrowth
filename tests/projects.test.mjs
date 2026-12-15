import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createFundedTestApp as createApp } from './support/funded-app.mjs';

let app, store, server, base;
let providerCalls = 0;
before(async () => {
  ({ app, store } = await createApp({
    filename: ':memory:',
    aiProvider: {
      name: 'test',
      model: 'test',
      async review() {
        providerCalls++;
        return {
          review: {
            summary: JSON.stringify({
              verdict: 'not_satisfied',
              rationale: 'The provided evidence does not satisfy the criterion.',
            }),
            evidenceIds: [],
            assumptions: [],
            suggestions: [],
          },
        };
      },
    },
    rateLimits: {
      api: { max: 1000 },
      auth: { max: 1000 },
      mutation: { max: 1000 },
      spend: { max: 1000 },
    },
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
  return result.cookie;
}
async function jobWithBid(client, freelancer) {
  const job = await request(
    '/jobs',
    {
      title: 'Milestone lifecycle job',
      category: 'Software engineering',
      projectType: 'Fixed-scope project',
      description: 'A job used to exercise the full milestone/verification/approval lifecycle.',
      deliverables: 'A working dashboard with export and login.',
      budgetMin: 1000,
      budgetMax: 2000,
      currency: 'USD',
      timeline: '4 weeks',
    },
    client,
  );
  assert.equal(job.status, 201);
  const bid = await request(
    `/jobs/${job.data.id}/bids`,
    {
      coverLetter: 'I will build the dashboard with export and login as described.',
      proposedAmount: 1500,
      currency: 'USD',
      timeline: '4 weeks',
    },
    freelancer,
  );
  assert.equal(bid.status, 201);
  return job.data;
}

test('the full milestone lifecycle: project, milestone, deliverable, submission, verification, approval', async () => {
  const client = await signup('Lifecycle Client', 'lifecycle-client@example.test');
  const freelancer = await signup('Lifecycle Freelancer', 'lifecycle-freelancer@example.test');
  const freelancerState = (await request('/state', undefined, freelancer, 'GET')).data;
  const job = await jobWithBid(client, freelancer);

  const project = await request(
    '/projects',
    { jobId: job.id, title: 'Dashboard build', freelancerUserId: freelancerState.user.id },
    client,
  );
  assert.equal(project.status, 201);
  assert.equal(project.data.status, 'active');

  const milestone = await request(
    `/projects/${project.data.id}/milestones`,
    { title: 'Phase 1', description: 'Core dashboard', amount: 750, currency: 'USD' },
    client,
  );
  assert.equal(milestone.status, 201);
  assert.equal(milestone.data.status, 'planned');

  const deliverable = await request(
    `/milestones/${milestone.data.id}/deliverables`,
    {
      title: 'Dashboard export',
      description: 'Export feature',
      criteria: ['Dashboard supports export to CSV', 'Login works with email and password'],
    },
    client,
  );
  assert.equal(deliverable.status, 201);
  assert.equal(deliverable.data.criteria.length, 2);

  const submission = await request(
    `/milestones/${milestone.data.id}/submissions`,
    {
      notes: 'Implemented export to CSV and login with email and password as requested.',
      assets: [],
    },
    freelancer,
  );
  assert.equal(submission.status, 201);
  const afterSubmission = await request(`/projects/${project.data.id}`, undefined, client, 'GET');
  assert.equal(afterSubmission.data.milestones[0].status, 'submitted');

  assert.equal(
    (await request(`/submissions/${submission.data.id}/verify`, { consent: true }, client)).status,
    403,
  );
  assert.equal(providerCalls, 0);
  const clientState = (await request('/state', undefined, client)).data;
  await store.db
    .prepare('UPDATE users SET verified_at = ? WHERE id = ?')
    .run(Date.now(), clientState.user.id);
  assert.equal(
    (await request(`/submissions/${submission.data.id}/verify`, { consent: true }, client)).status,
    403,
  );
  assert.equal(
    (await request('/ai/settings', { enabled: true, dailyLimit: 10, version: 0 }, client, 'PATCH'))
      .status,
    200,
  );
  const aiReview = await request(
    `/submissions/${submission.data.id}/verify`,
    { consent: true },
    client,
  );
  assert.equal(aiReview.status, 201, JSON.stringify(aiReview.data));
  assert.ok(aiReview.data.results.every((r) => r.result === 'not_satisfied'));
  assert.equal(providerCalls, 2);
  assert.equal(
    (await request('/ai/settings', { enabled: true, dailyLimit: 1, version: 1 }, client, 'PATCH'))
      .status,
    200,
  );
  assert.equal(
    (await request(`/submissions/${submission.data.id}/verify`, { consent: true }, client)).status,
    429,
  );
  assert.equal(providerCalls, 2);

  const verification = await request(`/submissions/${submission.data.id}/verify`, {}, client);
  assert.equal(verification.status, 201);
  assert.equal(verification.data.method, 'deterministic');
  assert.equal(verification.data.confidence, null);
  assert.equal(verification.data.results.length, 2);
  assert.ok(verification.data.results.every((r) => r.result === 'insufficient_evidence'));
  assert.equal(providerCalls, 2, 'No-consent review must not call external AI even when enabled');

  // Verification alone must never approve the milestone.
  const afterVerification = await request(`/projects/${project.data.id}`, undefined, client, 'GET');
  assert.equal(afterVerification.data.milestones[0].status, 'in_review');

  const decision = await request(
    `/verification-cases/${verification.data.id}/decisions`,
    { decision: 'approve', reason: 'Looks good.' },
    client,
  );
  assert.equal(decision.status, 201);
  assert.equal(decision.data.status, 'approved');
});

test('only the assigned freelancer can submit, and only the client can decide', async () => {
  const client = await signup('Auth Client', 'auth-client@example.test');
  const freelancer = await signup('Auth Freelancer', 'auth-freelancer@example.test');
  const stranger = await signup('Auth Stranger', 'auth-stranger@example.test');
  const freelancerState = (await request('/state', undefined, freelancer, 'GET')).data;
  const job = await jobWithBid(client, freelancer);

  const project = await request(
    '/projects',
    { jobId: job.id, title: 'Auth project', freelancerUserId: freelancerState.user.id },
    client,
  );
  const milestone = await request(
    `/projects/${project.data.id}/milestones`,
    { title: 'Phase 1', description: '', amount: 500, currency: 'USD' },
    client,
  );

  // A stranger cannot submit.
  const strangerSubmit = await request(
    `/milestones/${milestone.data.id}/submissions`,
    { notes: 'not my milestone' },
    stranger,
  );
  assert.equal(strangerSubmit.status, 403);

  // The client (not the freelancer) cannot submit either.
  const clientSubmit = await request(
    `/milestones/${milestone.data.id}/submissions`,
    { notes: 'clients do not submit their own work' },
    client,
  );
  assert.equal(clientSubmit.status, 403);

  const submission = await request(
    `/milestones/${milestone.data.id}/submissions`,
    { notes: 'Done.' },
    freelancer,
  );
  assert.equal(submission.status, 201);
  const verification = await request(`/submissions/${submission.data.id}/verify`, {}, freelancer);
  assert.equal(verification.status, 201);

  // The freelancer cannot approve their own work.
  const freelancerDecision = await request(
    `/verification-cases/${verification.data.id}/decisions`,
    { decision: 'approve', reason: '' },
    freelancer,
  );
  assert.equal(freelancerDecision.status, 403);

  // A stranger cannot decide either.
  const strangerDecision = await request(
    `/verification-cases/${verification.data.id}/decisions`,
    { decision: 'approve', reason: '' },
    stranger,
  );
  assert.equal(strangerDecision.status, 403);
});

test('a project cannot be created assigning a freelancer with no bid on the job', async () => {
  const client = await signup('NoBid Client', 'nobid-client@example.test');
  const outsider = await signup('NoBid Outsider', 'nobid-outsider@example.test');
  const outsiderState = (await request('/state', undefined, outsider, 'GET')).data;
  const job = await request(
    '/jobs',
    {
      title: 'No-bid job',
      category: 'Software engineering',
      projectType: 'Fixed-scope project',
      description: 'A job with no accepted bid, used to test project-creation validation.',
      deliverables: 'Nothing real.',
      budgetMin: 100,
      budgetMax: 200,
      currency: 'USD',
      timeline: '1 week',
    },
    client,
  );
  assert.equal(job.status, 201);
  const project = await request(
    '/projects',
    { jobId: job.data.id, title: 'Invalid project', freelancerUserId: outsiderState.user.id },
    client,
  );
  assert.equal(project.status, 400);
});

test('disputing a milestone opens a dispute record and moves the milestone to disputed', async () => {
  const client = await signup('Dispute Client', 'dispute-client@example.test');
  const freelancer = await signup('Dispute Freelancer', 'dispute-freelancer@example.test');
  const freelancerState = (await request('/state', undefined, freelancer, 'GET')).data;
  const job = await jobWithBid(client, freelancer);
  const project = await request(
    '/projects',
    { jobId: job.id, title: 'Dispute project', freelancerUserId: freelancerState.user.id },
    client,
  );
  const milestone = await request(
    `/projects/${project.data.id}/milestones`,
    { title: 'Phase 1', description: '', amount: 500, currency: 'USD' },
    client,
  );
  const submission = await request(
    `/milestones/${milestone.data.id}/submissions`,
    { notes: 'Completely unrelated work.' },
    freelancer,
  );
  const verification = await request(`/submissions/${submission.data.id}/verify`, {}, client);
  const decision = await request(
    `/verification-cases/${verification.data.id}/decisions`,
    { decision: 'dispute', reason: 'This does not match what was agreed.' },
    client,
  );
  assert.equal(decision.status, 201);
  assert.equal(decision.data.status, 'disputed');
  const dispute = await store.db
    .prepare("SELECT * FROM disputes WHERE subject_type = 'milestone' AND subject_id = ?")
    .get(milestone.data.id);
  assert.ok(dispute);
  assert.equal(dispute.status, 'open');
});

test('the invoice generator only invoices approved milestones, with an exact deterministic amount', async () => {
  const client = await signup('Invoice Client', 'invoice-client@example.test');
  const freelancer = await signup('Invoice Freelancer', 'invoice-freelancer@example.test');
  const freelancerState = (await request('/state', undefined, freelancer, 'GET')).data;
  const job = await jobWithBid(client, freelancer);
  const project = await request(
    '/projects',
    { jobId: job.id, title: 'Invoice project', freelancerUserId: freelancerState.user.id },
    client,
  );
  const milestone = await request(
    `/projects/${project.data.id}/milestones`,
    { title: 'Phase 1', description: '', amount: 750, currency: 'USD' },
    client,
  );

  // Before approval: the invoice generator must refuse, not invent an amount.
  const tooEarly = await request(
    '/companion/messages',
    { confirm: true, message: 'generate an invoice for this milestone', milestoneId: milestone.data.id },
    client,
  );
  assert.equal(tooEarly.status, 201);
  assert.equal(tooEarly.data.agentId, 'invoice-generator');
  assert.ok(tooEarly.data.response.includes('not yet approved'));
  assert.equal(tooEarly.data.evidence.status, 'planned');

  const deliverable = await request(
    `/milestones/${milestone.data.id}/deliverables`,
    { title: 'Deliverable', description: '', criteria: ['Work is complete'] },
    client,
  );
  const submission = await request(
    `/milestones/${milestone.data.id}/submissions`,
    { notes: 'Work is complete as agreed.' },
    freelancer,
  );
  const verification = await request(`/submissions/${submission.data.id}/verify`, {}, client);
  await request(
    `/verification-cases/${verification.data.id}/decisions`,
    { decision: 'approve', reason: 'Approved.' },
    client,
  );

  const invoice = await request(
    '/companion/messages',
    { confirm: true, message: 'generate an invoice for this milestone', milestoneId: milestone.data.id },
    client,
  );
  assert.equal(invoice.status, 201);
  assert.equal(invoice.data.agentId, 'invoice-generator');
  assert.equal(invoice.data.evidence.method, 'deterministic-calculation');
  assert.equal(invoice.data.evidence.amount, 750);
  assert.equal(invoice.data.evidence.currency, 'USD');
  assert.ok(invoice.data.response.includes('750 USD'));
  assert.ok(/INV-\d{4}-\d{4}/.test(invoice.data.evidence.invoiceNumber));

  // A stranger cannot invoice someone else's milestone.
  const stranger = await signup('Invoice Stranger', 'invoice-stranger@example.test');
  const strangerAttempt = await request(
    '/companion/messages',
    { confirm: true, message: 'generate an invoice for this milestone', milestoneId: milestone.data.id },
    stranger,
  );
  assert.equal(strangerAttempt.status, 403);
  void deliverable;
});

async function approveMilestone(milestoneId, client, freelancer) {
  await request(
    `/milestones/${milestoneId}/deliverables`,
    { title: 'Deliverable', description: '', criteria: ['Work is complete'] },
    client,
  );
  const submission = await request(
    `/milestones/${milestoneId}/submissions`,
    { notes: 'Work is complete as agreed.' },
    freelancer,
  );
  const verification = await request(`/submissions/${submission.data.id}/verify`, {}, client);
  await request(
    `/verification-cases/${verification.data.id}/decisions`,
    { decision: 'approve', reason: 'Approved.' },
    client,
  );
}

test('invoice numbers start at 0001 per issuer and year, and re-invoicing a milestone reuses its number', async () => {
  const client = await signup('Numbering Client', 'numbering-client@example.test');
  const freelancer = await signup('Numbering Freelancer', 'numbering-freelancer@example.test');
  const freelancerState = (await request('/state', undefined, freelancer, 'GET')).data;
  const job = await jobWithBid(client, freelancer);
  const project = await request(
    '/projects',
    { jobId: job.id, title: 'Numbering project', freelancerUserId: freelancerState.user.id },
    client,
  );
  const first = await request(
    `/projects/${project.data.id}/milestones`,
    { title: 'Phase 1', description: '', amount: 400, currency: 'USD' },
    client,
  );
  const second = await request(
    `/projects/${project.data.id}/milestones`,
    { title: 'Phase 2', description: '', amount: 600, currency: 'USD' },
    client,
  );
  await approveMilestone(first.data.id, client, freelancer);
  await approveMilestone(second.data.id, client, freelancer);
  const year = new Date().getFullYear();
  const invoiceFor = (milestoneId, cookie) =>
    request(
      '/companion/messages',
      { confirm: true, message: 'generate an invoice for this milestone', milestoneId },
      cookie,
    );

  const firstInvoice = await invoiceFor(first.data.id, freelancer);
  assert.equal(firstInvoice.status, 201);
  assert.equal(firstInvoice.data.evidence.invoiceNumber, `INV-${year}-0001`);

  // Regenerating the same milestone's invoice — by either party — is the same invoice, never a
  // second number for the same work.
  const again = await invoiceFor(first.data.id, client);
  assert.equal(again.data.evidence.invoiceNumber, `INV-${year}-0001`);

  const secondInvoice = await invoiceFor(second.data.id, freelancer);
  assert.equal(secondInvoice.data.evidence.invoiceNumber, `INV-${year}-0002`);
});

test('an invoice names who it is from and who it is billed to, with no internal tool wording', async () => {
  const client = await signup('Billed Client', 'billed-client@example.test');
  const freelancer = await signup('Issuing Freelancer', 'issuing-freelancer@example.test');
  const freelancerState = (await request('/state', undefined, freelancer, 'GET')).data;
  const job = await jobWithBid(client, freelancer);
  const project = await request(
    '/projects',
    { jobId: job.id, title: 'Parties project', freelancerUserId: freelancerState.user.id },
    client,
  );
  const milestone = await request(
    `/projects/${project.data.id}/milestones`,
    { title: 'Phase 1', description: '', amount: 300, currency: 'USD' },
    client,
  );
  await approveMilestone(milestone.data.id, client, freelancer);
  const invoice = await request(
    '/companion/messages',
    { confirm: true, message: 'generate an invoice for this milestone', milestoneId: milestone.data.id },
    freelancer,
  );
  assert.equal(invoice.status, 201);
  assert.ok(invoice.data.response.includes('From: Issuing Freelancer'), invoice.data.response);
  assert.ok(invoice.data.response.includes('Billed to: Billed Client'), invoice.data.response);
  assert.ok(invoice.data.response.includes('300 USD'));
  assert.ok(!/AI model|this tool/i.test(invoice.data.response), invoice.data.response);
});

async function uploadTextFile(cookie, text, filename = 'evidence.txt') {
  const uploaded = await request(
    '/files',
    { filename, mimeType: 'text/plain', base64Content: Buffer.from(text, 'utf-8').toString('base64') },
    cookie,
  );
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.data));
  return uploaded.data.id;
}
// A minimal valid 1x1 PNG (real signature bytes, per files.mjs's SIGNATURE_CHECKS).
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('Deliverable Verification: an uploaded text file is really inspected, not just labeled', async () => {
  const client = await signup('DelivEvid Client', 'deliv-evid-client@example.test');
  const freelancer = await signup('DelivEvid Freelancer', 'deliv-evid-freelancer@example.test');
  const freelancerState = (await request('/state', undefined, freelancer, 'GET')).data;
  const job = await jobWithBid(client, freelancer);
  const project = await request(
    '/projects',
    { jobId: job.id, title: 'Evidence project', freelancerUserId: freelancerState.user.id },
    client,
  );
  const milestone = await request(
    `/projects/${project.data.id}/milestones`,
    { title: 'Phase 1', description: '', amount: 500, currency: 'USD' },
    client,
  );
  const deliverable = await request(
    `/milestones/${milestone.data.id}/deliverables`,
    { title: 'Export', description: '', criteria: ['Dashboard supports export to CSV'] },
    client,
  );
  assert.equal(deliverable.status, 201);

  const fileId = await uploadTextFile(
    freelancer,
    'Dashboard supports export to CSV exactly as requested, verified working end to end.',
  );
  const submission = await request(
    `/milestones/${milestone.data.id}/submissions`,
    { notes: '', assets: [{ uploadedFileId: fileId, kind: 'proof' }] },
    freelancer,
  );
  assert.equal(submission.status, 201, JSON.stringify(submission.data));

  const verification = await request(`/submissions/${submission.data.id}/verify`, {}, client);
  assert.equal(verification.status, 201, JSON.stringify(verification.data));
  assert.equal(verification.data.assets.length, 1);
  assert.equal(verification.data.assets[0].inspected, true);
  assert.equal(verification.data.assets[0].mimeType, 'text/plain');
  assert.ok(verification.data.assets[0].contentHash, 'a real content hash must be recorded');
  // The deterministic path never claims "satisfied" (no confidence score exists for keyword
  // overlap), but the rationale must now honestly reflect that real file content — not just
  // notes/labels — was evaluated.
  assert.match(verification.data.results[0].rationale, /real content of at least one uploaded text file/);
});

test('Deliverable Verification: a url-only asset is still never fetched, and reports honestly', async () => {
  const client = await signup('DelivUrl Client', 'deliv-url-client@example.test');
  const freelancer = await signup('DelivUrl Freelancer', 'deliv-url-freelancer@example.test');
  const freelancerState = (await request('/state', undefined, freelancer, 'GET')).data;
  const job = await jobWithBid(client, freelancer);
  const project = await request(
    '/projects',
    { jobId: job.id, title: 'URL project', freelancerUserId: freelancerState.user.id },
    client,
  );
  const milestone = await request(
    `/projects/${project.data.id}/milestones`,
    { title: 'Phase 1', description: '', amount: 500, currency: 'USD' },
    client,
  );
  await request(
    `/milestones/${milestone.data.id}/deliverables`,
    { title: 'Export', description: '', criteria: ['Dashboard supports export to CSV'] },
    client,
  );
  const submission = await request(
    `/milestones/${milestone.data.id}/submissions`,
    { notes: '', assets: [{ url: 'https://example.test/proof.png', kind: 'screenshot' }] },
    freelancer,
  );
  assert.equal(submission.status, 201);

  const verification = await request(`/submissions/${submission.data.id}/verify`, {}, client);
  assert.equal(verification.status, 201);
  assert.equal(verification.data.assets[0].inspected, false);
  assert.equal(verification.data.assets[0].contentHash, null);
  assert.match(verification.data.results[0].rationale, /Only submission notes and asset labels/);
});

test('Deliverable Verification: a non-text uploaded file is accepted but honestly reported as not inspected', async () => {
  const client = await signup('DelivPng Client', 'deliv-png-client@example.test');
  const freelancer = await signup('DelivPng Freelancer', 'deliv-png-freelancer@example.test');
  const freelancerState = (await request('/state', undefined, freelancer, 'GET')).data;
  const job = await jobWithBid(client, freelancer);
  const project = await request(
    '/projects',
    { jobId: job.id, title: 'PNG project', freelancerUserId: freelancerState.user.id },
    client,
  );
  const milestone = await request(
    `/projects/${project.data.id}/milestones`,
    { title: 'Phase 1', description: '', amount: 500, currency: 'USD' },
    client,
  );
  await request(
    `/milestones/${milestone.data.id}/deliverables`,
    { title: 'Export', description: '', criteria: ['Dashboard supports export to CSV'] },
    client,
  );
  const uploaded = await request(
    '/files',
    { filename: 'screenshot.png', mimeType: 'image/png', base64Content: PNG_BASE64 },
    freelancer,
  );
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.data));
  const submission = await request(
    `/milestones/${milestone.data.id}/submissions`,
    { notes: '', assets: [{ uploadedFileId: uploaded.data.id, kind: 'screenshot' }] },
    freelancer,
  );
  assert.equal(submission.status, 201);

  const verification = await request(`/submissions/${submission.data.id}/verify`, {}, client);
  assert.equal(verification.status, 201);
  assert.equal(verification.data.assets[0].inspected, false, 'no fabricated image-content analysis');
  assert.equal(verification.data.assets[0].mimeType, 'image/png');
  assert.ok(verification.data.assets[0].contentHash, 'the hash is still recorded even though content was not decoded as text');
});

test('Deliverable Verification: an uploadedFileId the submitter does not own is rejected', async () => {
  const client = await signup('DelivOwn Client', 'deliv-own-client@example.test');
  const freelancer = await signup('DelivOwn Freelancer', 'deliv-own-freelancer@example.test');
  const outsider = await signup('DelivOwn Outsider', 'deliv-own-outsider@example.test');
  const freelancerState = (await request('/state', undefined, freelancer, 'GET')).data;
  const job = await jobWithBid(client, freelancer);
  const project = await request(
    '/projects',
    { jobId: job.id, title: 'Ownership project', freelancerUserId: freelancerState.user.id },
    client,
  );
  const milestone = await request(
    `/projects/${project.data.id}/milestones`,
    { title: 'Phase 1', description: '', amount: 500, currency: 'USD' },
    client,
  );
  const outsiderFileId = await uploadTextFile(outsider, 'Not yours.');
  const submission = await request(
    `/milestones/${milestone.data.id}/submissions`,
    { notes: '', assets: [{ uploadedFileId: outsiderFileId, kind: 'proof' }] },
    freelancer,
  );
  assert.equal(submission.status, 404);
});

test('Deliverable Verification: an asset needs exactly one of url or uploadedFileId', async () => {
  const client = await signup('DelivBoth Client', 'deliv-both-client@example.test');
  const freelancer = await signup('DelivBoth Freelancer', 'deliv-both-freelancer@example.test');
  const freelancerState = (await request('/state', undefined, freelancer, 'GET')).data;
  const job = await jobWithBid(client, freelancer);
  const project = await request(
    '/projects',
    { jobId: job.id, title: 'Both project', freelancerUserId: freelancerState.user.id },
    client,
  );
  const milestone = await request(
    `/projects/${project.data.id}/milestones`,
    { title: 'Phase 1', description: '', amount: 500, currency: 'USD' },
    client,
  );
  const neither = await request(
    `/milestones/${milestone.data.id}/submissions`,
    { notes: '', assets: [{ kind: 'proof' }] },
    freelancer,
  );
  assert.equal(neither.status, 400);
  const fileId = await uploadTextFile(freelancer, 'Some text.');
  const both = await request(
    `/milestones/${milestone.data.id}/submissions`,
    { notes: '', assets: [{ url: 'https://example.test/x', uploadedFileId: fileId, kind: 'proof' }] },
    freelancer,
  );
  assert.equal(both.status, 400);
});

test('re-issuing an existing invoice costs nothing — the charge is for issuing it once', async () => {
  const client = await signup('Recharge Client', 'recharge-client@example.test');
  const freelancer = await signup('Recharge Freelancer', 'recharge-freelancer@example.test');
  const freelancerState = (await request('/state', undefined, freelancer, 'GET')).data;
  const job = await jobWithBid(client, freelancer);
  const project = await request(
    '/projects',
    { jobId: job.id, title: 'Recharge project', freelancerUserId: freelancerState.user.id },
    client,
  );
  const milestone = await request(
    `/projects/${project.data.id}/milestones`,
    { title: 'Phase 1', description: '', amount: 250, currency: 'USD' },
    client,
  );
  await approveMilestone(milestone.data.id, client, freelancer);
  const issue = () =>
    request(
      '/companion/messages',
      { confirm: true, message: 'generate an invoice for this milestone', milestoneId: milestone.data.id },
      freelancer,
    );
  const first = await issue();
  assert.equal(first.data.pointsCharged, 65);
  const again = await issue();
  assert.equal(again.status, 201);
  assert.equal(again.data.pointsCharged, 0);
  assert.equal(again.data.balance, first.data.balance);
  assert.equal(again.data.evidence.invoiceNumber, first.data.evidence.invoiceNumber);
});
