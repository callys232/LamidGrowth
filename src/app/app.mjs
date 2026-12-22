import express from 'express';
import { mountDashboardBriefing } from './dashboardBriefing.mjs';
import { createReadinessCheck } from './readiness.mjs';
import { mountAccounts } from './accounts.mjs';
import { mountPublicSupport } from './support.mjs';
import { mountPublicCompanion } from './companionTasks.mjs';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { z } from 'zod';
import {
  actionSchema,
  objectiveSchema,
  reviewSchema,
  workspaceContextSchema,
} from '../contracts/workspace.mjs';
import { openStore, verifyPassword } from '../../server/store.mjs';
import { databaseFailureResponse } from '../../server/databaseErrors.mjs';
import { isVerifiedEcosystemAdmin, permissionsFor, requirePermission } from './policy.mjs';
import { mountDemoAdmin } from './demoAccess.mjs';
import { mountResendWebhook } from './mailDelivery.mjs';
import { mountMailOperations } from './mailOperations.mjs';
import { defaultMailer } from './mail.mjs';
import { mountContact } from './contact.mjs';
import { mountUserGuideOnboarding } from './onboarding.mjs';
import { createWorkflowRuntime, mountWorkflows } from './workflows.mjs';
import { mountKnowledge } from './knowledge.mjs';
import { mountAI, defaultAiProvider, reviewSchema as aiReviewSchema } from './ai.mjs';
import { createAgentRuntime, mountAgents, agentManifests } from './agents.mjs';
import { mountModelRegistry } from './models.mjs';
import { mountProjects } from './projects.mjs';
import { mountAccountServices } from './accountServices.mjs';
import { mountTasks } from './tasks.mjs';
import { mountGoals } from './goals.mjs';
import { mountGoalNavigator } from './goalNavigator.mjs';
import { createOrchestrator, mountOrchestrator } from './orchestrator.mjs';
import { mountGrowth } from './growth.mjs';
import { mountConnectors, mountConnectorWebhook } from './connectors.mjs';
import { mountGroupwareIntegration, mountGroupwareWebhook } from './groupware/index.mjs';
import { mountNativeConnectors } from './nativeConnectors.mjs';
import { mountReturnState } from './returnState.mjs';
import { mountSignals } from './signals.mjs';
import { mountFiles } from './files.mjs';
import { mountKyc, mountKycWebhook, genericKycProvider } from './kyc.mjs';
import { mountCreationStudio } from './creationStudio.mjs';
import { mountExpertWatches } from './expertWatches.mjs';
import { mountIntelligence, markResultsStale } from './intelligence.mjs';
import { mountRecommendations, invalidateRecommendations } from './recommendations.mjs';
import { mountOutcomeAttribution } from './outcomeAttribution.mjs';
import { mountExpertContextPackage } from './expertContextPackage.mjs';
import { mountContextTransfer } from './contextTransfer.mjs';
import {
  mountPayments,
  mountPaystackWebhook,
  mountPointsPurchase,
  paystackProvider,
  cryptoUsdtProvider,
  settlementAmount,
} from './payments.mjs';
import { mountDocuments } from './documents.mjs';
import { mountFx } from './fx.mjs';
import { mountConcierge } from './concierge.mjs';
import { mountBilling } from './billing.mjs';
import { mountFinance } from './finance.mjs';
import { mountPaymentOperations } from './paymentOperations.mjs';
import { mountPeople } from './people.mjs';
import { mountEngines, mountPublicEngines, engineCountByHomeEngine } from './engines.mjs';
import { mountCapabilityRuns, mountTraceability } from './capabilities.mjs';
import { mountDelivery } from './delivery.mjs';
import { mountPlans, mountPublicPlans } from './plans.mjs';
import { mountPricing, mountPublicPricing } from './pricing.mjs';
import { mountReputation } from './reputation.mjs';
import { mountScoping, isRegulatedContent } from './scoping.mjs';
import { mountBooking } from './booking.mjs';
import { mountExpertTeams } from './expertTeams.mjs';
import { mountHandoff } from './handoff.mjs';
import { mountOutcomes } from './outcomes.mjs';
import { mountLearning } from './learning.mjs';
import { mountTalent } from './talent.mjs';
import { mountInvitations } from './invitations.mjs';
import { createRateLimiter } from './ratelimit.mjs';
import { mountMessaging } from './messaging.mjs';
import { mountEstimator } from './estimator.mjs';
import { JOB_CATEGORIES, PROJECT_TYPES } from './jobTaxonomy.mjs';
import { wordSet, scoreBid } from './text.mjs';
import { errorDetails } from './errorLog.mjs';
import { suggestGoalPathway } from './goalPathways.mjs';
import { scopedProvider } from './aiPolicy.mjs';
import { readAIRules, enforceFeature } from './aiRules.mjs';
import { mountWorkspaceState } from './workspaceState.mjs';

const text = z.string().trim().min(1).max(500);
const longText = z.string().trim().max(5000).default('');
const jobCategories = z.enum(JOB_CATEGORIES);
const projectTypes = z.enum(PROJECT_TYPES);
const currency = z.string().regex(/^[A-Z]{3}$/);
const jobPostSchema = z
  .object({
    title: text,
    category: jobCategories,
    projectType: projectTypes,
    description: z.string().trim().min(20).max(10000),
    deliverables: z.string().trim().min(1).max(5000),
    budgetMin: z.number().int().nonnegative().max(100000000),
    budgetMax: z.number().int().positive().max(100000000),
    currency,
    timeline: text.max(200),
    tags: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
    // Explicit human acknowledgement that this post touches a regulated area — see
    // isRegulatedContent below. Distinct from any AI humanGate confirm flag; this one is about
    // content risk, not AI authority.
    riskConfirmed: z.boolean().optional(),
  })
  .strict()
  .refine((value) => value.budgetMax >= value.budgetMin, {
    message: 'Budget maximum must be at least the budget minimum.',
    path: ['budgetMax'],
  });
const bidSchema = z
  .object({
    coverLetter: z.string().trim().min(20).max(10000),
    proposedAmount: z.number().int().positive().max(100000000),
    currency,
    timeline: text.max(200),
  })
  .strict();
const proposalSchema = z
  .object({
    bidId: z.string().uuid().optional(),
    title: text.max(200),
    scope: z.string().trim().min(20).max(10000),
    deliverables: z.string().trim().min(1).max(5000),
    amount: z.number().int().positive().max(100000000),
    currency,
    timeline: text.max(200),
  })
  .strict();
const digest = (token) => createHash('sha256').update(token).digest('hex');
const jobPostCost = 40;
// A person's own workspace plus child workspaces they create under it (AU-02).
const maxOwnedWorkspaces = Math.min(
  500,
  Math.max(1, Number.parseInt(process.env.MAX_OWNED_WORKSPACES || '26', 10) || 26),
);
const bidCost = 20;

