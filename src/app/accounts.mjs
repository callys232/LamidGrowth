import {
  randomUUID,
  randomBytes,
  randomInt,
  createHash,
  createHmac,
  timingSafeEqual,
} from 'node:crypto';
import { z } from 'zod';
import { hashPassword, verifyPassword, seedWorkspace } from '../../server/store.mjs';
import { createMailOutbox, defaultMailer, mailFrontendOrigin } from './mail.mjs';
import { accountAccessEmail } from './emails/accountAccess.mjs';
import { mountDemoAccess } from './demoAccess.mjs';
import { createRateLimiter } from './ratelimit.mjs';
import { welcomeRewardPoints } from './rewards.mjs';
import {
  generateTotpSecret,
  verifyTotp,
  otpauthUrl,
  generateRecoveryCodes,
  hashRecoveryCode,
  encryptSecret,
  decryptSecret,
} from './mfa.mjs';
import { findOrCreateGlobalIdentity, queueOutboundSync } from './groupware/index.mjs';
import { validatePasswordSecurity } from './passwordSecurity.mjs';
import { recordSecurityAlert } from './securityAlerts.mjs';
import { errorDetails } from './errorLog.mjs';

const emailSchema = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((s) => s.toLowerCase());
const passwordSchema = z.string().min(8).max(128);
const digest = (s) => createHash('sha256').update(s).digest('hex');
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const lifetime = 10 * 60_000;
const normalizeIdentity = (email) => {
  let [local, domain] = email.split('@');
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.split('+')[0].replaceAll('.', '');
  return `${local}@${domain}`;
};

