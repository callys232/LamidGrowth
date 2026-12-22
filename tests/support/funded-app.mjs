import express from 'express';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/app/app.mjs';

/** Commercial/domain fixtures start with a funded wallet independently of signup incentives.
 * Real onboarding/reward eligibility is tested without this helper in launch-hardening.test.mjs.
 * This helper is never imported by the application or the browser test server.
 */
export async function createFundedTestApp(options = {}) {
  const instance = await createApp({
    securityKey: 'ac'.repeat(32),
    publicOrigin: 'https://test.example',
    mailProvider: null,
    ...options,
  });
  // Some test files pass their own enterpriseMemberLimit (e.g. enterprise.test.mjs uses 2, to
  // make the cap cheap to exercise) — the fixture must honor that instead of a fixed number, or
  // it would silently defeat exactly the seat-cap test it's meant to stay out of the way of.
  const enterpriseMemberLimit = options.enterpriseMemberLimit ?? 200;
  const app = express();
  app.use((req, res, next) => {
    const json = res.json.bind(res);
    // Not awaited by the route handler that calls it (res.json(result) is fire-and-forget from
    // its point of view) — but the actual response bytes are only written once this async
    // function's own control flow reaches `json(body)`, so the funding write still always
    // completes before the client sees the 201. The explicit .catch prevents an unhandled
    // rejection if the funding write itself ever fails.
    res.json = (body) => {
      const send = async () => {
        // /auth/signup and /auth/demo both return 201 on account creation. Domain/behavior tests
        // fund AND enterprise-tier the new workspace here so they keep testing what they're meant
        // to test — tool behavior — rather than incidentally tripping the real entitlement gate
        // (src/app/entitlements.mjs) added after this fixture was written. A dedicated test
        // explicitly downgrades tier back to 'individual' to exercise that gate for real.
        if (
          (req.path === '/api/auth/signup' || req.path === '/api/auth/demo') &&
          res.statusCode === 201
        ) {
          const email =
            req.path === '/api/auth/signup' ? req.body.email.trim().toLowerCase() : null;
          const user = email
            ? await instance.store.db.prepare('SELECT id FROM users WHERE email = ?').get(email)
            : await instance.store.db
                .prepare('SELECT id FROM users WHERE demo = 1 ORDER BY created_at DESC LIMIT 1')
                .get();
          const membership = await instance.store.db
            .prepare(
              "SELECT workspace_id FROM workspace_members WHERE user_id = ? AND role = 'owner' ORDER BY created_at DESC LIMIT 1",
            )
            .get(user.id);
          await instance.store.transaction(async () => {
            await instance.store.db
              .prepare('UPDATE users SET points_balance = 100000 WHERE id = ?')
              .run(user.id);
            await instance.store.db
              .prepare(
                "INSERT INTO points_ledger VALUES (?, ?, NULL, 100000, 'test_fixture_funding', NULL, ?)",
              )
              .run(randomUUID(), user.id, Date.now());
            await instance.store.db
              .prepare(
                "INSERT INTO welcome_claims VALUES (?, ?, NULL, NULL, 'legacy', 'Explicitly funded domain-test fixture', ?)",
              )
              .run(user.id, `test:${user.id}`, Date.now());
            // AU-03 (src/app/accounts.mjs): signup no longer sets member_limit from audience
            // context either — every workspace starts at member_limit=1 regardless of tier. This
            // fixture bypasses that gate too, the same way it already bypasses the tier gate,
            // using whatever enterpriseMemberLimit this app instance was actually configured
            // with (see above) — the same figure a real admin-granted enterprise tier (AU-03's
            // /api/admin/workspaces/:id/tier) would set.
            if (membership)
              await instance.store.db
                .prepare("UPDATE workspaces SET tier = 'enterprise', member_limit = ? WHERE id = ?")
                .run(enterpriseMemberLimit, membership.workspace_id);
            // Ecosystem admin needs a verified email (app.mjs), which a real admin has. Accounts
            // for the configured admin addresses are verified here so domain tests can exercise
            // admin routes; tests/admin-squatting.test.mjs checks the unverified case directly.
            if (email && (options.ecosystemAdminEmails ?? []).includes(email))
              await instance.store.db
                .prepare('UPDATE users SET verified_at = COALESCE(verified_at, ?) WHERE id = ?')
                .run(Date.now(), user.id);
          });
        }
        return json(body);
      };
      return send().catch((error) => {
        console.error('Test fixture funding failed:', error);
        return json(body);
      });
    };
    next();
  });
  app.use(instance.app);
  return { ...instance, app };
}