export async function createApp({
  errorLogger = (event, fields) =>
    console.error(JSON.stringify({ timestamp: new Date().toISOString(), event, ...fields })),
  filename,
  poolMax,
  production = false,
  mailProvider,
  securityKey,
  publicOrigin,
  allowedOrigins = [],
  welcomeIpVelocityLimit = 3,
  rateLimits = {},
  aiProvider = defaultAiProvider(),
  paymentProvider = (name) =>
    name === 'paystack' ? paystackProvider() : name === 'crypto_usdt' ? cryptoUsdtProvider() : null,
  kycProvider = () => genericKycProvider(),
  connectorOAuth,
  ecosystemAdminEmails = (process.env.ECOSYSTEM_ADMIN_EMAILS || '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
  enterpriseMemberLimit = Math.min(
    200,
    Math.max(50, Number.parseInt(process.env.ENTERPRISE_MEMBER_LIMIT || '200', 10) || 200),
  ),
} = {}) {
  const app = express();
  app.locals.errorLogger = errorLogger;
  app.use((req, res, next) => {
    const requestId = randomUUID();
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    res.on('finish', () => {
      if (res.statusCode < 400 || res.locals.errorLogged) return;
      errorLogger('http_response_error', {
        requestId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        ...(req.user?.id ? { userId: req.user.id } : {}),
      });
    });
    next();
  });
  const store = await openStore(filename, { poolMax });
  const { db, transaction, log, insert, records } = store;
  const runtime = createWorkflowRuntime(store);
  const agentRuntime = createAgentRuntime(store, { aiProvider, workflowRuntime: runtime });
  const orchestrator = createOrchestrator(store, {
    aiProvider,
    agentRuntime,
    workflowRuntime: runtime,
  });
  const trustProxyHops = Number.parseInt(process.env.TRUST_PROXY_HOPS || '', 10);
  if (Number.isInteger(trustProxyHops) && trustProxyHops > 0)
    app.set('trust proxy', trustProxyHops);
  app.disable('x-powered-by');
  const limits = {
    api: { windowMs: 60_000, max: 120, ...rateLimits.api },
    auth: { windowMs: 60_000, max: 20, ...rateLimits.auth },
    mutation: { windowMs: 60_000, max: 60, ...rateLimits.mutation },
  };
  const apiLimiter = createRateLimiter(store, {
    ...limits.api,
    namespace: 'api',
    message: 'Too many requests. Please wait a minute and try again.',
  });
  const authLimiter = createRateLimiter(store, {
    ...limits.auth,
    namespace: 'auth',
    message: 'Too many sign-in attempts. Please wait a minute and try again.',
  });
  const mutationLimiter = createRateLimiter(store, {
    ...limits.mutation,
    namespace: 'mutation',
    message: 'Too many changes. Please wait a minute and try again.',
  });
  // Applied only on routes mounted after the session middleware below, so
  // req.user is always populated here: keying on the account (not just IP)
  // means rotating IPs cannot evade the ceiling on points-spending actions.
  // Backed by the shared rate_limit_buckets table (see ratelimit.mjs), so this
  // ceiling holds even across multiple cluster worker processes.
  const spendLimiter = createRateLimiter(store, {
    windowMs: 60_000,
    max: 20,
    ...rateLimits.spend,
    namespace: 'spend',
    message: 'Too many spending actions. Please wait a minute and try again.',
    key: (req) => (req.user ? `user:${req.user.id}` : `ip:${req.ip}`),
  });
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    // A split frontend/backend deployment needs the frontend's origin to be able to read API
    // responses at all — CORP applies independently of the CORS allow-origin check below, so
    // 'same-origin' would silently block every request even from an explicitly trusted origin.
    res.setHeader(
      'Cross-Origin-Resource-Policy',
      allowedOrigins.length ? 'cross-origin' : 'same-origin',
    );
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (production)
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      );
    if (production) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
    // A trusted cross-origin frontend (e.g. a Vercel-hosted UI calling a separately hosted API)
    // is the one deliberate exception to the same-site rule below — Access-Control-Allow-Origin
    // is only ever a single explicit origin from the allowlist, never '*', since credentials are
    // involved.
    const trustedOrigin = req.headers.origin && allowedOrigins.includes(req.headers.origin);
    if (trustedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Expose-Headers', 'X-Request-Id');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS' && trustedOrigin) {
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
      // Must list every non-simple header src/api.ts sends, or the browser blocks the actual
      // request at the preflight stage before it ever reaches this server.
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, X-Workspace-Id, Idempotency-Key',
      );
      return res.status(204).end();
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      if (
        !trustedOrigin &&
        (req.headers['sec-fetch-site'] === 'cross-site' ||
          (req.headers.origin && req.headers.origin !== `${req.protocol}://${req.get('host')}`))
      )
        return res.status(403).json({ error: 'This request came from a different site.' });
      if (!req.is('application/json'))
        return res.status(415).json({ error: 'JSON content is required.' });
    }
    next();
  });
  // File uploads are JSON-with-base64 (see files.mjs), so this one path needs a much larger body
  // limit than the rest of the API. Registered before the general 32kb limit below so it applies
  // first for this path — body-parser only parses a request body once.
  app.use(
    '/api/files',
    express.json({
      limit: '15mb',
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      },
    }),
  );
  app.use('/api/demo/progress/save', express.json({ limit: '2mb' }));
  app.use(
    '/api/webhooks/resend',
    express.json({
      limit: '256kb',
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      },
    }),
  );
  app.use(
    express.json({
      limit: '32kb',
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      },
    }),
  );
  mountPaystackWebhook(app, store, { paymentProvider });
  mountKycWebhook(app, store, { kycProvider });
  mountConnectorWebhook(app, store);
  mountGroupwareWebhook(app, store);
  mountResendWebhook(app, store, {
    key:
      securityKey || process.env.ACCOUNT_SECURITY_KEY
        ? Buffer.from(securityKey || process.env.ACCOUNT_SECURITY_KEY, 'hex')
        : null,
  });
  app.use('/api', (req, res, next) => {
    // Health polling must not perform a rate-limit write before the bounded readiness query.
    if (['GET', 'HEAD'].includes(req.method) && ['/health', '/ready'].includes(req.path))
      return next();
    return apiLimiter(req, res, next);
  });
  app.use('/api/auth', (req, res, next) => {
    if (req.method === 'GET') return next();
    return authLimiter(req, res, next);
  });
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.path === '/health') return next();
    return mutationLimiter(req, res, next);
  });
  const session = async (res, userId, workspaceId = null) => {
    const token = randomBytes(32).toString('hex');
    const now = Date.now();
    await db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
    await db
      .prepare(
        'INSERT INTO sessions (token, user_id, expires_at, workspace_id, last_active_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(digest(token), userId, now + 86400000 * 7, workspaceId, now);
    res.cookie('lamid_session', token, {
      httpOnly: true,
      // 'None' is required for the cookie to be sent on cross-site requests (a split
      // Vercel-frontend / separately-hosted-API deployment) — safe only alongside secure:true
      // (already tied to `production`), which browsers require for SameSite=None.
      sameSite: production ? 'none' : 'lax',
      secure: production,
      maxAge: 86400000 * 7,
      path: '/',
    });
  };
  app.post('/api/client-errors', (req, res) => {
    const input = z
      .object({
        type: z.enum(['render', 'error', 'rejection']),
        name: z.string().max(100),
        message: z.string().max(500),
      })
      .strict()
      .parse(req.body);
    errorLogger('client_error', {
      requestId: req.requestId,
      type: input.type,
      name: input.name,
      message: input.message,
    });
    res.status(204).end();
  });
  const accounts = await mountAccounts(app, store, {
    production,
    session,
    contexts: workspaceContextSchema,
    enterpriseMemberLimit,
    mailProvider,
    securityKey,
    publicOrigin,
    welcomeIpVelocityLimit,
    errorLogger,
    ecosystemAdminEmails,
  }).catch(async (error) => {
    await store.db.close().catch(() => {});
    throw error;
  });
  mountPublicCompanion(app);
  mountPublicSupport(app, store, {
    ...(mailProvider !== undefined ? { mailProvider } : {}),
    errorLogger,
  });
  mountPublicPricing(app, store);
  mountPublicPlans(app, { toolsBySeat: engineCountByHomeEngine });
  mountPublicEngines(app);
  mountTraceability(app);
  // Public header signed-in state. Without a session cookie answer directly, so anonymous visitors
  // on public pages don't produce a 401 per page load; with one, fall through to the session
  // middleware below and the second handler after it.
  app.get('/api/auth/session', (req, res, next) =>
    /(?:^|;\s*)lamid_session=/.test(req.headers.cookie || '') ? next() : res.json({ user: null }),
  );
  app.use('/api', async (req, res, next) => {
    const token = (req.headers.cookie || '')
      .split(';')
      .map((x) => x.trim())
      .find((x) => x.startsWith('lamid_session='))
      ?.slice(14);
    if (!token) return res.status(401).json({ error: 'Sign in to continue.' });
    const user = await db
      .prepare(
        'SELECT users.id, users.name, users.email, users.demo, users.verified_at, users.disabled_at, sessions.workspace_id AS "sessionWorkspaceId", sessions.last_active_at FROM sessions JOIN users ON users.id = sessions.user_id WHERE token = ? AND expires_at > ?',
      )
      .get(digest(token), Date.now());
    if (!user)
      return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });

    // Sliding inactivity timeout (60 minutes)
    const INACTIVITY_TIMEOUT_MS = 60 * 60_000;
    const now = Date.now();
    if (user.last_active_at && (now - Number(user.last_active_at) > INACTIVITY_TIMEOUT_MS)) {
      await db.prepare('DELETE FROM sessions WHERE token = ?').run(digest(token));
      res.clearCookie('lamid_session', { path: '/' });
      return res.status(401).json({ error: 'Session expired due to inactivity. Please sign in again.' });
    }

    // Throttle last_active_at database writes to once per 60 seconds
    if (!user.last_active_at || (now - Number(user.last_active_at) > 60_000)) {
      await db.prepare('UPDATE sessions SET last_active_at = ? WHERE token = ?').run(now, digest(token));
    }

    if (user.disabled_at)
      return res.status(403).json({ error: 'This account has been disabled by an administrator.' });
    // Ecosystem admin is decided here, once, for every admin route. A matching email is not
    // enough on its own: signup hands out a session before the email is proven, so anyone who
    // registered a configured-but-unclaimed admin address first would otherwise be an admin.
    // The address must be verified, and in production the account must also have confirmed MFA.
    user.isEcosystemAdmin = false;
    if (
      user.verified_at &&
      !user.demo &&
      ecosystemAdminEmails.some((email) => email.toLowerCase() === (user.email || '').toLowerCase())
    ) {
      user.isEcosystemAdmin =
        !production ||
        Boolean(
          (await db.prepare('SELECT confirmed_at FROM mfa_secrets WHERE user_id = ?').get(user.id))
            ?.confirmed_at,
        );
    }
    req.user = user;
    req.workspace = await db
      .prepare(
        "SELECT workspaces.id, workspaces.name, workspaces.context, workspaces.tier, workspaces.member_limit, workspaces.plan, workspaces.plan_period_end, workspaces.plan_status, workspaces.plan_extra_seats, workspaces.plan_grandfathered_seats FROM workspace_members JOIN workspaces ON workspaces.id = workspace_members.workspace_id WHERE workspace_members.user_id = ? AND workspace_members.status = 'active' AND (?::text IS NULL OR workspaces.id = ?) ORDER BY workspace_members.role = 'owner' DESC LIMIT 1",
      )
      .get(user.id, user.sessionWorkspaceId, user.sessionWorkspaceId);
    if (!req.workspace && user.sessionWorkspaceId) {
      await db
        .prepare('UPDATE sessions SET workspace_id = NULL WHERE token = ?')
        .run(digest(token));
      req.workspace = await db
        .prepare(
          "SELECT workspaces.id, workspaces.name, workspaces.context, workspaces.tier, workspaces.member_limit, workspaces.plan, workspaces.plan_period_end, workspaces.plan_status, workspaces.plan_extra_seats, workspaces.plan_grandfathered_seats FROM workspace_members JOIN workspaces ON workspaces.id = workspace_members.workspace_id WHERE workspace_members.user_id = ? AND workspace_members.status = 'active' ORDER BY workspace_members.role = 'owner' DESC LIMIT 1",
        )
        .get(user.id);
    }
    if (!req.workspace) return res.status(403).json({ error: 'No active workspace membership.' });
    req.workspace.role = (
      await db
        .prepare('SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ?')
        .get(req.workspace.id, user.id)
    ).role;
    if (!permissionsFor(req.workspace.role).includes('workspace:read'))
      return res.status(403).json({ error: 'This workspace role is not supported.' });
    const expectedWorkspace = req.get('X-Workspace-Id');
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      expectedWorkspace &&
      expectedWorkspace !== req.workspace.id &&
      req.path !== '/workspace/switch'
    )
      return res
        .status(409)
        .json({ error: 'Your active workspace changed. Reload before saving.' });
    req.token = token;
    next();
  });
  app.get('/api/auth/session', (req, res) =>
    res.json({
      user: { name: req.user.name },
      workspace: { id: req.workspace.id, name: req.workspace.name },
    }),
  );
  app.post('/api/auth/logout', async (req, res) => {
    await db.prepare('DELETE FROM sessions WHERE token = ?').run(digest(req.token));
    res.clearCookie('lamid_session', { path: '/' });
    res.json({ ok: true });
  });
  // SEC-01: TOTP MFA enrollment/confirmation/disable. Placed here, after the session-auth
  // middleware above, unlike accounts.mjs's own routes — a route registered inside mountAccounts
  // runs before that middleware and would never see req.user (the exact bug the AU-03 tier route
  // hit and was moved to fix).
  app.get('/api/mfa/status', async (req, res) => res.json(await accounts.mfa.status(req.user.id)));
  app.post('/api/mfa/enroll', async (req, res) => {
    if (req.user.demo) return res.status(403).json({ error: 'Sample accounts cannot enroll MFA.' });
    if ((await accounts.mfa.status(req.user.id)).enabled)
      return res.status(409).json({
        error:
          'Authentication is already enabled. Disable it with your password before replacing it.',
      });
    res.json(await accounts.mfa.enroll(req.user.id, req.user.email || req.user.name));
  });
  app.post('/api/mfa/confirm', async (req, res) => {
    const input = z
      .object({ code: z.string().min(6).max(6) })
      .strict()
      .parse(req.body);
    const result = await accounts.mfa.confirm(req.user.id, input.code);
    if (!result)
      return res.status(400).json({
        error: 'No pending enrollment matches, or the code is incorrect. Start enrollment again.',
      });
    await log(req.workspace.id, req.user.name, 'MFA enabled', req.user.id, 'TOTP confirmed');
    res.json({ ok: true, ...result });
  });
  app.post('/api/mfa/disable', async (req, res) => {
    const input = z
      .object({ password: z.string().max(128) })
      .strict()
      .parse(req.body);
    if (!(await verifyCurrentPassword(req, input.password)))
      return res.status(403).json({ error: 'Your password is incorrect.' });
    await accounts.mfa.disable(req.user.id);
    await log(
      req.workspace.id,
      req.user.name,
      'MFA disabled',
      req.user.id,
      'Removed by account owner',
    );
    res.json({ ok: true });
  });
  mountDemoAdmin(app, store, ecosystemAdminEmails, { resendWelcome: accounts.resendDemoWelcome });
  mountContact(app, store, { provider: mailProvider || defaultMailer() });
  mountUserGuideOnboarding(app, store);
  mountMailOperations(app, store, {
    adminEmails: ecosystemAdminEmails,
    provider: mailProvider || defaultMailer(),
  });
  app.get('/api/admin/welcome-rewards', async (req, res) => {
    if (!isVerifiedEcosystemAdmin(req, ecosystemAdminEmails))
      return res.status(403).json({ error: 'Ecosystem administrator access required.' });
    res.json(
      await db
        .prepare(
          'SELECT user_id AS "userId", status, reason, created_at AS "createdAt" FROM welcome_claims WHERE status = \'review\' ORDER BY created_at LIMIT 100',
        )
        .all(),
    );
  });
  app.post('/api/admin/welcome-rewards/:id', async (req, res) => {
    if (!isVerifiedEcosystemAdmin(req, ecosystemAdminEmails))
      return res.status(403).json({ error: 'Ecosystem administrator access required.' });
    const input = z
      .object({ decision: z.enum(['approve', 'deny']), reason: text.max(500) })
      .strict()
      .parse(req.body);
    await transaction(async () => {
      const claim = await db
        .prepare("SELECT * FROM welcome_claims WHERE user_id = ? AND status = 'review'")
        .get(req.params.id);
      if (
        !claim ||
        !(await db
          .prepare(
            'SELECT 1 FROM users WHERE id = ? AND verified_at IS NOT NULL AND disabled_at IS NULL',
          )
          .get(req.params.id))
      )
        throw Object.assign(new Error('No eligible pending claim.'), { status: 409 });
      if (
        input.decision === 'approve' &&
        (await db
          .prepare("SELECT 1 FROM welcome_claims WHERE device_hash = ? AND status = 'granted'")
          .get(claim.device_hash))
      )
        throw Object.assign(new Error('This device already received a welcome reward.'), {
          status: 409,
        });
      // The claim itself is the atomic UPDATE (guarded by AND status = 'review'), not the SELECT
      // above deciding unconditionally — an admin double-clicking approve, or two admins acting on
      // the same claim at once, would otherwise both pass the SELECT before either commits, both
      // crediting the welcome bonus.
      const claimed = await db
        .prepare(
          "UPDATE welcome_claims SET status = ?, reason = ? WHERE user_id = ? AND status = 'review' RETURNING *",
        )
        .get(input.decision === 'approve' ? 'granted' : 'ineligible', input.reason, req.params.id);
      if (!claimed) throw Object.assign(new Error('No eligible pending claim.'), { status: 409 });
      if (input.decision === 'approve') await accounts.credit(req.params.id);
      await db
        .prepare('INSERT INTO administration_audit VALUES (?, ?, ?, ?, ?)')
        .run(
          randomUUID(),
          req.user.id,
          `Welcome reward ${input.decision}: ${input.reason}`,
          req.params.id,
          new Date().toISOString(),
        );
    });
    res.json({ ok: true });
  });
  // AU-03: the single authorized source of truth for a workspace's paid/verified tier. Nothing
  // else in this codebase may set `tier` — not signup, not audience-context selection, not any
  // other route — so an enterprise entitlement always traces back to an explicit ecosystem-admin
  // decision (or, once wired, a real billing/subscription event that would call this same path).
  app.post('/api/admin/workspaces/:id/tier', async (req, res) => {
    if (!isVerifiedEcosystemAdmin(req, ecosystemAdminEmails))
      return res
        .status(403)
        .json({ error: 'Only an ecosystem administrator can change a workspace tier.' });
    const input = z
      .object({
        tier: z.enum(['individual', 'team', 'enterprise']),
        mfaCode: z.string().max(64).optional(),
      })
      .strict()
      .parse(req.body);
    // SEC-01 step-up: an admin who has enrolled MFA must re-prove it for this action; an admin
    // who has never enrolled is let through (see accounts.mfa.verifyStepUp) so rollout doesn't
    // lock anyone out before they've had a chance to set it up.
    if (!(await accounts.mfa.verifyStepUp(req.user.id, input.mfaCode)))
      return res
        .status(401)
        .json({ error: 'A valid authentication code is required for this action.' });
    const workspaceRow = await db
      .prepare('SELECT id FROM workspaces WHERE id = ?')
      .get(req.params.id);
    if (!workspaceRow) return res.status(404).json({ error: 'Workspace not found.' });
    const memberLimit =
      input.tier === 'enterprise' ? enterpriseMemberLimit : input.tier === 'team' ? 10 : 1;
    await db
      .prepare('UPDATE workspaces SET tier = ?, member_limit = ? WHERE id = ?')
      .run(input.tier, memberLimit, workspaceRow.id);
    await log(
      workspaceRow.id,
      req.user.name,
      'Workspace tier changed by admin',
      workspaceRow.id,
      input.tier,
    );
    res.json({ id: workspaceRow.id, tier: input.tier, memberLimit });
  });
  app.get('/api/admin/operations', async (req, res) => {
    if (!isVerifiedEcosystemAdmin(req, ecosystemAdminEmails))
      return res.status(403).json({ error: 'Ecosystem administrator access required.' });
    const [mail, scheduler, agents, duplicateRefunds, balanceMismatches, stuckRuns] =
      await Promise.all([
        db.prepare('SELECT status, COUNT(*) AS count FROM mail_outbox GROUP BY status').all(),
        db.prepare('SELECT name, expires_at AS "expiresAt" FROM service_leases').all(),
        db.prepare('SELECT status, COUNT(*) AS count FROM agent_runs GROUP BY status').all(),
        db
          .prepare(
            "SELECT reference_id, reason, COUNT(*) AS count, SUM(amount) AS points FROM points_ledger WHERE reason IN ('agent_run_refund', 'ai_review_refund') GROUP BY reference_id, reason HAVING COUNT(*) > 1 LIMIT 50",
          )
          .all(),
        db
          .prepare(
            'SELECT u.id AS user_id, u.points_balance, COALESCE(SUM(l.amount), 0) AS ledger_balance FROM users u LEFT JOIN points_ledger l ON l.user_id = u.id WHERE u.demo = 0 GROUP BY u.id HAVING u.points_balance <> COALESCE(SUM(l.amount), 0) OR u.points_balance < 0 LIMIT 50',
          )
          .all(),
        db
          .prepare(
            "SELECT id, workspace_id, created_at FROM agent_runs WHERE status = 'running' AND created_at < ? ORDER BY created_at LIMIT 50",
          )
          .all(new Date(Date.now() - 120000).toISOString()),
      ]);
    res.json({
      mail,
      scheduler,
      agents,
      ledger: {
        duplicateRefunds,
        balanceMismatches,
        requiresReview: duplicateRefunds.length > 0 || balanceMismatches.length > 0,
      },
      stuckRuns,
    });
  });
  app.get('/api/workspaces', async (req, res) => {
    res.json(
      await db
        .prepare(
          "SELECT workspaces.id, workspaces.name, workspaces.context, workspaces.tier, workspaces.member_limit, workspace_members.role, workspace_members.status FROM workspace_members JOIN workspaces ON workspaces.id = workspace_members.workspace_id WHERE workspace_members.user_id = ? ORDER BY workspace_members.role = 'owner' DESC, workspaces.name",
        )
        .all(req.user.id),
    );
  });
  app.post('/api/workspace/switch', async (req, res) => {
    const input = z.object({ workspaceId: z.string().uuid() }).strict().parse(req.body);
    const membership = await db
      .prepare(
        "SELECT 1 FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND status = 'active'",
      )
      .get(input.workspaceId, req.user.id);
    if (!membership)
      return res.status(403).json({ error: 'You are not an active member of that workspace.' });
    await db
      .prepare('UPDATE sessions SET workspace_id = ? WHERE token = ?')
      .run(input.workspaceId, digest(req.token));
    res.json({ ok: true, workspaceId: input.workspaceId });
  });
  const replayable = (req, operation, input, work) =>
    transaction(async () => {
      const key = req.get('Idempotency-Key');
      if (!key) return work();
      if (!/^[a-zA-Z0-9_-]{8,128}$/.test(key))
        throw Object.assign(new Error('Use an 8–128 character idempotency key.'), { status: 400 });
      const fingerprint = digest(JSON.stringify(input));
      // The claim itself must be one atomic statement, not a SELECT followed by an INSERT: two
      // truly-simultaneous requests with the same key would otherwise both pass a plain SELECT
      // check before either commits, both run work() for real, and the loser's later INSERT would
      // hit the idempotency table's PRIMARY KEY, aborting its transaction (rolling back its own
      // work() effects, at least — but surfacing as a raw 500 instead of a clean reply) rather than
      // the intended "already handled" response. ON CONFLICT DO NOTHING makes losing the race
      // error-free: it reads back whichever request actually won instead.
      const claimed = await db
        .prepare(
          'INSERT INTO idempotency VALUES (?, ?, ?, ?, ?, 202, ?, ?) ON CONFLICT (user_id, workspace_id, operation, key) DO NOTHING RETURNING *',
        )
        .get(
          req.user.id,
          req.workspace.id,
          operation,
          key,
          fingerprint,
          JSON.stringify({
            error: 'This request is still processing. Retry with the same key shortly.',
          }),
          Date.now(),
        );
      if (!claimed) {
        const prior = await db
          .prepare(
            'SELECT * FROM idempotency WHERE user_id = ? AND workspace_id = ? AND operation = ? AND key = ?',
          )
          .get(req.user.id, req.workspace.id, operation, key);
        if (prior.fingerprint !== fingerprint)
          throw Object.assign(
            new Error('This idempotency key was already used for different input.'),
            { status: 409 },
          );
        if (prior.status === 202)
          throw Object.assign(
            new Error('This request is still processing. Retry with the same key shortly.'),
            { status: 409 },
          );
        return JSON.parse(prior.response);
      }
      const result = await work();
      await db
        .prepare(
          'UPDATE idempotency SET status = 201, response = ? WHERE user_id = ? AND workspace_id = ? AND operation = ? AND key = ?',
        )
        .run(JSON.stringify(result), req.user.id, req.workspace.id, operation, key);
      return result;
    });
  app.get('/api/jobs', async (req, res) => {
    res.json(
      await db
        .prepare('SELECT * FROM job_posts WHERE workspace_id = ? ORDER BY created_at DESC')
        .all(req.workspace.id),
    );
  });
  app.get('/api/job-options', (_req, res) =>
    res.json({
      categories: jobCategories.options,
      projectTypes: projectTypes.options,
      jobPostCost,
      bidCost,
    }),
  );
  app.get('/api/points', async (req, res) =>
    res.json({
      balance: (await db.prepare('SELECT points_balance FROM users WHERE id = ?').get(req.user.id))
        .points_balance,
      ledger: await db
        .prepare(
          'SELECT amount, reason, reference_id, created_at FROM points_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 100',
        )
        .all(req.user.id),
    }),
  );
  app.get('/api/bids/mine', async (req, res) =>
    res.json(
      await db
        .prepare(
          `SELECT bids.*, job_posts.title AS job_title, job_posts.status AS job_status
           FROM bids JOIN job_posts ON job_posts.id = bids.job_id
           WHERE bids.freelancer_user_id = ? ORDER BY bids.created_at DESC`,
        )
        .all(req.user.id),
    ),
  );
  app.get('/api/marketplace/jobs', async (req, res) => {
    if (req.user.demo) return res.json([]);
    const query = z
      .object({
        q: z.string().trim().max(200).default(''),
        offset: z.coerce.number().int().min(0).max(100000).default(0),
      })
      .strict()
      .parse(req.query);
    res.json(
      await db
        .prepare(
          `SELECT job_posts.* FROM job_posts JOIN users ON users.id = job_posts.client_user_id
      WHERE job_posts.status = 'open' AND users.demo = 0 AND users.disabled_at IS NULL
      AND (job_posts.title ILIKE '%'||?||'%' OR job_posts.category ILIKE '%'||?||'%')
      ORDER BY job_posts.created_at DESC, job_posts.id LIMIT 50 OFFSET ?`,
        )
        .all(query.q, query.q, query.offset),
    );
  });
  app.post('/api/jobs', spendLimiter, async (req, res) => {
    const input = jobPostSchema.parse(req.body);
    // Guided Project Discovery & Scoping's risk banding (scoping.mjs) only ever applied to jobs
    // posted through the optional scoping-case pre-flow — a job posted directly here bypassed it
    // entirely. Applying the same regulated-content check unconditionally closes that gap: no job
    // post reaches the marketplace unreviewed just because the client skipped guided scoping.
    const regulated = isRegulatedContent(`${input.category} ${input.title} ${input.description}`);
    if (regulated && !input.riskConfirmed)
      return res.status(409).json({
        error:
          'This job post touches a regulated area and needs explicit confirmation before it can go live. Resend with riskConfirmed: true, or use Guided Scoping to request expert review first.',
        riskBand: 'red',
      });
    const id = randomUUID();
    const result = await replayable(req, 'job.create', input, async () => {
      const changed = await db
        .prepare(
          'UPDATE users SET points_balance = points_balance - ? WHERE id = ? AND points_balance >= ?',
        )
        .run(jobPostCost, req.user.id, jobPostCost);
      if (changed.changes !== 1)
        throw Object.assign(new Error('Not enough points to post this job.'), { status: 402 });
      await db
        .prepare('INSERT INTO points_ledger VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(randomUUID(), req.user.id, req.workspace.id, -jobPostCost, 'job_post', id, Date.now());
      await db
        .prepare('INSERT INTO job_posts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(
          id,
          req.workspace.id,
          req.user.id,
          input.title,
          input.category,
          input.projectType,
          input.description,
          input.deliverables,
          input.budgetMin,
          input.budgetMax,
          input.currency,
          input.timeline,
          'open',
          Date.now(),
          JSON.stringify(input.tags),
        );
      await log(req.workspace.id, req.user.name, 'Job post created', id, input.title);
      if (regulated) {
        // A client's own confirmation is not the human control — it only unblocks posting.
        // Independent expert review still happens via the same review_queue_entries queue guided
        // scoping uses, so a self-confirmed regulated post is never silently unsupervised.
        const scopingCaseId = randomUUID();
        const now = new Date().toISOString();
        await db
          .prepare(
            'INSERT INTO scoping_cases VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .run(
            scopingCaseId,
            req.workspace.id,
            req.user.id,
            'published',
            input.title,
            input.description,
            '',
            '',
            '',
            input.deliverables,
            '',
            '',
            input.category,
            `${input.budgetMin}-${input.budgetMax} ${input.currency}`,
            input.timeline,
            'red',
            id,
            now,
            now,
            null,
          );
        await db
          .prepare('INSERT INTO review_queue_entries VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(randomUUID(), scopingCaseId, 'red', 'pending', null, null, '', null, now);
        await log(
          req.workspace.id,
          req.user.name,
          'Regulated job post queued for expert review',
          id,
          input.title,
        );
      }
      return {
        id,
        ...input,
        status: 'open',
        pointsCharged: jobPostCost,
        riskBand: regulated ? 'red' : 'green',
      };
    });
    res.status(201).json(result);
  });
  app.get('/api/jobs/:id/bids', async (req, res) => {
    const job = await db
      .prepare('SELECT * FROM job_posts WHERE id = ? AND workspace_id = ?')
      .get(req.params.id, req.workspace.id);
    if (!job) return res.status(404).json({ error: 'Job post not found.' });
    if (job.client_user_id !== req.user.id)
      return res.status(403).json({ error: 'Only the job owner can review bids.' });
    res.json(
      await db.prepare('SELECT * FROM bids WHERE job_id = ? ORDER BY created_at DESC').all(job.id),
    );
  });
  app.get('/api/jobs/:id/matches', async (req, res) => {
    const job = await db.prepare('SELECT * FROM job_posts WHERE id = ?').get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job post not found.' });
    if (job.client_user_id !== req.user.id)
      return res.status(403).json({ error: 'Only the job owner can review matches.' });
    const bids = await db.prepare('SELECT * FROM bids WHERE job_id = ?').all(job.id);
    const scored = bids
      .map((bid) => ({ bid, ...scoreBid(job, bid) }))
      .sort((a, b) => b.total - a.total);
    res.json(scored);
  });
  app.post('/api/jobs/:id/bids', spendLimiter, async (req, res) => {
    const input = bidSchema.parse(req.body);
    const job = await db.prepare('SELECT * FROM job_posts WHERE id = ?').get(req.params.id);
    if (!job || job.status !== 'open')
      return res.status(404).json({ error: 'Open job post not found.' });
    if (
      req.user.demo ||
      (await db.prepare('SELECT demo FROM users WHERE id = ?').get(job.client_user_id))?.demo
    )
      return res
        .status(403)
        .json({ error: 'Sample workspaces cannot participate in shared commercial work.' });
    if (job.client_user_id === req.user.id)
      return res.status(403).json({ error: 'Job owners cannot bid on their own post.' });
    if (job.currency !== input.currency)
      return res.status(400).json({ error: 'Bid currency must match the job currency.' });
    const id = randomUUID();
    const result = await replayable(req, `bid.create:${job.id}`, input, async () => {
      const existing = await db
        .prepare('SELECT id FROM bids WHERE job_id = ? AND freelancer_user_id = ?')
        .get(job.id, req.user.id);
      if (existing)
        throw Object.assign(new Error('You already submitted a bid for this job.'), {
          status: 409,
        });
      const changed = await db
        .prepare(
          'UPDATE users SET points_balance = points_balance - ? WHERE id = ? AND points_balance >= ?',
        )
        .run(bidCost, req.user.id, bidCost);
      if (changed.changes !== 1)
        throw Object.assign(new Error('Not enough points to submit this bid.'), { status: 402 });
      await db
        .prepare('INSERT INTO points_ledger VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(
          randomUUID(),
          req.user.id,
          job.workspace_id,
          -bidCost,
          'bid_submission',
          id,
          Date.now(),
        );
      await db
        .prepare('INSERT INTO bids VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(
          id,
          job.id,
          job.workspace_id,
          req.user.id,
          input.coverLetter,
          input.proposedAmount,
          input.currency,
          input.timeline,
          'submitted',
          Date.now(),
        );
      await log(job.workspace_id, req.user.name, 'Bid submitted', id, `Job ${job.id}`);
      return { id, jobId: job.id, ...input, status: 'submitted', pointsCharged: bidCost };
    });
    res.status(201).json(result);
  });
  app.post('/api/jobs/:id/proposals', async (req, res) => {
    const input = proposalSchema.parse(req.body);
    const job = await db.prepare('SELECT * FROM job_posts WHERE id = ?').get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job post not found.' });
    if (
      job.client_user_id !== req.user.id &&
      (req.user.demo ||
        (await db.prepare('SELECT demo FROM users WHERE id = ?').get(job.client_user_id))?.demo)
    )
      return res
        .status(403)
        .json({ error: 'Sample workspaces cannot participate in shared commercial work.' });
    const bid = req.body.bidId
      ? await db
          .prepare('SELECT * FROM bids WHERE id = ? AND job_id = ?')
          .get(req.body.bidId, job.id)
      : null;
    if (job.client_user_id !== req.user.id && (!bid || bid.freelancer_user_id !== req.user.id))
      return res
        .status(403)
        .json({ error: 'Only the client or bidding freelancer can draft a proposal.' });
    if (input.currency !== job.currency)
      return res.status(400).json({ error: 'Proposal currency must match the job currency.' });
    const sourceType = job.client_user_id === req.user.id ? 'client' : 'freelancer';
    const id = randomUUID();
    const result = await replayable(req, `proposal.create:${job.id}`, input, async () => {
      await db
        .prepare('INSERT INTO proposals VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(
          id,
          job.workspace_id,
          job.id,
          bid?.id || null,
          req.user.id,
          sourceType,
          input.title,
          input.scope,
          input.deliverables,
          input.amount,
          input.currency,
          input.timeline,
          'draft',
          Date.now(),
        );
      await log(job.workspace_id, req.user.name, 'Proposal drafted', id, input.title);
      return { id, jobId: job.id, ...input, bidId: bid?.id || null, sourceType, status: 'draft' };
    });
    res.status(201).json(result);
  });
  app.get('/api/jobs/:id/proposals', async (req, res) => {
    const job = await db.prepare('SELECT * FROM job_posts WHERE id = ?').get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Job post not found.' });
    if (job.client_user_id !== req.user.id) {
      const authored = await db
        .prepare(
          'SELECT * FROM proposals WHERE job_id = ? AND author_user_id = ? ORDER BY created_at DESC',
        )
        .all(job.id, req.user.id);
      if (
        !authored.length &&
        !(await db
          .prepare('SELECT 1 FROM bids WHERE job_id = ? AND freelancer_user_id = ?')
          .get(job.id, req.user.id))
      )
        return res.status(403).json({ error: 'Only proposal participants can review drafts.' });
      return res.json(authored);
    }
    res.json(
      await db
        .prepare('SELECT * FROM proposals WHERE job_id = ? ORDER BY created_at DESC')
        .all(job.id),
    );
  });
  const deleteUser = async (userId, actorId) => {
    const workspaces = await db.prepare('SELECT id FROM workspaces WHERE user_id = ?').all(userId);
    await transaction(async () => {
      // SEC-02: points_ledger/audit rows are otherwise append-only and immutable at the database
      // level (see server/store.mjs triggers) — this Lamid-admin-only purge is the sole
      // legitimate path allowed to physically destroy them, and it does so only for the duration
      // of this transaction.
      await db.exec("SET LOCAL app.allow_purge = 'on'");
      const retainedProject = await db
        .prepare(
          `SELECT projects.id FROM projects
        LEFT JOIN job_posts ON job_posts.id = projects.job_id
        WHERE projects.freelancer_user_id = ? OR job_posts.client_user_id = ?
        OR projects.workspace_id IN (SELECT id FROM workspaces WHERE user_id = ?) LIMIT 1`,
        )
        .get(userId, userId, userId);
      if (retainedProject)
        throw Object.assign(
          new Error(
            'This account has shared commercial projects. Retain their delivery and financial records and complete an administrator retention review before permanent deletion.',
          ),
          { status: 409 },
        );
      // Remove the account's draft commercial work; preserve other users' point history.
      await db
        .prepare(
          'DELETE FROM workflow_runs WHERE principal_id = ? OR workspace_id IN (SELECT id FROM workspaces WHERE user_id = ?)',
        )
        .run(userId, userId);
      const doomedJobs = await db
        .prepare(
          `SELECT id FROM job_posts WHERE client_user_id = ?
        OR workspace_id IN (SELECT id FROM workspaces WHERE user_id = ?)`,
        )
        .all(userId, userId);
      for (const job of doomedJobs) {
        await db.prepare('DELETE FROM proposals WHERE job_id = ?').run(job.id);
        await db.prepare('DELETE FROM bids WHERE job_id = ?').run(job.id);
        await db.prepare('DELETE FROM job_posts WHERE id = ?').run(job.id);
      }
      await db.prepare('DELETE FROM proposals WHERE author_user_id = ?').run(userId);
      await db
        .prepare(
          'UPDATE proposals SET bid_id = NULL WHERE bid_id IN (SELECT id FROM bids WHERE freelancer_user_id = ?)',
        )
        .run(userId);
      await db.prepare('DELETE FROM bids WHERE freelancer_user_id = ?').run(userId);
      await db.prepare('DELETE FROM points_ledger WHERE user_id = ?').run(userId);
      await db.prepare('DELETE FROM idempotency WHERE user_id = ?').run(userId);
      await db.prepare('DELETE FROM account_tokens WHERE user_id = ?').run(userId);
      await db
        .prepare(
          "DELETE FROM records WHERE kind IN ('account_profile', 'account_deletion_request') AND data::jsonb ->> 'userId' = ?",
        )
        .run(userId);
      await db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
      await db.prepare('DELETE FROM workspace_members WHERE user_id = ?').run(userId);
      for (const workspace of workspaces) {
        await db.prepare('DELETE FROM ai_usage WHERE workspace_id = ?').run(workspace.id);
        await db.prepare('DELETE FROM idempotency WHERE workspace_id = ?').run(workspace.id);
        await db
          .prepare('UPDATE sessions SET workspace_id = NULL WHERE workspace_id = ?')
          .run(workspace.id);
        await db
          .prepare('UPDATE points_ledger SET workspace_id = NULL WHERE workspace_id = ?')
          .run(workspace.id);
        await db.prepare('DELETE FROM workspace_members WHERE workspace_id = ?').run(workspace.id);
        await db.prepare('DELETE FROM audit WHERE workspace_id = ?').run(workspace.id);
        await db.prepare('DELETE FROM records WHERE workspace_id = ?').run(workspace.id);
        await db.prepare('DELETE FROM workspaces WHERE id = ?').run(workspace.id);
      }
      await db.prepare('DELETE FROM users WHERE id = ?').run(userId);
      await db
        .prepare('INSERT INTO administration_audit VALUES (?, ?, ?, ?, ?)')
        .run(randomUUID(), actorId, 'Account deleted', userId, new Date().toISOString());
    });
  };
  const verifyCurrentPassword = async (req, password) => {
    if (req.user.demo || !password) return false;
    const user = await db.prepare('SELECT password FROM users WHERE id = ?').get(req.user.id);
    if (!user) return false;
    const valid = await verifyPassword(password, user.password);
    return (
      valid &&
      Boolean(
        await db
          .prepare(
            `SELECT 1 FROM sessions JOIN users ON users.id = sessions.user_id
      WHERE token = ? AND expires_at > ? AND users.disabled_at IS NULL`,
          )
          .get(digest(req.token), Date.now()),
      )
    );
  };
  app.delete('/api/admin/users/:id', async (req, res) => {
    const input = z
      .object({
        confirmation: z.literal('DELETE USER ACCOUNT'),
        password: z.string().max(128),
        mfaCode: z.string().max(64).optional(),
      })
      .strict()
      .parse(req.body);
    if (!isVerifiedEcosystemAdmin(req, ecosystemAdminEmails))
      return res
        .status(403)
        .json({ error: 'Only an ecosystem administrator can permanently delete accounts.' });
    if (!(await verifyCurrentPassword(req, input.password)))
      return res.status(403).json({ error: 'Your administrator password is incorrect.' });
    // SEC-01 step-up: same progressive-enrollment policy as the tier-grant route above.
    if (!(await accounts.mfa.verifyStepUp(req.user.id, input.mfaCode)))
      return res
        .status(401)
        .json({ error: 'A valid authentication code is required for this action.' });
    const target = await db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.id);
    if (!target) return res.status(404).json({ error: 'User account not found.' });
    await deleteUser(target.id, req.user.id);
    if (target.id === req.user.id) res.clearCookie('lamid_session', { path: '/' });
    res.json({ ok: true });
  });
  app.get('/api/admin/members', requirePermission('members:manage'), async (req, res) => {
    res.json(
      await db
        .prepare(
          `SELECT users.id AS "userId", users.name, users.email,
      workspace_members.role, workspace_members.status, workspace_members.created_at AS "createdAt"
      FROM workspace_members JOIN users ON users.id = workspace_members.user_id
      WHERE workspace_id = ? ORDER BY role = 'owner' DESC, users.name`,
        )
        .all(req.workspace.id),
    );
  });
  app.patch('/api/admin/members/:id', requirePermission('members:manage'), async (req, res) => {
    const input = z
      .object({ status: z.enum(['active', 'disabled']) })
      .strict()
      .parse(req.body);
    const owner = await db
      .prepare(
        "SELECT 1 FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND role = 'owner' AND status = 'active'",
      )
      .get(req.workspace.id, req.user.id);
    if (!owner || req.workspace.tier !== 'enterprise')
      return res
        .status(403)
        .json({ error: 'Only an enterprise workspace administrator can manage members.' });
    const member = await db
      .prepare(
        'SELECT user_id AS "userId" FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND role != \'owner\'',
      )
      .get(req.workspace.id, req.params.id);
    if (!member) return res.status(404).json({ error: 'Workspace member not found.' });
    let outcome = input.status;
    await transaction(async () => {
      const current = await db
        .prepare('SELECT status FROM workspace_members WHERE workspace_id = ? AND user_id = ?')
        .get(req.workspace.id, member.userId);
      if (current.status === 'invited') {
        // An owner cannot turn an invitation into a membership: only the invited person can.
        if (input.status === 'active')
          throw Object.assign(
            new Error('This person has not accepted the invitation yet. Only they can join.'),
            { status: 409 },
          );
        // Disabling a pending invitation withdraws it and frees the seat it was holding.
        await db
          .prepare(
            "DELETE FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND status = 'invited'",
          )
          .run(req.workspace.id, member.userId);
        await log(req.workspace.id, req.user.name, 'Invitation withdrawn', member.userId, '');
        outcome = 'withdrawn';
        return;
      }
      if (current.status === input.status) return;
      if (input.status === 'active') {
        const count = (
          await db
            .prepare(
              "SELECT COUNT(*) AS count FROM workspace_members WHERE workspace_id = ? AND status IN ('active', 'invited')",
            )
            .get(req.workspace.id)
        ).count;
        if (count >= req.workspace.member_limit)
          throw Object.assign(
            new Error('This enterprise workspace has reached its member limit.'),
            { status: 409 },
          );
      }
      await db
        .prepare('UPDATE workspace_members SET status = ? WHERE workspace_id = ? AND user_id = ?')
        .run(input.status, req.workspace.id, member.userId);
      if (input.status === 'disabled')
        await db
          .prepare('UPDATE sessions SET workspace_id = NULL WHERE user_id = ? AND workspace_id = ?')
          .run(member.userId, req.workspace.id);
      await log(req.workspace.id, req.user.name, 'Membership updated', member.userId, input.status);
    });
    res.json({ ok: true, status: outcome });
  });
  app.post('/api/admin/members', async (req, res) => {
    const input = z
      .object({
        email: z
          .string()
          .trim()
          .email('Enter a valid email address using standard letters, numbers, and symbols.')
          .max(254),
        role: z.literal('member').default('member'),
      })
      .strict()
      .parse(req.body);
    const owner = await db
      .prepare(
        "SELECT 1 FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND role = 'owner' AND status = 'active'",
      )
      .get(req.workspace.id, req.user.id);
    if (!owner || req.workspace.tier !== 'enterprise')
      return res
        .status(403)
        .json({ error: 'Only an enterprise workspace administrator can add members.' });
    const count = (
      await db
        .prepare(
          "SELECT COUNT(*) AS count FROM workspace_members WHERE workspace_id = ? AND status IN ('active', 'invited')",
        )
        .get(req.workspace.id)
    ).count;
    // Pending invitations hold a seat, so an owner cannot invite more people than the plan allows.
    if (count >= req.workspace.member_limit)
      return res
        .status(409)
        .json({ error: 'This enterprise workspace has reached its member limit.' });
    const member = await db
      .prepare('SELECT id, disabled_at FROM users WHERE email = ? AND demo = 0')
      .get(input.email.toLowerCase());
    if (!member) return res.status(404).json({ error: 'User account not found.' });
    if (member.disabled_at)
      return res.status(409).json({ error: 'This user account is disabled.' });
    try {
      await transaction(async () => {
        const active = (
          await db
            .prepare(
              "SELECT COUNT(*) AS count FROM workspace_members WHERE workspace_id = ? AND status IN ('active', 'invited')",
            )
            .get(req.workspace.id)
        ).count;
        if (active >= req.workspace.member_limit)
          throw Object.assign(
            new Error('This enterprise workspace has reached its member limit.'),
            { status: 409 },
          );
        if (
          await db
            .prepare('SELECT 1 FROM workspace_members WHERE workspace_id = ? AND user_id = ?')
            .get(req.workspace.id, member.id)
        )
          throw Object.assign(new Error('This user is already a workspace member.'), {
            status: 409,
          });
        // An invitation, not a membership: the person decides whether to join. Until they
        // accept, 'invited' grants nothing — every access check requires status 'active'.
        await db
          .prepare('INSERT INTO workspace_members VALUES (?, ?, ?, ?, ?)')
          .run(req.workspace.id, member.id, input.role, 'invited', Date.now());
        await log(req.workspace.id, req.user.name, 'Member invited', member.id, input.role);
      });
    } catch (error) {
      // Postgres's unique_violation SQLSTATE (23505) also covers primary-key violations.
      if (error.code === '23505')
        return res.status(409).json({ error: 'This user is already a workspace member.' });
      throw error;
    }
    res.status(201).json({ ok: true, userId: member.id, role: input.role, status: 'invited' });
  });
  // Invitations to join someone else's workspace, decided by the invited person alone.
  app.get('/api/workspace/invitations', async (req, res) => {
    res.json(
      await db
        .prepare(
          `SELECT w.id AS "workspaceId", w.name AS "workspaceName", o.name AS "ownerName",
             wm.role, wm.created_at AS "invitedAt"
           FROM workspace_members wm
           JOIN workspaces w ON w.id = wm.workspace_id
           JOIN users o ON o.id = w.user_id
           WHERE wm.user_id = ? AND wm.status = 'invited' ORDER BY wm.created_at DESC`,
        )
        .all(req.user.id),
    );
  });
  app.post('/api/workspace/invitations/:workspaceId/accept', async (req, res) => {
    const workspaceId = z.string().uuid().parse(req.params.workspaceId);
    await transaction(async () => {
      const workspace = await db
        .prepare('SELECT id, member_limit FROM workspaces WHERE id = ? FOR UPDATE')
        .get(workspaceId);
      const invited =
        workspace &&
        (await db
          .prepare(
            "SELECT 1 FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND status = 'invited'",
          )
          .get(workspaceId, req.user.id));
      if (!invited)
        throw Object.assign(new Error('You have no pending invitation to that workspace.'), {
          status: 404,
        });
      // Re-checked at join time: the plan may have shrunk since the invitation was sent.
      const active = (
        await db
          .prepare(
            "SELECT COUNT(*) AS count FROM workspace_members WHERE workspace_id = ? AND status = 'active'",
          )
          .get(workspaceId)
      ).count;
      if (active >= workspace.member_limit)
        throw Object.assign(
          new Error('That workspace is full. Ask its owner to free a seat, then accept again.'),
          { status: 409 },
        );
      await db
        .prepare(
          "UPDATE workspace_members SET status = 'active' WHERE workspace_id = ? AND user_id = ?",
        )
        .run(workspaceId, req.user.id);
      await log(workspaceId, req.user.name, 'Member joined', req.user.id, 'accepted invitation');
    });
    res.json({ ok: true, workspaceId });
  });
  app.post('/api/workspace/invitations/:workspaceId/decline', async (req, res) => {
    const workspaceId = z.string().uuid().parse(req.params.workspaceId);
    const declined = await db
      .prepare(
        "DELETE FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND status = 'invited'",
      )
      .run(workspaceId, req.user.id);
    if (declined.changes === 0)
      return res.status(404).json({ error: 'You have no pending invitation to that workspace.' });
    res.json({ ok: true });
  });
  mountWorkspaceState(app, { db, records, ecosystemAdminEmails });
  mountDashboardBriefing(app, store, aiProvider);
  app.get('/api/activity', async (req, res) => {
    const agentName = (agentId) => agentManifests.find((a) => a.id === agentId)?.name || agentId;
    const [objectives, actions, jobs, bids, proposals, agentRuns, points, invitations, workflows] =
      await Promise.all([
        records(req.workspace.id, 'objective'),
        records(req.workspace.id, 'action'),
        db.prepare('SELECT * FROM job_posts WHERE workspace_id = ?').all(req.workspace.id),
        db.prepare('SELECT * FROM bids WHERE freelancer_user_id = ?').all(req.user.id),
        db.prepare('SELECT * FROM proposals WHERE author_user_id = ?').all(req.user.id),
        db
          .prepare('SELECT * FROM agent_runs WHERE workspace_id = ? AND principal_id = ?')
          .all(req.workspace.id, req.user.id),
        db.prepare('SELECT * FROM points_ledger WHERE user_id = ?').all(req.user.id),
        db
          .prepare('SELECT * FROM job_invitations WHERE invited_by = ? OR freelancer_user_id = ?')
          .all(req.user.id, req.user.id),
        runtime.list(req.workspace.id),
      ]);
    const items = [
      ...objectives.map((o) => ({
        id: o.id,
        type: 'objective',
        title: o.title,
        status: o.status,
        createdAt: o.createdAt,
      })),
      ...actions.map((a) => ({
        id: a.id,
        type: 'action',
        title: a.title,
        status: a.status,
        createdAt: a.createdAt,
      })),
      ...jobs.map((j) => ({
        id: j.id,
        type: 'job',
        title: j.title,
        status: j.status,
        createdAt: new Date(Number(j.created_at)).toISOString(),
      })),
      ...bids.map((b) => ({
        id: b.id,
        type: 'bid',
        title: `Bid on job ${b.job_id}`,
        status: b.status,
        createdAt: new Date(Number(b.created_at)).toISOString(),
      })),
      ...proposals.map((p) => ({
        id: p.id,
        type: 'proposal',
        title: p.title,
        status: p.status,
        createdAt: new Date(Number(p.created_at)).toISOString(),
      })),
      ...workflows.map((w) => ({
        id: w.id,
        type: 'workflow',
        title: w.title,
        status: w.state,
        createdAt: w.created_at,
      })),
      ...agentRuns.map((r) => ({
        id: r.id,
        type: 'agent_run',
        title: agentName(r.agent_id),
        status: r.status,
        createdAt: r.created_at,
      })),
      ...points.map((p) => ({
        id: p.id,
        type: 'points',
        title: p.reason,
        status: p.amount >= 0 ? 'credited' : 'charged',
        createdAt: new Date(Number(p.created_at)).toISOString(),
      })),
      ...invitations.map((i) => ({
        id: i.id,
        type: 'invitation',
        title: `Project invitation ${i.invited_by === req.user.id ? 'sent' : 'received'}`,
        status: i.status,
        // job_invitations.created_at is stored as an ISO string (new Date().toISOString()),
        // unlike the epoch-millisecond BIGINT columns the other entries above convert from —
        // wrapping it in Number() first produced NaN, so this needs the raw value, not Number(i.created_at).
        createdAt: new Date(i.created_at).toISOString(),
      })),
    ];
    items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    res.json(items.slice(0, 50));
  });
  app.get('/api/export', requirePermission('workspace:export'), async (req, res) => {
    res.attachment('lamid-one-workspace.json');
    const exported = await transaction(async () => {
      const snapshot = await state(req);
      const scoped = (table) =>
        db.prepare(`SELECT * FROM ${table} WHERE workspace_id = ?`).all(req.workspace.id);
      const [
        audit,
        members,
        jobs,
        bids,
        proposals,
        pointsLedger,
        invocations,
        progress,
        notifications,
        knowledge,
        aiPolicy,
        aiReviews,
        aiUsage,
        workflowList,
      ] = await Promise.all([
        scoped('audit'),
        scoped('workspace_members'),
        scoped('job_posts'),
        scoped('bids'),
        scoped('proposals'),
        scoped('points_ledger'),
        scoped('tool_invocations'),
        records(req.workspace.id, 'progress'),
        records(req.workspace.id, 'notification'),
        records(req.workspace.id, 'knowledge'),
        records(req.workspace.id, 'ai_policy'),
        records(req.workspace.id, 'ai_review'),
        scoped('ai_usage'),
        runtime.list(req.workspace.id),
      ]);
      return {
        schemaVersion: 1,
        scope: 'workspace',
        exportedAt: new Date().toISOString(),
        workspace: snapshot.workspace,
        objectives: snapshot.objectives,
        actions: snapshot.actions,
        reviews: snapshot.reviews,
        audit,
        members,
        jobs,
        bids,
        proposals,
        pointsLedger,
        workflows: workflowList,
        invocations,
        progress,
        notifications,
        knowledge,
        aiPolicy,
        aiReviews,
        aiUsage,
      };
    });
    res.json(exported);
  });
  // Context is fixed at signup and not editable afterward — only the name can change here.
  app.patch('/api/workspace', requirePermission('workspace:manage'), async (req, res) => {
    const input = z
      .object({ name: text.max(100) })
      .strict()
      .parse(req.body);
    await transaction(async () => {
      await db
        .prepare('UPDATE workspaces SET name = ? WHERE id = ?')
        .run(input.name, req.workspace.id);
      await log(req.workspace.id, req.user.name, 'Workspace updated', req.workspace.id, input.name);
    });
    res.json({ ok: true });
  });
  // AU-02: organization hierarchy — a workspace with workspace:manage permission can create and
  // oversee child workspaces (e.g. a global org creating per-country workspaces). This is the
  // real, buildable part of AU-02; SSO/SCIM federation across an org's own identity provider is
  // explicitly out of scope here — that requires the org's actual IdP account/credentials, not
  // more code.
  app.post('/api/workspace/children', requirePermission('workspace:manage'), async (req, res) => {
    const input = z
      .object({ name: text.max(100), context: workspaceContextSchema })
      .strict()
      .parse(req.body);
    // The new workspace is owned by the caller, so only the parent's owner may create one. A
    // concierge (who also holds workspace:manage) must not end up owning part of a client's org.
    if (req.workspace.role !== 'owner')
      return res
        .status(403)
        .json({ error: 'Only the workspace owner can create child workspaces.' });
    const childId = randomUUID();
    await transaction(async () => {
      // Each workspace carries its own daily AI allowance and storage, so an unbounded number of
      // owned workspaces would let one person drain the shared AI quota or flood the database.
      await db
        .prepare('SELECT pg_advisory_xact_lock(hashtext(?))')
        .get(`owned-workspaces:${req.user.id}`);
      const owned = (
        await db.prepare('SELECT COUNT(*) AS n FROM workspaces WHERE user_id = ?').get(req.user.id)
      ).n;
      if (owned >= maxOwnedWorkspaces)
        throw Object.assign(
          new Error(`You can own at most ${maxOwnedWorkspaces} workspaces.`),
          { status: 409 },
        );
      await db
        .prepare(
          `INSERT INTO workspaces (id, user_id, name, context, tier, member_limit, parent_workspace_id, created_at)
           VALUES (?, ?, ?, ?, 'individual', 1, ?, ?)`,
        )
        .run(
          childId,
          req.user.id,
          input.name,
          input.context,
          req.workspace.id,
          new Date().toISOString(),
        );
      await db
        .prepare('INSERT INTO workspace_members VALUES (?, ?, ?, ?, ?)')
        .run(childId, req.user.id, 'owner', 'active', Date.now());
      await log(req.workspace.id, req.user.name, 'Child workspace created', childId, input.name);
    });
    res.status(201).json(await db.prepare('SELECT * FROM workspaces WHERE id = ?').get(childId));
  });
  app.get('/api/workspace/children', requirePermission('workspace:manage'), async (req, res) => {
    res.json(
      await db
        .prepare(
          `SELECT w.id, w.name, w.context, w.tier, w.member_limit AS "memberLimit", w.created_at AS "createdAt",
                  (SELECT COUNT(*) FROM workspace_members wm WHERE wm.workspace_id = w.id AND wm.status = 'active') AS "memberCount"
           FROM workspaces w WHERE w.parent_workspace_id = ? ORDER BY w.created_at`,
        )
        .all(req.workspace.id),
    );
  });
  app.post('/api/objectives', async (req, res) => {
    const input = objectiveSchema.parse(req.body);
    if (input.status === 'Complete')
      return res
        .status(400)
        .json({ error: 'Create an active or paused objective, then review its completion.' });
    const result = await transaction(async () => {
      const result = await insert(req.workspace.id, 'objective', input);
      await log(req.workspace.id, req.user.name, 'Objective created', result.id, input.title);
      return result;
    });
    res.status(201).json(result);
  });
  app.post('/api/plans/preview', async (req, res) => {
    const input = z
      .object({
        objective: objectiveSchema,
        mode: z.enum(['template', 'ai']).default('template'),
        consent: z.boolean().default(false),
        rulesVersion: z.number().int().nonnegative().optional(),
      })
      .strict()
      .parse(req.body);
    if (input.mode === 'template') return res.json(suggestGoalPathway(input.objective));
    const policy = await readAIRules(store, req.workspace.id);
    enforceFeature(policy, 'pathways');
    if (input.rulesVersion !== policy.version)
      return res
        .status(409)
        .json({ error: 'Your AI rules changed. Reload before requesting suggestions.' });
    const provider = scopedProvider(
      store,
      aiProvider,
      req.workspace.id,
      req.user.id,
      input.consent,
      'pathways',
    );
    if (!provider)
      return res
        .status(503)
        .json({ error: 'AI is not configured. The free template remains available.' });
    const result = await provider.review({
      question:
        'Help clarify this goal and propose an ordered, feasible pathway of up to five concrete actions. Respect the stated constraints and success measure. Identify missing information as assumptions or questions; do not invent resources, dates, or results. Follow the user planningPreferences when drafting suggestions. Return advice only.',
      sources: [{ id: 'draft-goal', version: 1, kind: 'objective', data: input.objective }],
    });
    const review = aiReviewSchema.parse(result.review);
    if (!review.suggestions.length)
      return res
        .status(422)
        .json({ error: 'AI did not suggest any steps. Refine the goal or use the template.' });
    await log(
      req.workspace.id,
      req.user.name,
      'AI pathway suggested',
      req.workspace.id,
      `Rules version ${policy.version}; consent recorded; no goal or actions changed.`,
    );
    res.json({
      source: 'ai',
      approach: review.summary,
      assumptions: review.assumptions,
      rulesVersion: policy.version,
      steps: review.suggestions.map((item) => ({ title: item.title, notes: item.rationale })),
    });
  });
  app.post('/api/plans', async (req, res) => {
    const input = z
      .object({
        objective: objectiveSchema,
        nextAction: z.string().trim().max(500).default(''),
        pathway: z
          .array(z.object({ title: text, notes: longText }).strict())
          .max(10)
          .default([]),
      })
      .strict()
      .parse(req.body);
    if (input.objective.status === 'Complete')
      return res.status(400).json({ error: 'New plans cannot start complete.' });
    const result = await replayable(req, 'create-plan', input, async () => {
      const objective = await insert(req.workspace.id, 'objective', input.objective);
      await log(
        req.workspace.id,
        req.user.name,
        'Objective created',
        objective.id,
        input.objective.title,
      );
      const steps = [
        ...(input.nextAction ? [{ title: input.nextAction, notes: '' }] : []),
        ...input.pathway,
      ];
      const actions = [];
      for (const [index, step] of steps.entries()) {
        const action = await insert(req.workspace.id, 'action', {
          title: step.title,
          objectiveId: objective.id,
          status: 'Planned',
          owner: req.user.name,
          requiresApproval: false,
          dueDate: '',
          notes: step.notes,
          pathwayOrder: index + 1,
        });
        actions.push(action);
        await log(req.workspace.id, req.user.name, 'Action created', action.id, step.title);
      }
      return { objective, action: actions[0] || null, actions };
    });
    res.status(201).json(result);
  });
  app.delete('/api/objectives/:id', requirePermission('work:write'), async (req, res) => {
    const input = z
      .object({ version: z.number().int().positive(), confirm: z.literal(true) })
      .strict()
      .parse(req.body);
    await transaction(async () => {
      // Match the workflow worker's lock order before hiding its scoped objective.
      const runs = await db
        .prepare(
          'SELECT state FROM workflow_runs WHERE objective_id = ? AND workspace_id = ? FOR UPDATE',
        )
        .all(req.params.id, req.workspace.id);
      if (runs.some((run) => !['completed', 'cancelled', 'expired'].includes(run.state)))
        throw Object.assign(
          new Error('Cancel unfinished workflows for this goal before deleting it.'),
          { status: 409 },
        );
      const row = await db
        .prepare(
          "SELECT * FROM records WHERE id = ? AND workspace_id = ? AND kind = 'objective' FOR UPDATE",
        )
        .get(req.params.id, req.workspace.id);
      if (!row) throw Object.assign(new Error('Goal not found.'), { status: 404 });
      const concurrentRuns = await db
        .prepare('SELECT state FROM workflow_runs WHERE objective_id = ? AND workspace_id = ?')
        .all(row.id, req.workspace.id);
      if (concurrentRuns.some((run) => !['completed', 'cancelled', 'expired'].includes(run.state)))
        throw Object.assign(
          new Error('Cancel unfinished workflows for this goal before deleting it.'),
          { status: 409 },
        );
      if (row.version !== input.version)
        throw Object.assign(new Error('This goal changed. Reload and review it before deleting.'), {
          status: 409,
        });
      await db
        .prepare(
          "UPDATE records SET kind = 'deleted_action', version = version + 1 WHERE workspace_id = ? AND kind = 'action' AND data::jsonb ->> 'objectiveId' = ?",
        )
        .run(req.workspace.id, row.id);
      await db
        .prepare(
          "UPDATE records SET kind = 'deleted_objective', version = version + 1 WHERE id = ?",
        )
        .run(row.id);
      await db
        .prepare(
          "UPDATE records SET data = jsonb_set(data::jsonb, '{goalId}', '\"\"'::jsonb)::text, version = version + 1 WHERE workspace_id = ? AND kind = 'internal_project' AND data::jsonb ->> 'goalId' = ?",
        )
        .run(req.workspace.id, row.id);
      // F-SI-02: a deleted goal must stop being monitored and stop backing cached intelligence/
      // recommendations — previously only an explicit stage transition did this cascade.
      await db.prepare('UPDATE goal_subscriptions SET active = 0 WHERE goal_id = ?').run(row.id);
      await markResultsStale(store, {
        workspaceId: req.workspace.id,
        subjectKind: 'goal',
        subjectId: row.id,
      });
      await invalidateRecommendations(store, {
        workspaceId: req.workspace.id,
        subjectKind: 'goal',
        subjectId: row.id,
      });
      await log(
        req.workspace.id,
        req.user.name,
        'Goal deleted',
        row.id,
        'Goal and linked actions removed from active views; history retained.',
      );
    });
    res.json({ ok: true });
  });
  app.patch('/api/objectives/:id', async (req, res) => {
    const { version, ...changes } = objectiveSchema
      .partial()
      .extend({ version: z.number().int().positive() })
      .strict()
      .parse(req.body);
    const result = await transaction(async () => {
      const row = await db
        .prepare("SELECT * FROM records WHERE id = ? AND workspace_id = ? AND kind = 'objective'")
        .get(req.params.id, req.workspace.id);
      if (!row) return { code: 404, error: 'Objective not found.' };
      if (row.version !== version)
        return {
          code: 409,
          error: 'This objective changed. Reopen it to review the latest version.',
        };
      if (
        changes.status === 'Complete' &&
        (await records(req.workspace.id, 'action')).some(
          (action) => action.objectiveId === row.id && action.status !== 'Done',
        )
      )
        return {
          code: 409,
          error: 'Complete or review the remaining actions before completing this objective.',
        };
      const updated = objectiveSchema.parse({ ...JSON.parse(row.data), ...changes });
      await db
        .prepare('UPDATE records SET data = ?, version = version + 1 WHERE id = ?')
        .run(JSON.stringify(updated), row.id);
      // F-SI-02: any edit invalidates prior intelligence/recommendations computed against the
      // old state — the goal/stage route already did this on a stage change; ordinary edits
      // (objective text, constraints, etc.) did not. Completing a goal also stops its monitoring.
      await markResultsStale(store, {
        workspaceId: req.workspace.id,
        subjectKind: 'goal',
        subjectId: row.id,
      });
      await invalidateRecommendations(store, {
        workspaceId: req.workspace.id,
        subjectKind: 'goal',
        subjectId: row.id,
      });
      if (updated.status === 'Complete')
        await db.prepare('UPDATE goal_subscriptions SET active = 0 WHERE goal_id = ?').run(row.id);
      await log(
        req.workspace.id,
        req.user.name,
        'Objective updated',
        row.id,
        `${updated.title} · ${updated.status} (prior version ${row.version})`,
      );
      return { ...updated, id: row.id, version: row.version + 1 };
    });
    if (result.error) return res.status(result.code).json({ error: result.error });
    res.json(result);
  });
  app.post('/api/actions', async (req, res) => {
    const input = actionSchema.parse(req.body);
    if (input.status !== 'Planned')
      return res.status(400).json({ error: 'New actions must start as Planned.' });
    const result = await transaction(async () => {
      const objective = await db
        .prepare(
          "SELECT data FROM records WHERE id = ? AND workspace_id = ? AND kind = 'objective' FOR UPDATE",
        )
        .get(input.objectiveId, req.workspace.id);
      if (!objective) throw Object.assign(new Error('Objective not found.'), { status: 404 });
      if (JSON.parse(objective.data).status === 'Complete')
        throw Object.assign(new Error('Reopen this objective before adding actions.'), {
          status: 409,
        });
      const result = await insert(req.workspace.id, 'action', input);
      await log(req.workspace.id, req.user.name, 'Action created', result.id, input.title);
      return result;
    });
    res.status(201).json(result);
  });
  app.patch('/api/actions/:id', async (req, res) => {
    const input = z
      .object({
        version: z.number().int().positive(),
        status: z.enum(['Planned', 'In progress', 'Needs review', 'Done', 'Paused']),
        decision: z.enum(['approve', 'return']).optional(),
      })
      .strict()
      .parse(req.body);
    const result = await transaction(async () => {
      const row = await db
        .prepare("SELECT * FROM records WHERE id = ? AND workspace_id = ? AND kind = 'action'")
        .get(req.params.id, req.workspace.id);
      if (!row) return { code: 404, error: 'Action not found.' };
      if (row.version !== input.version)
        return { code: 409, error: 'This action changed. Refresh and review the latest version.' };
      const data = JSON.parse(row.data);
      if (
        (input.decision || (data.status === 'Needs review' && input.status === 'Done')) &&
        !permissionsFor(req.workspace.role).includes('review:decide')
      )
        return { code: 403, error: 'Only a workspace owner can record review decisions.' };
      if (
        input.decision &&
        !(
          data.status === 'Needs review' &&
          ((input.decision === 'approve' && input.status === 'Done') ||
            (input.decision === 'return' && input.status === 'In progress'))
        )
      )
        return { code: 400, error: 'The review decision does not match this transition.' };
      const transitions = {
        Planned: ['In progress', 'Paused'],
        'In progress': ['Needs review', 'Done', 'Paused'],
        'Needs review': ['Done', 'In progress', 'Paused'],
        Paused: ['Planned'],
        Done: [],
      };
      if (!transitions[data.status].includes(input.status))
        return { code: 400, error: 'This status transition is not allowed.' };
      if (
        data.requiresApproval &&
        input.status === 'Done' &&
        !(data.status === 'Needs review' && input.decision === 'approve')
      )
        return { code: 403, error: 'Review and approve this action before completing it.' };
      if (
        data.status === 'Needs review' &&
        input.status === 'In progress' &&
        input.decision !== 'return'
      )
        return { code: 400, error: 'Record a return decision for this review.' };
      const updated = { ...data, status: input.status };
      await db
        .prepare('UPDATE records SET data = ?, version = version + 1 WHERE id = ?')
        .run(JSON.stringify(updated), row.id);
      await log(
        req.workspace.id,
        req.user.name,
        input.decision === 'approve'
          ? 'Action approved'
          : input.decision === 'return'
            ? 'Action returned for changes'
            : 'Action status changed',
        row.id,
        `${data.title}: ${data.status} → ${input.status} (reviewed version ${row.version})`,
      );
      return { ...updated, id: row.id, version: row.version + 1 };
    });
    if (result.error) return res.status(result.code).json({ error: result.error });
    res.json(result);
  });
  app.post('/api/reviews', async (req, res) => {
    const input = reviewSchema.parse(req.body);
    const result = await transaction(async () => {
      const result = await insert(req.workspace.id, 'review', input);
      await log(req.workspace.id, req.user.name, 'Weekly review saved', result.id, input.next);
      return result;
    });
    res.status(201).json(result);
  });
  mountWorkflows(app, store, runtime);
  mountKnowledge(app, store);
  mountAI(app, store, aiProvider);
  mountAgents(app, store, agentRuntime, { spendLimiter });
  mountModelRegistry(app, store);
  mountAccountServices(app, store, { verifyCurrentPassword, ecosystemAdminEmails });
  mountProjects(app, store, { aiProvider, ecosystemAdminEmails });
  mountTasks(app, store);
  mountGoals(app, store);
  mountGoalNavigator(app, store);
  mountOrchestrator(app, store, orchestrator);
  mountGrowth(app, store);
  mountNativeConnectors(app, store, connectorOAuth);
  mountConnectors(app, store);
  mountGroupwareIntegration(app, store, { ecosystemAdminEmails });
  mountReturnState(app, store);
  mountSignals(app, store);
  mountFiles(app, store);
  mountKyc(app, store, { ecosystemAdminEmails });
  mountCreationStudio(app, store);
  mountExpertWatches(app, store);
  mountIntelligence(app, store);
  mountRecommendations(app, store);
  mountOutcomeAttribution(app, store);
  mountExpertContextPackage(app, store);
  mountContextTransfer(app, store);
  mountPayments(app, store, { paymentProvider, ecosystemAdminEmails });
  mountPointsPurchase(app, store, { paymentProvider });
  mountDocuments(app, store);
  mountFx(app, store);
  mountConcierge(app, store, { ecosystemAdminEmails });
  mountBilling(app, store, { paymentProvider, ecosystemAdminEmails });
  mountFinance(app, store);
  mountPaymentOperations(app, store, { paymentProvider, ecosystemAdminEmails });
  mountPeople(app, store);
  mountEngines(app, store);
  mountCapabilityRuns(app, store);
  mountDelivery(app, store);
  mountPricing(app, store, { ecosystemAdminEmails });
  mountPlans(app, store, { paymentProvider, settlementAmount });
  mountTalent(app, store, { ecosystemAdminEmails });
  mountReputation(app, store);
  mountScoping(app, store, { ecosystemAdminEmails });
  mountBooking(app, store);
  mountExpertTeams(app, store);
  mountHandoff(app, store);
  mountOutcomes(app, store);
  mountLearning(app, store, { ecosystemAdminEmails });
  mountInvitations(app, store);
  mountMessaging(app, store);
  mountEstimator(app, store);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
  app.use((error, req, res, _next) => {
    if (res.headersSent) return _next(error);
    if (error instanceof z.ZodError)
      return res.status(400).json({
        error: error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '),
      });
    if (error.type === 'entity.parse.failed')
      return res.status(400).json({ error: 'Invalid JSON.' });
    if (error.type === 'entity.too.large')
      return res.status(413).json({ error: 'Request is too large.' });
    const databaseFailure = databaseFailureResponse(error, {
      readOnly: ['GET', 'HEAD'].includes(req.method),
    });
    const status =
      databaseFailure?.status ||
      (Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599
        ? error.status
        : 500);
    if (status < 500) return res.status(status).json({ error: error.message });
    errorLogger('http_error', {
      requestId: req.requestId,
      method: req.method,
      path: req.path,
      status,
      ...(req.user?.id ? { userId: req.user.id } : {}),
      error: errorDetails(error),
    });
    res.locals.errorLogged = true;
    if (databaseFailure)
      return res.set('Retry-After', String(databaseFailure.retryAfter)).status(status).json({
        error: databaseFailure.message,
        code: databaseFailure.code,
        requestId: req.requestId,
      });
    res.status(status).json({
      error: status === 500 ? 'Something went wrong. Please try again.' : error.message,
      requestId: req.requestId,
    });
  });
  return { app, store, runtime, agentRuntime, mail: accounts.mail };
}