export async function mountAccounts(
  app,
  store,
  {
    production,
    session,
    contexts,
    enterpriseMemberLimit,
    mailProvider = defaultMailer(),
    securityKey = process.env.ACCOUNT_SECURITY_KEY,
    publicOrigin = process.env.PUBLIC_ORIGIN || 'http://localhost:3000',
    accountPublicOrigin = process.env.ACCOUNT_PUBLIC_ORIGIN ||
      process.env.FRONTEND_ORIGINS?.split(',')[0]?.trim() ||
      publicOrigin,
    welcomeIpVelocityLimit = 3,
    errorLogger,
    ecosystemAdminEmails = [],
  },
) {
  const { db, transaction, log } = store;
  if (securityKey && !/^[a-f0-9]{64}$/i.test(securityKey))
    throw new Error('ACCOUNT_SECURITY_KEY must be 32 random bytes encoded as 64 hex characters.');
  if (production && !securityKey)
    throw new Error('ACCOUNT_SECURITY_KEY is required in production.');
  if (!securityKey) {
    await db
      .prepare('INSERT INTO account_security_keys VALUES (?, ?) ON CONFLICT (name) DO NOTHING')
      .run('development', randomBytes(32).toString('hex'));
    securityKey = (
      await db.prepare('SELECT value FROM account_security_keys WHERE name = ?').get('development')
    ).value;
  }
  const key = Buffer.from(securityKey, 'hex');
  const sign = (s) => createHmac('sha256', key).update(s).digest('hex');
  const mail = createMailOutbox(store, mailProvider, key, errorLogger);
  const mailWorkerId = `${process.pid}:${randomUUID()}`;
  const origin = new URL(publicOrigin);
  const accountOrigin = mailFrontendOrigin({ origin: accountPublicOrigin, production });
  if (production && (origin.protocol !== 'https:' || origin.username || origin.password))
    throw new Error('PUBLIC_ORIGIN must be an HTTPS origin in production.');
  // Preserve established accounts and balances; never give them a second signup reward.
  await transaction(async () => {
    for (const user of await db
      .prepare(
        'SELECT id, email FROM users WHERE demo = 0 AND id NOT IN (SELECT user_id FROM signup_signals)',
      )
      .all()) {
      await db
        .prepare(
          "INSERT INTO welcome_claims VALUES (?, ?, NULL, NULL, 'legacy', 'Existing balance preserved', ?) ON CONFLICT (user_id) DO NOTHING",
        )
        .run(
          user.id,
          sign(user.email ? `email:${normalizeIdentity(user.email)}` : `legacy:${user.id}`),
          Date.now(),
        );
    }
  });
  const accountLimiter = createRateLimiter(store, {
    namespace: 'auth-account',
    windowMs: 15 * 60_000,
    max: 20,
    key: (req) =>
      sign(
        `login:${String(req.body?.email || '')
          .trim()
          .toLowerCase()
          .slice(0, 254)}`,
      ),
    message: 'Too many attempts for this account. Try again later.',
  });
  app.use(
    ['/api/auth/login', '/api/auth/resend-verification', '/api/auth/request-recovery'],
    accountLimiter,
  );
  // SEC-01: a wrong guess must not need a fresh login to try again (see mfa/verify below, which
  // only consumes the challenge token on success) — so brute-forcing the 6-digit code is capped
  // here instead, per challenge token rather than per account.
  const mfaVerifyLimiter = createRateLimiter(store, {
    namespace: 'auth-mfa-verify',
    windowMs: 15 * 60_000,
    max: 10,
    key: (req) => sign(`mfa-verify:${String(req.body?.challengeToken || '').slice(0, 64)}`),
    message: 'Too many attempts for this challenge. Sign in again to get a new one.',
  });
  app.use('/api/auth/mfa/verify', mfaVerifyLimiter);
  function requireDelivery() {
    if (production && !mail.configured)
      fail('Account email delivery is temporarily unavailable. Please try again later.', 503);
  }
  const demo = mountDemoAccess(app, store, {
    provider: mailProvider,
    key,
    origin: origin.origin,
    production,
    errorLogger,
  });
  function device(req, res) {
    const raw = (req.headers.cookie || '')
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith('lamid_device='))
      ?.slice(13);
    let id;
    if (raw && /^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(raw)) {
      const [candidate, signature] = raw.split('.');
      if (
        timingSafeEqual(
          Buffer.from(signature, 'hex'),
          Buffer.from(sign(`device:${candidate}`), 'hex'),
        )
      )
        id = candidate;
    }
    if (!id) id = randomBytes(32).toString('hex');
    req.deviceCookie = `${id}.${sign(`device:${id}`)}`;
    return sign(`device-id:${id}`);
  }
  async function issue(user, purpose, { cooldown = true } = {}) {
    const recent = await db
      .prepare(
        'SELECT created_at FROM otp_challenges WHERE user_id = ? AND purpose = ? ORDER BY created_at DESC LIMIT 1',
      )
      .get(user.id, purpose);
    if (cooldown && recent && Date.now() - recent.created_at < 60_000)
      fail('Please wait one minute before requesting another email.', 429);
    const id = randomUUID(),
      code = String(randomInt(100000, 1000000)),
      token = randomBytes(32).toString('hex');
    const expires = Date.now() + lifetime;
    await db
      .prepare(
        'UPDATE otp_challenges SET used_at = ? WHERE user_id = ? AND purpose = ? AND used_at IS NULL',
      )
      .run(Date.now(), user.id, purpose);
    await db
      .prepare(
        'UPDATE account_tokens SET used_at = ? WHERE user_id = ? AND kind = ? AND used_at IS NULL',
      )
      .run(Date.now(), user.id, purpose);
    // An older queued email must not arrive after a new challenge was issued.
    await db
      .prepare(
        "UPDATE mail_outbox SET status = 'superseded', payload = '', lease_until = NULL WHERE user_id = ? AND status IN ('pending', 'sending')",
      )
      .run(user.id);
    await db
      .prepare('INSERT INTO otp_challenges VALUES (?, ?, ?, ?, 0, ?, NULL, ?)')
      .run(id, user.id, purpose, sign(`${id}:${code}`), expires, Date.now());
    await db
      .prepare('INSERT INTO account_tokens VALUES (?, ?, ?, ?, ?, NULL, ?)')
      .run(id, user.id, purpose, digest(token), expires, Date.now());
    const path = purpose === 'verification' ? '/verify' : '/reset-password';
    const link = `${accountOrigin.origin}${path}?token=${token}`;
    await mail.enqueue(
      id,
      user.id,
      {
        to: user.email,
        ...accountAccessEmail({ purpose, code, link }),
      },
      expires,
    );
    return {
      challengeId: id,
      ...(production
        ? {}
        : {
            ...(purpose === 'verification'
              ? { verificationToken: token, developmentCode: code }
              : { recoveryToken: token }),
          }),
    };
  }
  async function award(userId) {
    const previous = await db.prepare('SELECT * FROM welcome_claims WHERE user_id = ?').get(userId);
    if (previous) return { status: previous.status, points: 0 };
    const signals = await db.prepare('SELECT * FROM signup_signals WHERE user_id = ?').get(userId);
    if (!signals) return { status: 'legacy', points: 0 };
    // Eligibility is shared across accounts; locking an OTP alone cannot protect it.
    // Fixed lock order prevents IP/device cross-account deadlocks.
    for (const key of [
      `welcome:ip:${signals.ip_hash}`,
      `welcome:device:${signals.device_hash}`,
      `welcome:email:${signals.email_hash}`,
    ].sort())
      await db.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get(key);
    const duplicate = await db
      .prepare(
        "SELECT 1 FROM welcome_claims WHERE email_hash = ? OR (device_hash = ? AND status = 'granted')",
      )
      .get(signals.email_hash, signals.device_hash);
    // Email identity collisions cannot insert a second unique claim. Keep a non-PII decision in the audit.
    if (
      duplicate &&
      (await db
        .prepare('SELECT 1 FROM welcome_claims WHERE email_hash = ?')
        .get(signals.email_hash))
    )
      return { status: 'ineligible', points: 0 };
    const count = (
      await db
        .prepare(
          "SELECT COUNT(*) AS n FROM welcome_claims WHERE ip_hash = ? AND status = 'granted' AND created_at > ?",
        )
        .get(signals.ip_hash, Date.now() - 86400000)
    ).n;
    const status = duplicate
      ? 'ineligible'
      : count >= welcomeIpVelocityLimit
        ? 'review'
        : 'granted';
    // ON CONFLICT DO NOTHING, not a plain INSERT: a concurrent verification of the same account via
    // the other valid claim path (a token link and an OTP code both work for one challenge) can
    // race past the `previous` check above before either commits. welcome_claims.user_id is a
    // PRIMARY KEY, so without this the loser's plain INSERT would throw a raw unique_violation —
    // and inside a transaction, Postgres aborts the whole transaction on any statement error, so a
    // try/catch here couldn't recover it anyway. DO NOTHING keeps the loser's statement error-free;
    // it then reads back the winner's already-committed outcome instead of double-crediting.
    const inserted = await db
      .prepare(
        'INSERT INTO welcome_claims VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id) DO NOTHING RETURNING *',
      )
      .get(
        userId,
        signals.email_hash,
        signals.device_hash,
        signals.ip_hash,
        status,
        duplicate
          ? 'Device already claimed'
          : count >= welcomeIpVelocityLimit
            ? 'Shared network velocity review'
            : 'Verified first claim',
        Date.now(),
      );
    if (!inserted)
      return {
        status: (
          await db.prepare('SELECT status FROM welcome_claims WHERE user_id = ?').get(userId)
        ).status,
        points: 0,
      };
    if (status === 'granted') await credit(userId);
    return { status, points: status === 'granted' ? welcomeRewardPoints : 0 };
  }
  async function credit(userId) {
    const workspace = await db.prepare('SELECT id FROM workspaces WHERE user_id = ?').get(userId);
    await db
      .prepare('UPDATE users SET points_balance = points_balance + ? WHERE id = ?')
      .run(welcomeRewardPoints, userId);
    await db
      .prepare('INSERT INTO points_ledger VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(
        randomUUID(),
        userId,
        workspace?.id || null,
        welcomeRewardPoints,
        'welcome_bonus',
        userId,
        Date.now(),
      );
  }
  async function finish(token, purpose) {
    // The claim itself is the atomic UPDATE (guarded by used_at IS NULL, RETURNING the row only
    // when this call is the one that flipped it) — not a preceding SELECT. Two concurrent requests
    // for the same still-valid token would otherwise both pass a plain SELECT check before either
    // commits its UPDATE, both consuming the token and both triggering whatever it grants (e.g. the
    // welcome bonus) twice.
    const row = await db
      .prepare(
        'UPDATE account_tokens SET used_at = ? WHERE token_hash = ? AND kind = ? AND used_at IS NULL AND expires_at > ? RETURNING *',
      )
      .get(Date.now(), digest(token), purpose, Date.now());
    if (
      !row ||
      !(await db
        .prepare('SELECT 1 FROM users WHERE id = ? AND disabled_at IS NULL')
        .get(row.user_id))
    )
      return null;
    await db
      .prepare('UPDATE otp_challenges SET used_at = ? WHERE user_id = ? AND purpose = ?')
      .run(Date.now(), row.user_id, purpose);
    return row;
  }
  // Shared user identity mapping for Groupware integration (Rule 03 & Rule 07). Each call opens its
  // own transaction and may contact Groupware over the network, so this must run after signup has
  // committed, never inside its transaction. A failure here is logged and never affects the account.
  async function shareNewIdentity({ user, workspace, email, name, context }) {
    try {
      await findOrCreateGlobalIdentity(store, {
        email,
        lamidOneUserId: user,
        registrationSource: 'lamid_one',
        isClient: false,
        metadata: { name, context, workspaceId: workspace },
      });
      await queueOutboundSync(store, {
        eventId: `evt_reg_${randomUUID().replaceAll('-', '')}`,
        entityType: 'user',
        entityId: user,
        action: 'create',
        payload: {
          lamidOneUserId: user,
          email,
          name,
          context,
          isClient: false,
          registrationSource: 'lamid_one',
        },
      });
    } catch (error) {
      errorLogger?.('groupware_identity_init_error', { error: errorDetails(error) });
    }
  }
  app.post('/api/auth/signup', async (req, res) => {
    requireDelivery();
    const input = z
      .object({
        name: z.string().trim().min(1).max(100),
        email: emailSchema,
        password: passwordSchema,
        context: contexts,
      })
      .strict()
      .parse(req.body);
    await validatePasswordSecurity(input.password);
    if (ecosystemAdminEmails.some((email) => email.toLowerCase() === input.email))
      return res
        .status(409)
        .json({ error: 'Unable to create this account. Contact support for account access.' });
    const password = await hashPassword(input.password),
      user = randomUUID(),
      workspace = randomUUID();
    const deviceHash = device(req, res);
    let challenge;
    try {
      challenge = await transaction(async () => {
        await db
          .prepare(
            'INSERT INTO users (id,email,password,name,demo,created_at,verified_at,disabled_at,points_balance) VALUES (?,?,?,?,0,?,NULL,NULL,0)',
          )
          .run(user, input.email, password, input.name, new Date().toISOString());
        await db.prepare('INSERT INTO user_guide_onboarding (user_id) VALUES (?)').run(user);
        // AU-03 fix: `context` is a self-described audience label used only for onboarding/UX
        // tailoring — it must never itself confer a paid/verified entitlement tier. Every new
        // workspace starts at the lowest tier regardless of which audience the signer-upper
        // picked; tier can only change through the authorized admin grant below (or, once wired,
        // a real billing/subscription event) — never from a client-supplied signup field.
        await db
          .prepare(
            'INSERT INTO workspaces (id,user_id,name,context,tier,member_limit) VALUES (?,?,?,?,?,?)',
          )
          .run(
            workspace,
            user,
            `${input.name.split(' ')[0]}'s workspace`,
            input.context,
            'individual',
            1,
          );
        await db
          .prepare('INSERT INTO workspace_members VALUES (?,?,?,?,?)')
          .run(workspace, user, 'owner', 'active', Date.now());
        await db
          .prepare('INSERT INTO signup_signals VALUES (?,?,?,?,?)')
          .run(
            user,
            sign(`email:${normalizeIdentity(input.email)}`),
            deviceHash,
            sign(`ip:${req.ip}`),
            Date.now(),
          );
        await log(
          workspace,
          input.name,
          'Workspace created',
          workspace,
          `Starting context: ${input.context}`,
        );
        return issue({ id: user, email: input.email }, 'verification', { cooldown: false });
      });
    } catch (error) {
      // Postgres's unique_violation SQLSTATE (23505) — covers the users.email UNIQUE constraint.
      if (error.code === '23505')
        return res
          .status(409)
          .json({ error: 'Unable to create this account. Try signing in instead.' });
      throw error;
    }
    await session(res, user, workspace);
    res.cookie('lamid_device', req.deviceCookie, {
      httpOnly: true,
      secure: production,
      sameSite: production ? 'none' : 'lax',
      path: '/',
      maxAge: 365 * 86400000,
    });
    res.status(201).json({ ok: true, verificationRequired: true, ...challenge });
    // Not awaited: the visitor should not wait on a third-party system to get their account.
    void shareNewIdentity({
      user,
      workspace,
      email: input.email,
      name: input.name,
      context: input.context,
    });
  });
  app.post('/api/auth/resend-verification', async (req, res) => {
    requireDelivery();
    const { email } = z.object({ email: emailSchema }).strict().parse(req.body);
    const user = await db
      .prepare('SELECT * FROM users WHERE email = ? AND demo = 0 AND disabled_at IS NULL')
      .get(email);
    const challenge =
      user && !user.verified_at
        ? await transaction(() => issue(user, 'verification'))
        : { challengeId: randomUUID() };
    res.json({ ok: true, ...challenge });
  });
  app.post('/api/auth/verify', async (req, res) => {
    const input = z
      .union([
        z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
        z.object({ challengeId: z.string().uuid(), code: z.string().regex(/^\d{6}$/) }).strict(),
      ])
      .parse(req.body);
    const result = await transaction(async () => {
      let userId;
      if ('token' in input) userId = (await finish(input.token, 'verification'))?.user_id;
      else {
        // FOR UPDATE locks this row for the rest of the enclosing transaction: a second concurrent
        // request for the same challenge blocks here until the first commits, then re-reads the
        // row fresh — if the first request already consumed it, used_at IS NULL no longer holds
        // and this correctly finds no row, instead of both requests racing past a plain SELECT and
        // both consuming the same code.
        const row = await db
          .prepare(
            "SELECT * FROM otp_challenges WHERE id = ? AND purpose = 'verification' AND used_at IS NULL AND expires_at > ? AND attempts < 5 FOR UPDATE",
          )
          .get(input.challengeId, Date.now());
        if (row) {
          await db
            .prepare('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?')
            .run(row.id);
          if (
            timingSafeEqual(
              Buffer.from(row.code_hash, 'hex'),
              Buffer.from(sign(`${row.id}:${input.code}`), 'hex'),
            ) &&
            (await db
              .prepare('SELECT 1 FROM users WHERE id = ? AND disabled_at IS NULL')
              .get(row.user_id))
          ) {
            userId = row.user_id;
            await db
              .prepare(
                "UPDATE otp_challenges SET used_at = ? WHERE user_id = ? AND purpose = 'verification'",
              )
              .run(Date.now(), userId);
            await db
              .prepare(
                "UPDATE account_tokens SET used_at = ? WHERE user_id = ? AND kind = 'verification'",
              )
              .run(Date.now(), userId);
          }
        }
      }
      if (!userId) return null; // Commit failed-attempt counts rather than rolling them back.
      await db
        .prepare('UPDATE users SET verified_at = COALESCE(verified_at, ?) WHERE id = ?')
        .run(Date.now(), userId);
      const verifiedUser = await db.prepare('SELECT email FROM users WHERE id = ?').get(userId);
      const converted = await db
        .prepare(
          'UPDATE demo_registrations SET converted_at = COALESCE(converted_at, ?) WHERE email = ? RETURNING id',
        )
        .get(Date.now(), verifiedUser.email);
      if (converted)
        await db
          .prepare(
            "UPDATE demo_mail_outbox SET status = 'cancelled', payload = '', lease_until = NULL WHERE id = ? AND status IN ('pending', 'sending')",
          )
          .run(`demo-followup:${converted.id}`);
      return award(userId);
    });
    if (!result)
      return res.status(400).json({
        error:
          'This verification code or link is invalid, expired, or has reached its attempt limit.',
      });
    res.json({ ok: true, welcomeReward: result });
  });
  app.post('/api/auth/request-recovery', async (req, res) => {
    requireDelivery();
    const { email } = z.object({ email: emailSchema }).strict().parse(req.body);
    const user = await db
      .prepare('SELECT * FROM users WHERE email = ? AND demo = 0 AND disabled_at IS NULL')
      .get(email);
    const challenge = user ? await transaction(() => issue(user, 'recovery')) : {};
    res.json({ ok: true, ...(production ? {} : challenge) });
  });
  app.post('/api/auth/reset-password', async (req, res) => {
    const input = z
      .object({ token: z.string().regex(/^[a-f0-9]{64}$/), password: passwordSchema })
      .strict()
      .parse(req.body);
    await validatePasswordSecurity(input.password);
    const password = await hashPassword(input.password);
    const success = await transaction(async () => {
      const row = await finish(input.token, 'recovery');
      if (!row) return false;
      await db
        .prepare(
          'UPDATE users SET password = ?, verified_at = COALESCE(verified_at, ?), failed_login_attempts = 0, locked_until = NULL WHERE id = ?',
        )
        .run(password, Date.now(), row.user_id);
      await db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.user_id);
      await award(row.user_id);
      return true;
    });
    if (!success)
      return res.status(400).json({ error: 'This recovery link is invalid or expired.' });
    res.json({ ok: true });
  });
  app.post('/api/auth/login', async (req, res) => {
    const input = z
      .object({ email: emailSchema, password: z.string().min(1).max(128) })
      .strict()
      .parse(req.body);
    const user = await db
      .prepare('SELECT * FROM users WHERE email = ? AND demo = 0')
      .get(input.email);

    // Progressive lockout check: reject if locked
    if (user?.locked_until && Number(user.locked_until) > Date.now()) {
      const minutesLeft = Math.ceil((Number(user.locked_until) - Date.now()) / 60_000);
      return res.status(423).json({
        error: `Account is temporarily locked due to repeated failed login attempts. Please try again in ${minutesLeft} minute(s) or reset your password.`,
      });
    }

    const valid = await verifyPassword(
      input.password,
      user?.password || `${'00'.repeat(16)}:${'00'.repeat(64)}`,
    );
    if (!user || !valid || user.disabled_at) {
      if (user && !user.disabled_at) {
        const attempts = (Number(user.failed_login_attempts) || 0) + 1;
        const lockedUntil = attempts >= 5 ? Date.now() + 15 * 60_000 : null;
        await db
          .prepare('UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?')
          .run(attempts, lockedUntil, user.id);
        if (lockedUntil) {
          await recordSecurityAlert(store, {
            userId: user.id,
            alertType: 'account_locked',
            severity: 'warning',
            details: 'Account temporarily locked for 15 minutes after 5 consecutive failed login attempts.',
            ipAddress: req.ip,
            errorLogger,
          });
        }
      }
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }

    // Reset failed login count and lockout on successful authentication
    if (user.failed_login_attempts > 0 || user.locked_until) {
      await db
        .prepare('UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?')
        .run(user.id);
    }
    // SEC-01: a confirmed MFA enrollment gates session issuance behind a second factor — the
    // password alone only unlocks a short-lived step-up challenge, not the session itself.
    const mfa = await db
      .prepare('SELECT confirmed_at FROM mfa_secrets WHERE user_id = ?')
      .get(user.id);
    if (mfa?.confirmed_at) {
      const challengeToken = randomBytes(32).toString('hex');
      await db
        .prepare('INSERT INTO account_tokens VALUES (?, ?, ?, ?, ?, NULL, ?)')
        .run(
          randomUUID(),
          user.id,
          'mfa_step_up',
          digest(challengeToken),
          Date.now() + 5 * 60_000,
          Date.now(),
        );
      return res.json({ ok: true, mfaRequired: true, challengeToken });
    }
    const workspace = await db.prepare('SELECT id FROM workspaces WHERE user_id = ?').get(user.id);
    await session(res, user.id, workspace?.id || null);
    res.json({ ok: true, verificationRequired: !user.verified_at });
  });
  async function consumeRecoveryCode(userId, code) {
    const hash = hashRecoveryCode(code);
    const row = await db
      .prepare(
        'UPDATE mfa_recovery_codes SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL RETURNING id',
      )
      .run(Date.now(), userId, hash);
    return row.changes > 0;
  }
  app.post('/api/auth/mfa/verify', async (req, res) => {
    const input = z
      .object({
        challengeToken: z.string().regex(/^[a-f0-9]{64}$/),
        code: z.string().min(6).max(64),
      })
      .strict()
      .parse(req.body);
    const tokenHash = digest(input.challengeToken);
    // A wrong code must not burn the one-time challenge — otherwise a single mistyped digit
    // forces the user back through email+password to try again. The token is only consumed
    // below, once the code is confirmed correct (rate-limited separately, see mfaVerifyLimiter).
    const pending = await db
      .prepare(
        `SELECT account_tokens.user_id FROM account_tokens JOIN users ON users.id = account_tokens.user_id
         WHERE token_hash = ? AND kind = 'mfa_step_up' AND used_at IS NULL AND expires_at > ? AND users.disabled_at IS NULL`,
      )
      .get(tokenHash, Date.now());
    if (!pending)
      return res.status(400).json({
        error: 'This verification challenge is invalid or expired. Please sign in again.',
      });
    const secretRow = await db
      .prepare('SELECT secret_encrypted FROM mfa_secrets WHERE user_id = ?')
      .get(pending.user_id);
    const totpOk =
      secretRow && verifyTotp(decryptSecret(key, secretRow.secret_encrypted), input.code);
    const ok = totpOk || (secretRow && (await consumeRecoveryCode(pending.user_id, input.code)));
    if (!ok) return res.status(401).json({ error: 'Invalid authentication code.' });
    const claimed = await db
      .prepare(
        "UPDATE account_tokens SET used_at = ? WHERE token_hash = ? AND kind = 'mfa_step_up' AND used_at IS NULL",
      )
      .run(Date.now(), tokenHash);
    if (claimed.changes === 0)
      return res.status(400).json({ error: 'This verification challenge has already been used.' });
    const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(pending.user_id);
    const workspace = await db.prepare('SELECT id FROM workspaces WHERE user_id = ?').get(user.id);
    await session(res, user.id, workspace?.id || null);
    res.json({ ok: true, verificationRequired: !user.verified_at });
  });
  app.post('/api/auth/demo', async (_req, res) => {
    if (production)
      return res.status(403).json({ error: 'Sample accounts are unavailable on this deployment.' });
    const user = randomUUID(),
      workspace = randomUUID();
    await transaction(async () => {
      await db
        .prepare(
          'INSERT INTO users (id,email,password,name,demo,created_at,verified_at,disabled_at,points_balance) VALUES (?,NULL,NULL,?,1,?,?,NULL,100)',
        )
        .run(user, 'Alex Morgan', new Date().toISOString(), Date.now());
      await db
        .prepare(
          'INSERT INTO workspaces (id,user_id,name,context,tier,member_limit) VALUES (?,?,?,?,?,?)',
        )
        .run(workspace, user, 'The next chapter', 'Founder', 'individual', 1);
      await db
        .prepare('INSERT INTO workspace_members VALUES (?,?,?,?,?)')
        .run(workspace, user, 'owner', 'active', Date.now());
      await seedWorkspace(store, workspace, 'Alex Morgan');
    });
    await session(res, user, workspace);
    res.status(201).json({ ok: true });
  });

  // SEC-01: exposed so app.mjs's authenticated routes (mounted after the session middleware,
  // which this module's own routes run before — see AU-03's tier-route fix for why that ordering
  // matters) can offer enrollment/confirmation/disable/step-up without re-deriving the account
  // security key or duplicating the encryption details.
  const mfa = {
    async status(userId) {
      const row = await db
        .prepare('SELECT confirmed_at FROM mfa_secrets WHERE user_id = ?')
        .get(userId);
      return { enabled: Boolean(row?.confirmed_at) };
    },
    async enroll(userId, email) {
      const secret = generateTotpSecret();
      const enrolled = await db
        .prepare(
          `INSERT INTO mfa_secrets (user_id, secret_encrypted, confirmed_at, created_at) VALUES (?, ?, NULL, ?)
           ON CONFLICT (user_id) DO UPDATE SET secret_encrypted = EXCLUDED.secret_encrypted, confirmed_at = NULL, created_at = EXCLUDED.created_at
           WHERE mfa_secrets.confirmed_at IS NULL RETURNING user_id`,
        )
        .get(userId, encryptSecret(key, secret), Date.now());
      if (!enrolled)
        throw Object.assign(
          new Error('Authentication is already enabled. Disable it before replacing it.'),
          { status: 409 },
        );
      return { secret, otpauthUrl: otpauthUrl(secret, email) };
    },
    async confirm(userId, code) {
      const row = await db
        .prepare('SELECT secret_encrypted, confirmed_at FROM mfa_secrets WHERE user_id = ?')
        .get(userId);
      if (!row || row.confirmed_at) return null;
      if (!verifyTotp(decryptSecret(key, row.secret_encrypted), code)) return null;
      const codes = generateRecoveryCodes();
      await transaction(async () => {
        await db
          .prepare('UPDATE mfa_secrets SET confirmed_at = ? WHERE user_id = ?')
          .run(Date.now(), userId);
        for (const plainCode of codes)
          await db
            .prepare('INSERT INTO mfa_recovery_codes VALUES (?, ?, ?, NULL, ?)')
            .run(randomUUID(), userId, hashRecoveryCode(plainCode), Date.now());
      });
      return { recoveryCodes: codes };
    },
    async disable(userId) {
      await transaction(async () => {
        await db.prepare('DELETE FROM mfa_recovery_codes WHERE user_id = ?').run(userId);
        await db.prepare('DELETE FROM mfa_secrets WHERE user_id = ?').run(userId);
      });
    },
    // Used to gate high-risk admin actions (account deletion, tier grants) behind a second
    // factor when the acting admin has one enrolled — returns true (no step-up required) for an
    // admin who has never enrolled, so rollout is progressive rather than a hard lockout.
    async verifyStepUp(userId, code) {
      const row = await db
        .prepare('SELECT secret_encrypted, confirmed_at FROM mfa_secrets WHERE user_id = ?')
        .get(userId);
      if (!row?.confirmed_at) return true;
      if (!code) return false;
      if (verifyTotp(decryptSecret(key, row.secret_encrypted), code)) return true;
      return consumeRecoveryCode(userId, code);
    },
  };

  return {
    resendDemoWelcome: demo.resendWelcome,
    mail: {
      configured: mail.configured,
      async tick() {
        await db
          .prepare(
            'INSERT INTO mail_worker_health (worker_id, started_at) VALUES (?, ?) ON CONFLICT (worker_id) DO UPDATE SET started_at = EXCLUDED.started_at',
          )
          .run(mailWorkerId, Date.now());
        try {
          await mail.tick();
          await demo.mail.tick();
          await db
            .prepare('UPDATE mail_worker_health SET completed_at = ? WHERE worker_id = ?')
            .run(Date.now(), mailWorkerId);
        } catch (error) {
          await db
            .prepare('UPDATE mail_worker_health SET failed_at = ? WHERE worker_id = ?')
            .run(Date.now(), mailWorkerId)
            .catch(() => {});
          throw error;
        }
      },
    },
    credit,
    mfa,
  };
}
