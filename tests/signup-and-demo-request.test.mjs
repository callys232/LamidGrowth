import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app/app.mjs';

// These drive the real HTTP routes of the full app. Both bugs they cover broke every visitor while
// tests of the individual modules passed.
const skip = !process.env.TEST_DATABASE_URL && 'TEST_DATABASE_URL is required.';

async function startApp(t) {
  const logs = [];
  const { app, store } = await createApp({
    filename: ':memory:',
    aiProvider: null,
    mailProvider: { send: async () => ({ provider: 'test', messageId: 'test' }) },
    errorLogger: (event, fields) => logs.push({ event, ...fields }),
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await store.db.close();
  });
  const post = (path, body) =>
    fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  return { store, logs, post };
}
const account = {
  name: 'Ada Example',
  email: 'ada@example.test',
  password: 'Zq8vLm2xTr1-ada',
  context: 'Professional',
};

test('signup creates an account and then shares its identity', { skip }, async (t) => {
  const { store, logs, post } = await startApp(t);
  const response = await post('/api/auth/signup', account);
  assert.equal(response.status, 201, await response.clone().text());
  assert.equal((await response.json()).verificationRequired, true);
  assert.match(response.headers.get('set-cookie'), /lamid_session=/);

  let event;
  for (let i = 0; i < 100 && event?.status !== 'completed'; i++) {
    event = await store.db
      .prepare("SELECT status FROM groupware_sync_events WHERE entity_type = 'user'")
      .get();
    if (event?.status !== 'completed') await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(event?.status, 'completed');
  assert.deepEqual(logs, []);
  assert.equal((await post('/api/auth/signup', account)).status, 409);
});

test('signup still succeeds when identity sharing fails', { skip }, async (t) => {
  const { store, logs, post } = await startApp(t);
  await store.db.prepare('DROP TABLE global_user_identities').run();
  assert.equal((await post('/api/auth/signup', account)).status, 201);
  for (let i = 0; i < 100 && !logs.length; i++)
    await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(logs[0]?.event, 'groupware_identity_init_error');
});

test(
  'every tier on the demo form is accepted, and an organization size is not',
  { skip },
  async (t) => {
    const { store, post } = await startApp(t);
    const request = (tier) =>
      post('/api/demo/register', {
        name: 'Ada',
        email: `${tier}@example.test`,
        tier,
        followup: false,
      });
    for (const tier of ['individual', 'team', 'enterprise']) {
      // One registration per network address is allowed; clear it so each tier is tried.
      await store.db.prepare('DELETE FROM demo_ip_claims').run();
      const response = await request(tier);
      assert.equal(response.status, 202, `${tier}: ${await response.text()}`);
    }
    assert.equal((await request('11-50')).status, 400);
  },
);
