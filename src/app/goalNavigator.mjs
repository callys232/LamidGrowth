/**
 * Goal Navigator — one front door for every request, so a person states what they want in their
 * own words and the workspace works out which tool, specialist or area handles it, against which
 * of their goals, without them learning the route map or retyping a goal.
 *
 *   route()      free text  → the goal it is about (or a goal worth capturing) + ranked, tailored
 *                             suggestions (catalog tools, Companion specialists, workspace areas)
 *   prefill()    tool+goal  → that tool's input, from this goal's last run of the tool, else from
 *                             the goal's own fields (title, success measure, dates, all goals)
 *   advance      after a completed tool run on a goal, the goal's lifecycle moves forward when the
 *                             result is evidence for the next stage — governed by the user's AI
 *                             rule `changes['goal.advance']` (block / ask / allow)
 *
 * Everything here is deterministic: no model call, no invented figures. Prefill only copies what
 * the person already recorded (goal fields, their own earlier input) — never example numbers.
 */
import { z } from 'zod';
import { TOOLS, PRIMARY, CODE_TO_TOOL, inputSpecFor } from './toolCatalog/catalog.mjs';
import { STAGES, TRANSITIONS, TERMINAL } from './goals.mjs';
import { chooseAgent } from './companionRouting.mjs';
import { readAIRules } from './aiRules.mjs';
import { hasToolAccess } from './entitlements.mjs';
import { purchasedIds, sourceIds, ENGINE_POINTS_COST } from './engines.mjs';
import { invalidateRecommendations } from './recommendations.mjs';
import { emitDomainEvent } from './connectors.mjs';
import { requirePermission } from './policy.mjs';
import { learnedOutcomes, boostFrom, applyBoost } from './orchestrationFeedback.mjs';

/* ── Language ─────────────────────────────────────────────────────────────── */

const STOPWORDS = new Set(
  `a an the and or but of to in on at by for with from into onto about as is are was were be been
  being am do does did doing have has had i me my we our us you your it its this that these those
  what which who whom how why when where can could should would will shall may might must need
  want wants wanted like get got make made let lets please help also just so very really more most
  some any all each every than then there here out up down over under again new one two use using
  thing things way something next keep keeps sure everyone every business businesses company
  companies day days week weeks month months year years time`.split(/\s+/),
);

/** Word families the stemmer cannot see (growth/grow, sales/sell). */
const FOLD = {
  growth: 'grow',
  sale: 'sell',
  sold: 'sell',
  hir: 'hire',
  hiring: 'hire',
  transformat: 'transform',
  decis: 'decid',
  deci: 'decid',
  digitis: 'digital',
  digitiz: 'digital',
  automat: 'automat',
  complianc: 'compliant',
  complian: 'compliant',
  certificat: 'certifi',
  certify: 'certifi',
  certifi: 'certifi',
};

/** Light stemmer: enough to fold plurals and verb forms (risks→risk, hiring→hire, planned→plan). */
export function stem(word) {
  let w = word;
  // Plurals first, so "decisions" and "decision" reach the same family below.
  if (w.length > 5 && w.endsWith('ies')) return FOLD[`${w.slice(0, -3)}y`] ?? `${w.slice(0, -3)}y`;
  if (w.length > 4 && /(ss|sh|ch|x|z)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  // Word families across parts of speech: promotion/promoted, automation/automate,
  // digitally/digital, adoption/adopt; then verb forms: hiring/hire, planned/plan.
  if (w.length > 6 && w.endsWith('ion')) w = w.slice(0, -3);
  else if (w.length > 6 && w.endsWith('ally')) w = w.slice(0, -2);
  else if (w.length > 5 && w.endsWith('ly') && !w.endsWith('ply')) w = w.slice(0, -2);
  else if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  if (w.length > 3 && /([b-df-hj-np-tv-z])\1$/.test(w)) w = w.slice(0, -1); // planning → plann → plan
  if (w.length > 4 && w.endsWith('e')) w = w.slice(0, -1); // hire / hiring → hir
  return FOLD[w] ?? w;
}

export function normalise(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim();
}

export function tokens(text) {
  return normalise(text)
    .split(' ')
    .filter((w) => w.length > 1 && !STOPWORDS.has(w))
    .map(stem);
}

/* ── What each tool is for, in the words people actually use ─────────────── */

/** Everyday phrasing per catalog tool. Names and purposes alone miss how people ask ("am I going
 * to run out of money" → 13-week cash). Multi-word entries match as phrases and weigh more. */
const CORE_PHRASES = {
  T01: ['purpose', 'mission', 'vision', 'values', 'why we exist', 'what we stand for', 'direction'],
  T02: ['alignment', 'aligned', 'initiatives', 'spend', 'budget allocation', 'strategy alignment'],
  T03: [
    'prioritise',
    'prioritize',
    'priorities',
    'rank',
    'ranking',
    'which first',
    'focus on',
    'enter first',
    'do first',
    'start with',
  ],
  T04: [
    'okr',
    'key results',
    'on track',
    'on pace',
    'execution',
    'progress against target',
    'target',
  ],
  T05: [
    'market',
    'competitor',
    'pestle',
    'external',
    'environment',
    'regulation change',
    'economy',
    'trends',
  ],
  T63: ['operating model', 'structure', 'org design', 'organisation design', 'reorganise'],
  T06: ['throughput', 'cycle time', 'delivery speed', 'flow', 'wip', 'how fast we deliver'],
  T07: ['drift', 'stable', 'stability', 'variation', 'trend', 'control chart', 'metric moving'],
  T08: ['dependency', 'dependencies', 'waiting on', 'blocked by', 'handoff'],
  T09: ['capacity', 'workload', 'overloaded', 'too much work', 'stretched', 'bandwidth'],
  T10: [
    'bottleneck',
    'process improvement',
    'slow process',
    'efficiency',
    'streamline',
    'optimise',
  ],
  T11: [
    'root cause',
    'why is',
    'why are',
    'why do',
    'why does',
    'why did',
    'problem',
    'went wrong',
    'failing',
    'keeps happening',
    'diagnose',
    'churn',
    'cancel',
    'complaints',
  ],
  T12: ['meetings', 'operating rhythm', 'cadence', 'too many meetings', 'standup'],
  T13: ['productivity', 'output', 'rework', 'per hour', 'efficiency'],
  T14: ['collaboration', 'silos', 'network', 'who works with', 'communication'],
  T15: ['software', 'technology', 'tools cost', 'licence', 'license', 'roi of tech', 'saas'],
  T16: ['innovation', 'ideas', 'pipeline', 'new products', 'funnel'],
  T17: ['data quality', 'bad data', 'reporting accuracy', 'data errors', 'wrong numbers'],
  T18: ['decision quality', 'good decision', 'right decision', 'should i decide'],
  T19: ['decision log', 'decisions pending', 'stalled decisions', 'decision register'],
  T20: ['raci', 'who decides', 'decision rights', 'accountability', 'sign off', 'approval limits'],
  T21: [
    'compare options',
    'choose between',
    'which option',
    'which of',
    'should we choose',
    'alternatives',
    'versus',
    'vs',
    'choose',
    'pick',
  ],
  T22: ['scenario', 'what if', 'expected value', 'best case', 'worst case', 'uncertain'],
  T23: ['cost of delay', 'urgent', 'timing', 'deadline', 'when to', 'delay'],
  T24: ['conflict', 'competing goals', 'contradict', 'trade off', 'tradeoff', 'clash'],
  T25: ['stakeholder', 'stakeholders', 'buy in', 'influence', 'who cares', 'sponsor'],
  T26: ['force field', 'resistance', 'barriers', 'drivers', 'what helps', 'what stops'],
  T27: ['how to decide', 'decision method', 'approach to decide', 'cynefin'],
  T30: [
    'benefits',
    'lessons learned',
    'after action',
    'retrospective',
    'did it work',
    'review results',
  ],
  T35: ['forecast accuracy', 'predictions', 'calibration', 'how good are our forecasts'],
  T28: ['early warning', 'warning signs', 'indicators', 'red flags', 'leading indicators'],
  T29: ['risk', 'risks', 'risk register', 'threat', 'what could go wrong', 'mitigate'],
  T36: ['continuity', 'disaster', 'outage', 'business continuity', 'recovery', 'backup plan'],
  T37: ['cyber', 'security', 'hack', 'breach', 'phishing', 'it security'],
  T39: ['resilience', 'resilient', 'shocks', 'withstand'],
  T32: ['governance', 'board', 'oversight', 'directors'],
  T33: ['commitments', 'obligations', 'contracts due', 'promises', 'renewals'],
  T34: ['compliance', 'regulatory', 'regulation', 'audit', 'legal requirements', 'policy'],
  T38: ['ethics', 'integrity', 'fraud', 'conduct', 'whistleblowing'],
  T61: ['financial controls', 'controls', 'approvals process', 'segregation of duties'],
  T31: ['culture', 'values in practice', 'behaviours', 'morale'],
  T40: ['skills gap', 'skills', 'competence', 'capability gap', 'training needs', 'upskill'],
  T41: ['workforce plan', 'headcount', 'hiring plan', 'hire', 'recruit', 'staffing'],
  T42: ['succession', 'bench strength', 'key person', 'successor', 'if someone leaves'],
  T43: [
    'hr metrics',
    'staff turnover',
    'employee turnover',
    'turnover',
    'attrition',
    'absence',
    'time to hire',
    'retention',
    'people leaving',
  ],
  T44: ['performance potential', '9 box', 'nine box', 'talent review', 'high potential'],
  T45: ['engagement', 'enps', 'employee survey', 'staff happiness', 'satisfaction'],
  T46: ['training roi', 'development roi', 'learning impact', 'programme value'],
  T47: ['360', 'competency review', 'feedback', 'appraisal'],
  T48: ['promotion', 'ready for', 'next role', 'career', 'readiness'],
  T49: ['change readiness', 'ready for change', 'rollout', 'transformation readiness', 'adoption'],
  T50: [
    'transformation',
    'programme',
    'milestones',
    'project tracker',
    'slippage',
    'behind schedule',
  ],
  T51: [
    'growth opportunity',
    'opportunities',
    'new market',
    'markets',
    'enter',
    'expand',
    'expansion',
    'grow',
  ],
  T52: ['growth pathways', 'growth options', 'how to grow', 'scale', 'scaling'],
  T53: ['growth plan', 'feasibility', 'can we deliver', 'plan', 'roadmap', 'sequence'],
  T54: ['modernise', 'modernize', 'digital roadmap', 'upgrade systems', 'modernisation'],
  T55: ['digital maturity', 'digital', 'automation', 'digitise', 'digitize'],
  T56: ['financial health', 'ratios', 'profitability', 'margins', 'liquidity', 'p&l'],
  T57: ['cash', 'cash flow', 'run out of money', 'runway', 'forecast', '13 week', 'burn'],
  T58: ['kpi tree', 'what drives', 'drivers', 'revenue growth', 'return on equity', 'roe'],
  T59: ['costs', 'spending', 'expenses', 'cut costs', 'cost reduction', 'overspend'],
  T60: ['valuation', 'worth', 'value of business', 'dcf', 'investor', 'sell the business'],
  T62: ['finance function', 'accounting maturity', 'month end', 'finance team'],
};

/** How people state goals rather than problems, by who is asking — an individual's career move, a
 * creator's audience, a founder's raise, an institution's audit. Kept apart from the core
 * phrases so the vocabulary each kind of user brings is easy to review and extend; checked by
 * tests/fixtures/goal-routing-corpus.mjs. */
const GOAL_LANGUAGE = {
  // Careers (individuals, professionals)
  T48: [
    'promoted',
    'promote',
    'senior',
    'new job',
    'better job',
    'better paying',
    'switch careers',
    'career change',
    'team lead',
    'apply for',
    'role',
  ],
  T40: [
    'learn',
    'missing skills',
    'new skills',
    'digital skills',
    'skills am i missing',
    'qualifications',
  ],
  T47: ['performance review', 'ask for a raise', 'pay rise', 'salary review', 'useful feedback'],
  // Decisions
  T21: [
    'decide whether',
    'whether to',
    'job offer',
    'or stay',
    'freelance',
    'pivot',
    'compare',
    'vendors',
    'which platform',
    'go with',
  ],
  T18: ['hard call', 'big decision', 'tough decision', 'cancel the project'],
  T22: [
    'what happens if',
    'what would happen if',
    'runs late',
    'pricing',
    'raise prices',
    'day rate',
    'rate',
  ],
  // Money (personal and business)
  T59: [
    'save money',
    'pay off',
    'debt',
    'spend less',
    'monthly spending',
    'stock',
    'inventory',
    'warehouse',
    'operating costs',
  ],
  T57: [
    'paying us late',
    'paid late',
    'late payments',
    'invoices',
    'unpredictable',
    'income',
    'running out',
    'run out',
    'months of runway',
  ],
  T56: ['bank loan', 'loan', 'profit margins', 'creditworthy'],
  T58: ['recurring revenue', 'mrr', 'arr', 'revenue'],
  T60: [
    'seed round',
    'raise a',
    'raise funding',
    'fundraising',
    'funding round',
    'investors',
    'investor meetings',
    'startup worth',
    'company worth',
    'sell the business',
    'exit',
  ],
  // Growth (creators, founders, SMEs)
  T51: [
    'audience',
    'followers',
    'subscribers',
    'sponsorships',
    'sponsors',
    'customers',
    'repeat customers',
    'new countries',
    'new location',
    'second shop',
    'paid course',
    'launch',
    'users',
    'product market fit',
    'win more',
    'more clients',
  ],
  T52: ['grow my', 'income streams', 'monetise', 'monetize'],
  T53: ['paid course', 'launch plan', 'strategic plan', 'five year plan'],
  // Work and delivery (teams)
  T09: [
    'overwhelmed',
    'too many things',
    'burning out',
    'burnout',
    'burn out',
    'too busy',
    'missing deadlines',
  ],
  T12: ['publish consistently', 'routine', 'consistently'],
  T06: [
    'ship',
    'take too long',
    'lead time',
    'delivery time',
    'ship features',
    'speed up',
    'slipping',
  ],
  T10: ['speed up', 'manual', 'take too long', 'waste'],
  T11: ['keep coming back', 'same bugs', 'bugs', 'recurring problem', 'cancelling', 'quitting'],
  T14: ['do not talk', 'dont talk', 'silo', 'work together', 'between teams', 'talk to each other'],
  T08: ['blocked', 'waiting on another', 'another department'],
  T20: ['signs off', 'who approves', 'who decides'],
  T04: [
    'set goals',
    'track goals',
    'goals for the year',
    'track them',
    'track progress',
    'kpis',
    'clear goals',
  ],
  T03: ['focus on first', 'what to focus on', 'focus', 'priorities for'],
  // People (SMEs, enterprises)
  T43: ['keep leaving', 'staff leaving', 'people quitting', 'quit'],
  T45: ['morale', 'unhappy staff', 'motivation'],
  T41: ['first five engineers', 'engineers', 'workforce plan', 'next three years'],
  T42: ['executive team', 'succession'],
  // Change and transformation (enterprises, institutions)
  T55: [
    'digitally',
    'digital transformation',
    'transform',
    'automate',
    'manual reporting',
    'paperless',
  ],
  T54: ['migration', 'erp', 'new system', 'legacy', 'platform migration', 'replace our system'],
  T49: ['roll out', 'adopt', 'get staff to use', 'every site', 'resistance to change'],
  T50: ['migration', 'deliver the', 'roll out', 'every site', 'by june'],
  T63: [
    'restructure',
    'product lines',
    'reorganisation',
    'reorganization',
    'merge the',
    'merge two',
  ],
  T62: ['finance teams', 'merge the two finance'],
  T02: ['business unit', 'align every', 'new strategy'],
  // Risk, compliance and governance (institutions, regulated businesses)
  T34: [
    'compliant',
    'data protection',
    'gdpr',
    'tax',
    'taxes',
    'file on time',
    'iso',
    'certification',
    'certified',
    'law',
    'regulator',
    'external audit',
    '27001',
  ],
  T33: [
    'grant condition',
    'grant conditions',
    'reporting deadline',
    'deadlines we owe',
    'file on time',
  ],
  T32: ['board governance', 'board to approve', 'board approval'],
  T61: ['external audit', 'procurement'],
  T38: ['procurement fraud', 'bribery', 'kickbacks'],
  T37: ['ransomware', 'malware', 'cyber attack', 'hacked'],
  T36: [
    'went down',
    'goes down',
    'data centre',
    'data center',
    'keep services running',
    'supplier goes bust',
    'supplier fails',
    'crisis',
  ],
  T39: ['crisis', 'keep running', 'bounce back'],
  T29: ['risk culture', 'runs late'],
  T25: ['get the board', 'disagree', 'win support', 'convince'],
  T01: ['mission and values', 'our direction', 'company mission'],
  T30: ['impact', 'donors', 'show results', 'show impact'],
  T46: ['impact of our programmes', 'programme impact'],
  T15: ['technology investments', 'paying off', 'software vendors'],
  T05: ['new countries', 'product market fit', 'market fit'],
};

export const TOOL_PHRASES = Object.fromEntries(
  Object.entries(CORE_PHRASES).map(([id, phrases]) => [
    id,
    [...new Set([...phrases, ...(GOAL_LANGUAGE[id] ?? [])])],
  ]),
);

/** Workspace areas a request may belong to instead of a calculator. Paths are internal: the UI
 * navigates there; the person is never asked to know them. */
export const DESTINATIONS = [
  {
    id: 'opportunities',
    title: 'Find or post work',
    why: 'Post a job for specialists to bid on, or find work to bid on yourself.',
    href: '/os/opportunities',
    phrases: [
      'hire',
      'freelancer',
      'contractor',
      'post a job',
      'job post',
      'bid',
      'gig',
      'find work',
      'outsource',
    ],
  },
  {
    id: 'scoping',
    title: 'Scope a project with an expert',
    why: 'Turn the need into a clear scope an expert can quote and deliver.',
    href: '/os/scoping/new',
    phrases: ['expert', 'consultant', 'specialist', 'advisor', 'scope', 'need someone'],
  },
  {
    id: 'learning',
    title: 'Learning paths',
    why: 'Build the skill yourself with a structured path and certificate.',
    href: '/os/learning',
    phrases: ['learn', 'course', 'training', 'certificate', 'study', 'teach me', 'upskill myself'],
  },
  {
    id: 'actions',
    title: 'Plan the next actions',
    why: 'Break the goal into dated actions with owners, and track them.',
    href: '/os/consistency',
    phrases: ['task', 'to do', 'todo', 'next step', 'action plan', 'break down', 'steps'],
  },
  {
    id: 'workflows',
    title: 'Automate it',
    why: 'Set up a workflow that repeats the work on a schedule, under your approval rules.',
    href: '/os/workflows',
    phrases: [
      'automate',
      'workflow',
      'every week',
      'every month',
      'recurring',
      'remind me',
      'schedule',
    ],
  },
  {
    id: 'progress',
    title: 'Review progress',
    why: 'See what has moved, what has stalled, and record a reflection.',
    href: '/os/progress',
    phrases: ['progress', 'how am i doing', 'how are we doing', 'status update', 'reflect'],
  },
];

/** Companion specialists worth surfacing by name — they draft documents or act on records,
 * which no calculator does. General chat (context-curator) is the fallback, not a suggestion. */
const SPECIALIST_TITLES = {
  'proposal-drafter': 'Draft the proposal',
  'scope-builder': 'Draft the scope',
  'sow-builder': 'Draft a statement of work',
  'brief-builder': 'Draft the brief',
  'acceptance-builder': 'Write acceptance criteria',
  'deliverable-builder': 'Define the deliverables',
  'invoice-generator': 'Prepare the invoice',
  'quote-generator': 'Prepare a quote',
  'estimate-generator': 'Prepare an estimate',
  'contract-builder': 'Draft the contract',
  'change-order': 'Raise a change order',
  'market-intelligence': 'Read the market',
  'experiment-builder': 'Design an experiment',
  'performance-analytics': 'Analyse performance',
  'goal-advisor': 'Get goal advice',
};

/** Concepts: families of everyday words that all point at the same kind of need, so a phrasing
 * nobody wrote down still lands ("more views on my videos", "fans", "listeners" → audience
 * growth). A message that uses any word of a family gives that family's tools a boost; the first
 * tool listed is the closest fit and gets the most. Words are stemmed like the message. */
export const CONCEPTS = {
  career: {
    words: [
      'career',
      'promoted',
      'promotion',
      'become',
      'manager',
      'job',
      'role',
      'position',
      'interview',
      'cv',
      'resume',
      'employer',
      'salary',
      'ask for a raise',
      'pay rise',
      'my performance review',
    ],
    tools: ['T48', 'T40'],
  },
  skills: {
    words: [
      'skill',
      'learn',
      'certified',
      'certificate',
      'qualification',
      'course',
      'upskill',
      'study',
      'expertise',
    ],
    tools: ['T40', 'T48'],
  },
  decision: {
    words: [
      'decide',
      'decision',
      'choose',
      'choice',
      'between',
      'whether',
      'accept',
      'offer',
      'option',
      'pick',
      'versus',
      'dilemma',
      'compare',
      'independent',
      'freelance',
      'in house',
      'agency',
    ],
    tools: ['T21', 'T18', 'T22'],
  },
  audience: {
    words: [
      'audience',
      'views',
      'viewers',
      'fans',
      'followers',
      'subscribers',
      'listeners',
      'readers',
      'community',
      'reach',
      'visibility',
      'brand',
    ],
    tools: ['T51', 'T52'],
  },
  sell: {
    words: [
      'sell',
      'merch',
      'monetise',
      'monetize',
      'sponsor',
      'customers',
      'clients',
      'paying',
      'sales',
      'deals',
      'win',
      'bigger',
      'leads',
    ],
    tools: ['T51', 'T52'],
  },
  fundraise: {
    words: [
      'investor',
      'investors',
      'seed',
      'series a',
      'series b',
      'fundraise',
      'fundraising',
      'funding',
      'valuation',
      'valued at',
      'worth',
      'equity',
      'raise money',
      'raise funds',
      'raise capital',
      'raise a',
      'loan',
      'exit',
      'sell the business',
      'sell my business',
      'sell the company',
    ],
    tools: ['T60', 'T57', 'T56'],
  },
  cash: {
    words: [
      'cash',
      'runway',
      'owe',
      'overdue',
      'invoice',
      'late',
      'receivable',
      'payment',
      'liquidity',
      'bills',
    ],
    tools: ['T57', 'T56'],
  },
  spend: {
    words: [
      'spend',
      'spending',
      'expense',
      'cost',
      'save',
      'saving',
      'savings',
      'budget',
      'debt',
      'afford',
      'cheaper',
      'prices',
    ],
    tools: ['T59', 'T57'],
  },
  overload: {
    words: [
      'overwhelmed',
      'overloaded',
      'burnt',
      'burnout',
      'exhausted',
      'busy',
      'procrastinating',
      'procrastinate',
      'juggling',
      'capacity',
      'stretched',
      'bandwidth',
    ],
    tools: ['T09', 'T03', 'T13'],
  },
  speed: {
    words: [
      'velocity',
      'throughput',
      'slow',
      'faster',
      'speed',
      'ship',
      'delays',
      'delayed',
      'late',
    ],
    tools: ['T06', 'T10'],
  },
  ownership: {
    words: [
      'owns',
      'owner',
      'ownership',
      'accountable',
      'accountability',
      'responsible',
      'unclear',
      'approve',
      'approval',
    ],
    tools: ['T20'],
  },
  systems: {
    words: [
      'cloud',
      'servers',
      'migrate',
      'migration',
      'system',
      'systems',
      'platform',
      'erp',
      'crm',
      'legacy',
      'software',
      'infrastructure',
    ],
    tools: ['T54', 'T55', 'T50'],
  },
  digital: {
    words: ['ai', 'digital', 'automate', 'automation', 'paperless', 'technology', 'tech', 'online'],
    tools: ['T55', 'T49'],
  },
  development: {
    words: ['training', 'development', 'coaching', 'mentoring', 'programme', 'program'],
    tools: ['T46', 'T40'],
  },
  impact: {
    words: ['funders', 'donors', 'grant', 'outcomes', 'impact', 'beneficiaries', 'results'],
    tools: ['T30', 'T04'],
  },
  theft: {
    words: [
      'fraud',
      'theft',
      'stolen',
      'stealing',
      'missing',
      'embezzle',
      'bribery',
      'corruption',
      'leakage',
    ],
    tools: ['T38', 'T61'],
  },
  disaster: {
    words: [
      'flood',
      'fire',
      'pandemic',
      'outage',
      'disaster',
      'crisis',
      'earthquake',
      'strike',
      'disruption',
      'continue operating',
      'keep operating',
      'keep running',
      'goes down',
      'went down',
    ],
    tools: ['T36', 'T39'],
  },
  governingBody: {
    words: ['trustees', 'board', 'governors', 'council', 'committee', 'shareholders'],
    tools: ['T32', 'T25'],
  },
  agreement: {
    words: [
      'agree',
      'agreement',
      'disagree',
      'convince',
      'persuade',
      'buy in',
      'win support',
      'consensus',
      'approve',
      'sign off',
      'backing',
    ],
    tools: ['T25', 'T24'],
  },
  people: {
    words: ['staff', 'employees', 'workers', 'volunteers', 'workforce'],
    tools: ['T43', 'T45'],
  },
  morale: {
    words: ['morale', 'engagement', 'motivation', 'unhappy', 'happy', 'satisfaction', 'feel'],
    tools: ['T45', 'T31'],
  },
  regulation: {
    words: [
      'regulation',
      'regulations',
      'regulatory',
      'compliant',
      'compliance',
      'law',
      'legal',
      'licence',
      'license',
      'vat',
      'tax',
      'gdpr',
      'safeguarding',
      'register',
      'inspection',
      'audit',
      'iso',
      'certification',
      'accreditation',
    ],
    tools: ['T34', 'T33'],
  },
  security: {
    words: ['cyber', 'hack', 'hacked', 'ransomware', 'phishing', 'breach', 'malware', 'attack'],
    tools: ['T37'],
  },
  workload: {
    words: ['projects', 'priorities', 'once', 'too many', 'focus'],
    tools: ['T09', 'T03'],
  },
  problems: {
    words: [
      'cancel',
      'cancelling',
      'complaints',
      'complain',
      'churn',
      'refunds',
      'returns',
      'bugs',
      'failing',
      'broken',
      'errors',
      'defects',
      'mistakes',
      'keeps happening',
      'coming back',
    ],
    tools: ['T11', 'T43'],
  },
  retention: {
    words: [
      'resigning',
      'resign',
      'resignations',
      'quitting',
      'quit',
      'leaving',
      'dropping out',
      'turnover',
      'attrition',
      'retain',
      'retention',
    ],
    tools: ['T43', 'T42', 'T11'],
  },
  personalFinance: {
    words: [
      'my finances',
      'our finances',
      'personal finances',
      'house',
      'mortgage',
      'pension',
      'retire',
      'retirement',
      'savings',
      'emergency fund',
      'salary',
      'household',
    ],
    tools: ['T59', 'T57'],
  },
  expansion: {
    words: [
      'franchise',
      'branch',
      'branches',
      'location',
      'expand',
      'expansion',
      'new market',
      'abroad',
      'export',
      'diversify',
      'scale',
      'product market fit',
      'market fit',
    ],
    tools: ['T51', 'T53', 'T52'],
  },
  filings: {
    words: [
      'accounts',
      'annual',
      'filing',
      'file',
      'returns',
      'deadline',
      'deadlines',
      'reporting',
      'submit',
    ],
    tools: ['T33', 'T34'],
  },
  merger: {
    words: ['merge', 'merger', 'combine', 'integrate', 'acquisition', 'acquire'],
    tools: ['T63', 'T49', 'T22'],
  },
  sustainability: {
    words: [
      'carbon',
      'emissions',
      'net zero',
      'sustainability',
      'sustainable',
      'esg',
      'climate',
      'waste',
    ],
    tools: ['T04', 'T58', 'T53'],
  },
  workPattern: {
    words: ['four day', 'remote', 'hybrid', 'flexible working', 'shift'],
    tools: ['T22', 'T49', 'T13'],
  },
  strategy: {
    words: [
      'strategy',
      'strategic',
      'direction',
      'vision',
      'mission',
      'purpose',
      'priorities',
      'long term',
    ],
    tools: ['T01', 'T04', 'T03'],
  },
  hobby: {
    words: ['hobby', 'side hustle', 'side project', 'passion'],
    tools: ['T52', 'T51', 'T53'],
  },
  adoption: {
    words: [
      'adopt',
      'adoption',
      'rollout',
      'roll out',
      'resistance',
      'resist',
      'change programme',
      'change management',
      'onboard',
      'uptake',
    ],
    tools: ['T49', 'T50'],
  },
};

const CONCEPT_INDEX = Object.entries(CONCEPTS).map(([id, c]) => ({
  id,
  words: new Set(c.words.filter((w) => !w.includes(' ')).map(stem)),
  phrases: c.words.filter((w) => w.includes(' ')).map(normalise),
  tools: c.tools,
}));

/* ── Index ───────────────────────────────────────────────────────────────── */

const TOOL_INDEX = Object.entries(TOOLS).map(([toolId, tool]) => {
  const phrases = TOOL_PHRASES[toolId] ?? [];
  return {
    toolId,
    name: new Set(tokens(tool.name)),
    purpose: new Set(tokens(tool.purpose)),
    area: stem(tool.area.toLowerCase()),
    words: new Set(phrases.filter((p) => !p.includes(' ')).flatMap(tokens)),
    phrases: phrases.filter((p) => p.includes(' ')).map(normalise),
  };
});

/** Ranks catalog tools for a request. Scores are relative; `confidence` is 0–1 against the best. */
/** Requests about using the app itself — passwords, signing in, settings, invites — are answered
 * by the app, never by a calculator ("change my password" is not change management). */
const APP_TALK =
  /\b(my password|reset password|change password|log ?in|log ?out|sign ?in|sign ?out|settings|my account|my profile|invite|notifications?)\b/i;

export function scoreTools(message, { limit = 5 } = {}) {
  if (APP_TALK.test(String(message ?? ''))) return [];
  const text = ` ${normalise(message)} `;
  const words = tokens(message);
  // Each concept the message touches boosts its tools once, however many of its words appear:
  // closest fit +3, the next +2, the rest +1.
  const conceptBoost = new Map();
  const wordSet = new Set(words);
  for (const c of CONCEPT_INDEX) {
    const hit =
      [...c.words].find((w) => wordSet.has(w)) ?? c.phrases.find((p) => text.includes(` ${p} `));
    if (!hit) continue;
    c.tools.forEach((toolId, i) => {
      const b = conceptBoost.get(toolId) ?? { score: 0, words: new Set() };
      b.score += Math.max(1, 3 - i);
      b.words.add(hit);
      conceptBoost.set(toolId, b);
    });
  }
  const out = [];
  for (const entry of TOOL_INDEX) {
    let score = 0;
    const matched = new Set();
    for (const phrase of entry.phrases)
      if (text.includes(` ${phrase} `)) {
        score += 4;
        matched.add(phrase);
      }
    for (const w of words) {
      if (entry.words.has(w)) {
        score += 2.5;
        matched.add(w);
      } else if (entry.name.has(w)) {
        score += 2;
        matched.add(w);
      } else if (entry.purpose.has(w)) score += 0.75;
      if (w === entry.area) score += 1;
    }
    const boost = conceptBoost.get(entry.toolId);
    if (boost) {
      score += boost.score;
      for (const w of boost.words) matched.add(w);
    }
    if (score >= 2) out.push({ toolId: entry.toolId, score, matched: [...matched] });
  }
  out.sort((a, b) => b.score - a.score || a.toolId.localeCompare(b.toolId));
  const best = out[0]?.score || 1;
  return out
    .slice(0, limit)
    .map((r) => ({ ...r, confidence: Math.round((r.score / best) * 100) / 100 }));
}

export function scoreDestinations(message) {
  const text = ` ${normalise(message)} `;
  const words = new Set(tokens(message));
  return DESTINATIONS.map((d) => {
    let score = 0;
    for (const p of d.phrases) {
      if (p.includes(' ') ? text.includes(` ${normalise(p)} `) : words.has(stem(p)))
        score += p.includes(' ') ? 4 : 2.5;
    }
    return { ...d, score };
  })
    .filter((d) => d.score >= 2.5)
    .sort((a, b) => b.score - a.score);
}

/* ── Goals ───────────────────────────────────────────────────────────────── */

const QUESTION =
  /^(what|why|how|which|who|when|where|is|are|am|can|could|should|would|will|do|does|did)\b/i;
const EXPLICIT_GOAL = /\b(i want to|we want to|my goal|our goal|goal is|aim to)\b/i;
const GOAL_LIKE =
  /\b(i want to|we want to|i need to|we need to|my goal|our goal|goal is|aim to|plan to|trying to|hope to|reach|achieve|grow|increase|reduce|launch|hit|double|by (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|q[1-4]|end of|next|\d{4}))\b/i;

/** The recorded goal a request is about, if one clearly matches. */
export function matchGoal(message, goals) {
  const words = new Set(tokens(message));
  if (!words.size) return null;
  let best = null;
  for (const goal of goals) {
    const title = new Set(tokens(goal.title));
    const body = new Set(tokens(`${goal.description ?? ''} ${goal.success ?? ''}`));
    let titleHits = 0;
    let bodyHits = 0;
    for (const w of words) {
      if (title.has(w)) titleHits += 1;
      else if (body.has(w)) bodyHits += 1;
    }
    const titleCoverage = title.size ? titleHits / title.size : 0;
    const score = titleHits * 2 + bodyHits;
    const strong = titleHits >= 2 || titleCoverage >= 0.5 || (titleHits >= 1 && bodyHits >= 2);
    if (strong && (!best || score > best.score)) best = { goal, score };
  }
  return best;
}

/** A clean goal title from how someone phrased it ("I want to grow revenue 20% by June" →
 * "Grow revenue 20% by June"), or null when the text does not read like a goal. */
export function goalFromText(message) {
  const text = String(message ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (text.length < 8 || !GOAL_LIKE.test(text)) return null;
  // A question about something ("what could go wrong with the launch?") is not a goal statement,
  // unless it says so outright ("how do I reach my goal of …").
  if ((QUESTION.test(text) || text.endsWith('?')) && !EXPLICIT_GOAL.test(text)) return null;
  const title = text
    .replace(/^(hi|hello|hey)[,!. ]+/i, '')
    .replace(/^(so|ok|okay)[, ]+/i, '')
    .replace(/^(i|we) (really )?(want|need|plan|hope|aim|am trying|are trying|would like) to /i, '')
    .replace(/^(my|our) (main )?goal is (to )?/i, '')
    .replace(/[.?!]+$/, '');
  const clean = title.charAt(0).toUpperCase() + title.slice(1);
  return clean.length >= 4 ? clean.slice(0, 120) : null;
}

/* ── Stage playbook ──────────────────────────────────────────────────────── */

/** What moves a goal out of each early stage, and the tools that produce that evidence. Moving
 * from path_defined to active is a human commitment (actions, owners) — never automatic. */
const CLARIFY = ['T01', 'T05', 'T25', 'T26', 'T27', 'T18', 'T63', 'T24'];
const BASELINE = [
  'T04',
  'T06',
  'T07',
  'T13',
  'T40',
  'T43',
  'T45',
  'T56',
  'T58',
  'T59',
  'T57',
  'T09',
];
const PLAN = ['T53', 'T54', 'T52', 'T22', 'T21', 'T03', 'T23', 'T41', 'T29', 'T02', 'T51'];
const anchoredTools = Object.keys(TOOLS).filter((t) => TOOLS[t].engine === 'anchored');

export const STAGE_EVIDENCE = {
  captured: {
    to: 'clarified',
    tools: CLARIFY,
    label: 'clarifies what the goal is and what shapes it',
  },
  clarified: {
    to: 'baseline_established',
    tools: [...BASELINE, ...anchoredTools],
    label: 'measures where things stand today',
  },
  baseline_established: { to: 'path_defined', tools: PLAN, label: 'lays out the path to the goal' },
};

/** The next move for a goal at each stage: plain-language guidance and the tools that do it. */
export const STAGE_PLAYS = {
  captured: {
    next: 'Clarify what this goal really involves: who it affects, what helps and what stands in the way.',
    tools: ['T26', 'T25', 'T05'],
  },
  clarified: {
    next: 'Measure your starting point so progress can be seen.',
    tools: ['T04', 'T58', 'T07'],
  },
  baseline_established: {
    next: 'Lay out the path: options, sequence and the risks on the way.',
    tools: ['T53', 'T22', 'T29'],
  },
  path_defined: {
    next: 'Commit to the first actions with owners and dates to make this goal active.',
    tools: ['T23', 'T50'],
  },
  active: {
    next: 'Track progress against your key results and watch the warning signs.',
    tools: ['T04', 'T28', 'T50'],
  },
  progressing: {
    next: 'Keep measuring, and look ahead for anything that could knock it off course.',
    tools: ['T04', 'T28', 'T29'],
  },
  at_risk: {
    next: 'Find out why it is slipping and what to do about it.',
    tools: ['T11', 'T29', 'T08'],
  },
  blocked: {
    next: 'Map what it is waiting on and who can unblock it.',
    tools: ['T08', 'T20', 'T11'],
  },
  adapted: {
    next: 'Weigh the revised options before re-committing.',
    tools: ['T22', 'T21', 'T23'],
  },
  achieved: { next: 'Capture the benefits and lessons while they are fresh.', tools: ['T30'] },
  superseded: { next: 'Record what carried over to the goal that replaced it.', tools: ['T30'] },
  abandoned: { next: 'Note what was learned so the next goal starts stronger.', tools: ['T30'] },
};

/* ── Goal types ──────────────────────────────────────────────────────────── */

/** What kind of goal this is decides its first moves: a promotion starts with role readiness, a
 * seed round with the investors, an audit with the rules that apply. Each type tailors the three
 * early stages; from path_defined on every goal follows the shared STAGE_PLAYS. A type's tools are
 * also evidence for leaving that stage, so the step it suggests is the step that moves the goal. */
export const GOAL_TYPES = {
  career: {
    label: 'career move',
    concepts: ['career', 'skills'],
    areas: [],
    plays: {
      captured: {
        next: 'See how ready you are for the role you want, and what stands between you and it.',
        tools: ['T48', 'T26'],
      },
      clarified: {
        next: 'Measure the gap: the skills and experience the role needs that you do not have yet.',
        tools: ['T40', 'T47'],
      },
      baseline_established: {
        next: 'Lay out the path: compare the routes to the role and when to make each move.',
        tools: ['T21', 'T23'],
      },
    },
  },
  decision: {
    label: 'decision',
    concepts: ['decision'],
    areas: ['Decisions'],
    plays: {
      captured: {
        next: 'Decide how to decide: what kind of decision this is, and who needs a say.',
        tools: ['T27', 'T25'],
      },
      clarified: {
        next: 'Check the decision itself: the options, the information you have, and what waiting costs.',
        tools: ['T18', 'T23'],
      },
      baseline_established: {
        next: 'Compare the options side by side and test them against what might happen.',
        tools: ['T21', 'T22'],
      },
    },
  },
  fundraising: {
    label: 'fundraising goal',
    concepts: ['fundraise'],
    areas: [],
    plays: {
      captured: {
        next: 'Map who decides: the investors or lenders, what they look for, and who can introduce you.',
        tools: ['T25', 'T05'],
      },
      clarified: {
        next: 'Get your numbers ready: your financial health and how long your cash lasts.',
        tools: ['T56', 'T57'],
      },
      baseline_established: {
        next: 'Work out what the business is worth and test the plan the money pays for.',
        tools: ['T60', 'T53', 'T22'],
      },
    },
  },
  growth: {
    label: 'growth goal',
    concepts: ['audience', 'sell', 'expansion', 'hobby'],
    areas: ['Growth'],
    plays: {
      captured: {
        next: 'Look at the market around this goal: who you reach, who you compete with, and what is changing.',
        tools: ['T05', 'T26'],
      },
      clarified: {
        next: 'Measure where growth comes from today, so you know which numbers to move.',
        tools: ['T58', 'T04'],
      },
      baseline_established: {
        next: 'Score the growth opportunities and check the plan can be delivered.',
        tools: ['T51', 'T52', 'T53'],
      },
    },
  },
  finance: {
    label: 'money goal',
    concepts: ['cash', 'spend', 'personalFinance'],
    areas: ['Finance'],
    plays: {
      captured: {
        next: 'Pin down what is driving the money problem before deciding how to fix it.',
        tools: ['T11', 'T26'],
      },
      clarified: {
        next: 'Measure the starting point: money coming in and going out, and where it goes.',
        tools: ['T57', 'T59', 'T56'],
      },
      baseline_established: {
        next: 'Plan the fix: weigh the options and the risks before committing.',
        tools: ['T22', 'T29', 'T53'],
      },
    },
  },
  operations: {
    label: 'delivery goal',
    concepts: ['overload', 'speed', 'ownership', 'workload', 'problems'],
    areas: ['Operations'],
    plays: {
      captured: {
        next: 'Find out what is really causing it before fixing anything.',
        tools: ['T11', 'T26'],
      },
      clarified: {
        next: 'Measure how work flows today: speed, load, and where it waits.',
        tools: ['T06', 'T09', 'T13'],
      },
      baseline_established: {
        next: 'Decide what to fix first, and what it costs to wait.',
        tools: ['T03', 'T10', 'T23'],
      },
    },
  },
  people: {
    label: 'people goal',
    concepts: ['people', 'morale', 'retention', 'development'],
    areas: ['People'],
    plays: {
      captured: {
        next: 'Understand what is behind it: who is affected, and what helps or hurts.',
        tools: ['T25', 'T26'],
      },
      clarified: {
        next: 'Measure the people picture: engagement, turnover and skills.',
        tools: ['T45', 'T43', 'T40'],
      },
      baseline_established: {
        next: 'Plan the response: who you need, who could step up, and in what order.',
        tools: ['T41', 'T42', 'T03'],
      },
    },
  },
  compliance: {
    label: 'compliance goal',
    concepts: ['regulation', 'filings', 'governingBody'],
    areas: ['Governance'],
    plays: {
      captured: {
        next: 'Work out exactly which rules apply, and who is accountable for each.',
        tools: ['T05', 'T20'],
      },
      clarified: {
        next: 'Assess where you stand against those rules today.',
        tools: ['T34', 'T32', 'T61'],
      },
      baseline_established: {
        next: 'Plan how to close the gaps: what you owe, by when, and the risk of missing it.',
        tools: ['T33', 'T29', 'T23'],
      },
    },
  },
  risk: {
    label: 'risk goal',
    concepts: ['security', 'disaster', 'theft'],
    areas: ['Risk'],
    plays: {
      captured: {
        next: 'Name the threats, and who would be hurt if they happened.',
        tools: ['T29', 'T25'],
      },
      clarified: { next: 'Measure how exposed you are today.', tools: ['T37', 'T36', 'T39'] },
      baseline_established: {
        next: 'Plan the defences: which risks to reduce first, and what that costs.',
        tools: ['T22', 'T03', 'T23'],
      },
    },
  },
  transformation: {
    label: 'change programme',
    concepts: ['systems', 'digital', 'adoption', 'merger', 'workPattern'],
    areas: ['Change'],
    plays: {
      captured: {
        next: 'Gauge whether people are ready for the change, and who needs to back it.',
        tools: ['T49', 'T25'],
      },
      clarified: {
        next: 'Measure where you are starting from: how digital and modern the work is today.',
        tools: ['T55', 'T06'],
      },
      baseline_established: {
        next: 'Lay out the roadmap and the programme that will deliver it.',
        tools: ['T54', 'T53', 'T50'],
      },
    },
  },
  strategy: {
    label: 'strategic goal',
    concepts: ['agreement', 'sustainability', 'strategy'],
    areas: ['Strategy'],
    plays: {
      captured: {
        next: 'Clarify the direction: the purpose, what is changing outside, and who has a say.',
        tools: ['T01', 'T05', 'T25'],
      },
      clarified: {
        next: 'Measure where you stand against your goals and how well work lines up behind them.',
        tools: ['T04', 'T02'],
      },
      baseline_established: {
        next: 'Rank the priorities and check the plan can be delivered.',
        tools: ['T03', 'T53', 'T24'],
      },
    },
  },
};

/** The goal type each tool most often serves — the best routed tool is the strongest single hint
 * of what kind of goal this is. */
const TOOL_TYPE = {
  career: ['T40', 'T48'],
  decision: ['T18', 'T19', 'T21', 'T22', 'T23', 'T27', 'T35'],
  growth: ['T16', 'T51', 'T52', 'T53', 'T58'],
  fundraising: ['T60'],
  finance: ['T56', 'T57', 'T59', 'T62'],
  operations: ['T06', 'T07', 'T08', 'T09', 'T10', 'T11', 'T12', 'T13', 'T14', 'T17', 'T20'],
  people: ['T31', 'T41', 'T42', 'T43', 'T44', 'T45', 'T46', 'T47'],
  compliance: ['T32', 'T33', 'T34', 'T61'],
  risk: ['T28', 'T29', 'T36', 'T37', 'T38', 'T39'],
  transformation: ['T15', 'T49', 'T50', 'T54', 'T55'],
  strategy: ['T01', 'T02', 'T03', 'T04', 'T05', 'T24', 'T25', 'T26', 'T30', 'T63'],
};
const TYPE_OF_TOOL = Object.fromEntries(
  Object.entries(TOOL_TYPE).flatMap(([type, ids]) => ids.map((id) => [id, type])),
);
/** Families that name what the person is doing (merging, deciding, raising money, rolling
 * something out) outweigh families that only name the subject it is done to. */
const ACTION_CONCEPTS = new Set(['merger', 'decision', 'fundraise', 'adoption']);

/** The concepts a text touches (see CONCEPTS), each marked 'phrase' when a multi-word phrase of
 * that family matched — a phrase ("ask for a raise") is more specific than a single word. */
function conceptsIn(text) {
  const padded = ` ${normalise(text)} `;
  const words = new Set(tokens(text));
  const hits = new Map();
  for (const c of CONCEPT_INDEX) {
    if (c.phrases.some((p) => padded.includes(` ${p} `))) hits.set(c.id, 'phrase');
    else if ([...c.words].some((w) => words.has(w))) hits.set(c.id, 'word');
  }
  return hits;
}

const DECIDING =
  /^(should|which|decide|choose|compare|pick|whether)\b|\b(decide|choose) (whether|between)|\bshould (i|we)\b/i;

/** The kind of goal a goal is, from its own words — title first, then description and success
 * measure. Never stored: re-reading the goal means an edited goal is re-typed. 'general' when
 * nothing points clearly anywhere. */
export function classifyGoal(goal) {
  const title = goal?.title ?? '';
  const rest = `${goal?.description ?? ''} ${goal?.success ?? ''}`;
  const score = Object.fromEntries(Object.keys(GOAL_TYPES).map((t) => [t, 0]));
  const add = (text, weight) => {
    const hit = conceptsIn(text);
    for (const [type, def] of Object.entries(GOAL_TYPES))
      for (const c of def.concepts)
        if (hit.has(c))
          score[type] += (ACTION_CONCEPTS.has(c) ? 5 : hit.get(c) === 'phrase' ? 4 : 3) * weight;
    scoreTools(text, { limit: 3 })
      .filter((r) => r.confidence >= 0.5)
      .forEach((r, i) => {
        const type = TYPE_OF_TOOL[r.toolId];
        if (type) score[type] += [4, 2, 1][i] * weight;
      });
    if (DECIDING.test(text.trim())) score.decision += 5 * weight;
    // Skills and roles for staff are a people goal; for oneself they are a career goal.
    if (hit.has('people')) {
      score.people += score.career;
      score.career = 0;
    }
  };
  add(title, 1);
  if (rest.trim()) add(rest, 0.5);
  let best = 'general';
  let bestScore = 0;
  for (const [type, value] of Object.entries(score))
    if (value > bestScore) {
      best = type;
      bestScore = value;
    }
  return best;
}

/** The next move for this goal at this stage, tailored to its type where the type has a view. */
export function playFor(goal, stage) {
  const type = goal ? classifyGoal(goal) : 'general';
  const tailored = GOAL_TYPES[type]?.plays[stage];
  return { type, ...(tailored ?? STAGE_PLAYS[stage]) };
}

/** Whether a completed monitoring result says the goal is slipping or on course. */
export function healthSignal(toolId, summary) {
  if (!summary || typeof summary !== 'object') return null;
  switch (toolId) {
    case 'T04': {
      const krs = Array.isArray(summary.keyResults) ? summary.keyResults : [];
      if (!krs.length) return null;
      const behind = krs.filter((k) => k.status === 'off track' || k.status === 'at risk');
      return behind.length
        ? {
            health: 'at_risk',
            reason: `${behind.length} of ${krs.length} key results are behind pace`,
          }
        : { health: 'progressing', reason: 'every key result is on pace' };
    }
    case 'T28': {
      const c = summary.counts ?? {};
      if (c.red > 0) return { health: 'at_risk', reason: `${c.red} warning indicator(s) are red` };
      if (c.amber > 0)
        return { health: 'at_risk', reason: `${c.amber} warning indicator(s) are amber` };
      return c.green > 0
        ? { health: 'progressing', reason: 'all warning indicators are green' }
        : null;
    }
    case 'T50': {
      const ms = Array.isArray(summary.milestones) ? summary.milestones : [];
      const overdue = ms.filter((m) => m.state === 'overdue');
      if (overdue.length)
        return { health: 'at_risk', reason: `${overdue.length} milestone(s) are overdue` };
      if (typeof summary.benefitsForecastPct === 'number' && summary.benefitsForecastPct < 80)
        return {
          health: 'at_risk',
          reason: `benefits are forecast at ${summary.benefitsForecastPct}% of plan`,
        };
      return ms.length ? { health: 'progressing', reason: 'milestones are on schedule' } : null;
    }
    case 'T29': {
      const above = Array.isArray(summary.aboveAppetite) ? summary.aboveAppetite.length : 0;
      return above
        ? { health: 'at_risk', reason: `${above} risk(s) are above your appetite` }
        : null;
    }
    default:
      return null;
  }
}

/** The single lifecycle move a completed result justifies for a goal now at `stage`, or null. */
export function proposeAdvance(stage, toolId, result, { goalType = 'general' } = {}) {
  if (!stage || TERMINAL.has(stage) || result?.status !== 'completed') return null;
  const rule = STAGE_EVIDENCE[stage];
  const typeTools = GOAL_TYPES[goalType]?.plays[stage]?.tools ?? [];
  if (rule && (rule.tools.includes(toolId) || typeTools.includes(toolId)))
    return {
      from: stage,
      to: rule.to,
      reason: `${TOOLS[toolId].name} ${rule.label}.`,
    };
  if (['active', 'progressing', 'at_risk'].includes(stage)) {
    const signal = healthSignal(toolId, result.summary);
    if (signal && signal.health !== stage && TRANSITIONS[stage].includes(signal.health))
      return {
        from: stage,
        to: signal.health,
        reason: `${TOOLS[toolId].name}: ${signal.reason}.`,
      };
  }
  return null;
}

/* ── Prefill ─────────────────────────────────────────────────────────────── */

const PRIORITY_WEIGHT = { High: 3, Medium: 2, Low: 1 };
const firstLine = (s) =>
  String(s ?? '')
    .split(/\n|;|\. /)[0]
    .trim()
    .slice(0, 300);
const day = (iso) =>
  typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : '';

/** Tool input built from what the person already recorded about their goals. Only fields with a
 * clear meaning are filled; figures are never guessed. Returns { input, filled } or null. */
export function goalPrefill(
  toolId,
  { goal, goals = [], ownerName = '', today = new Date().toISOString().slice(0, 10) },
) {
  if (!TOOLS[toolId] || !goal) return null;
  const spec = inputSpecFor(toolId);
  const title = goal.title;
  const success = firstLine(goal.success);
  const target = day(goal.targetDate);
  const portfolio = (goals.length ? goals : [goal]).filter((g) => g.status !== 'Complete');
  const input = {};
  const filled = [];
  const put = (key, value, what) => {
    if (value === '' || value === undefined || value === null) return;
    input[key] = value;
    filled.push(what);
  };

  if (spec.kind === 'schema') {
    for (const f of spec.fields) {
      if (f.key === 'asOf' && f.type === 'date') put('asOf', today, 'today’s date');
      if (['subject', 'change', 'decision'].includes(f.key)) put(f.key, title, 'your goal');
      if (f.key === 'problem' && toolId === 'T11')
        put(
          'problem',
          `${title} is not on track${goal.description ? ` — ${firstLine(goal.description)}` : ''}`,
          'your goal',
        );
      if (f.key === 'periodStart')
        put('periodStart', day(goal.createdAt) || today, 'when the goal started');
      if (f.key === 'periodEnd') put('periodEnd', target, 'your target date');
    }
    const owner = ownerName ? { owner: ownerName } : {};
    switch (toolId) {
      case 'T02':
        input.objectives = portfolio.map((g) => ({
          name: g.title,
          weight: PRIORITY_WEIGHT[g.priority] ?? 2,
        }));
        filled.push(portfolio.length > 1 ? `all ${portfolio.length} of your goals` : 'your goal');
        break;
      case 'T04':
        input.keyResults = [{ objective: title, keyResult: success, ...owner }];
        filled.push(success ? 'your goal and its success measure' : 'your goal');
        break;
      case 'T23':
        input.items = [{ item: title, deadline: target }];
        filled.push('your goal and target date');
        break;
      case 'T29':
        input.risks = [
          { risk: `${title} is not achieved${target ? ` by ${target}` : ''}`, ...owner },
        ];
        filled.push('the main risk to your goal');
        break;
      case 'T30':
        input.items = [{ item: title, benefit: success }];
        filled.push('your goal and its success measure');
        break;
      case 'T50':
        input.milestones = [{ milestone: title, planned: target, ...owner }];
        filled.push('your goal as the headline milestone');
        break;
      case 'T51':
        input.opportunities = [{ opportunity: title }];
        filled.push('your goal');
        break;
      case 'T33':
        input.items = [{ commitment: title, due: target, ...owner }];
        filled.push('your goal as a commitment');
        break;
      default:
    }
  } else if (spec.kind === 'conflict') {
    input.objectives = portfolio.map((g, i) => ({
      id: `goal-${i}`,
      name: g.title,
      priority: { High: 5, Medium: 3, Low: 1 }[g.priority] ?? 3,
      effects: [],
    }));
    filled.push(portfolio.length > 1 ? `all ${portfolio.length} of your goals` : 'your goal');
  } else if (spec.kind === 'selection' && toolId === 'T03') {
    input.options = portfolio.map((g) => ({ id: g.title, name: g.title, scores: {} }));
    filled.push(
      portfolio.length > 1 ? `all ${portfolio.length} of your goals as options` : 'your goal',
    );
  } else if (spec.kind === 'growth-pathways') {
    input.pathways = [{ name: title }];
    filled.push('your goal as the first pathway');
  } else if (spec.kind === 'roadmap') {
    input.initiatives = [
      {
        id: 'goal',
        name: title,
        value: { High: 5, Medium: 3, Low: 2 }[goal.priority] ?? 3,
        effort: 2,
        mandatory: goal.priority === 'High',
      },
    ];
    filled.push('your goal as the first initiative');
  }

  const unique = [...new Set(filled)];
  return Object.keys(input).length ? { input, filled: unique } : null;
}

/* ── Advancing a goal ────────────────────────────────────────────────────── */

export const ADVANCE_RULE = 'goal.advance';

async function stageOf(db, goalId, { lock = false } = {}) {
  const row = await db
    .prepare(`SELECT stage FROM goal_lifecycle WHERE goal_id = ?${lock ? ' FOR UPDATE' : ''}`)
    .get(goalId);
  return row?.stage ?? 'captured';
}

async function setStage(store, { workspaceId, goalId, from, to, actor, reason }) {
  const { db, log } = store;
  const now = new Date().toISOString();
  await db
    .prepare(
      'INSERT INTO goal_lifecycle VALUES (?, ?, ?, ?) ON CONFLICT (goal_id) DO UPDATE SET stage = ?, updated_at = ?',
    )
    .run(goalId, workspaceId, to, now, to, now);
  await log(workspaceId, actor, 'Goal stage changed', goalId, `${from} → ${to}: ${reason}`);
  // Recommendations were made for the old stage. Tool results are left current: they are the
  // evidence for this move, not something the move made outdated.
  await invalidateRecommendations(store, { workspaceId, subjectKind: 'goal', subjectId: goalId });
  await emitDomainEvent(store, {
    workspaceId,
    eventType: 'goal.stage_changed',
    payload: { goalId, fromStage: from, toStage: to, reason, by: 'goal-navigator' },
  });
  return { goalId, from, to, reason, updatedAt: now };
}

/**
 * Called inside the tool-run transaction. Applies or proposes the lifecycle move a completed
 * result justifies, as the workspace's AI rules say: block → nothing, ask → returned as a
 * proposal the person confirms, allow → applied and logged.
 */
export async function advanceAfterRun(store, { workspace, principal, subject, toolId, result }) {
  if (subject?.kind !== 'goal') return null;
  const { rules } = await readAIRules(store, workspace.id);
  const mode = rules.changes[ADVANCE_RULE];
  if (mode === 'block') return null;
  const stage = await stageOf(store.db, subject.id, { lock: mode === 'allow' });
  const row = await store.db
    .prepare("SELECT data FROM records WHERE id = ? AND workspace_id = ? AND kind = 'objective'")
    .get(subject.id, workspace.id);
  const goalType = row ? classifyGoal(JSON.parse(row.data)) : 'general';
  const move = proposeAdvance(stage, toolId, result, { goalType });
  if (!move) return null;
  if (mode === 'allow') {
    const applied = await setStage(store, {
      workspaceId: workspace.id,
      goalId: subject.id,
      ...move,
      actor: principal.name,
    });
    return { mode, applied: true, ...applied };
  }
  return { mode, applied: false, goalId: subject.id, toolId, ...move };
}

/* ── Routes ──────────────────────────────────────────────────────────────── */

const routeInput = z
  .object({
    message: z.string().trim().min(1).max(2000),
    goalId: z.string().uuid().optional(),
    page: z.string().max(200).optional(),
  })
  .strict();
const captureInput = z.object({ message: z.string().trim().min(4).max(2000) }).strict();
const advanceInput = z
  .object({
    toolId: z.string().regex(/^T\d\d$/),
    runId: z.string().uuid(),
    from: z.enum(STAGES),
    to: z.enum(STAGES),
  })
  .strict();

const fail = (message, status) => {
  throw Object.assign(new Error(message), { status });
};

function goalRecord(row) {
  const data = JSON.parse(row.data);
  return { ...data, id: row.id, version: row.version, createdAt: data.createdAt ?? row.created_at };
}

export function mountGoalNavigator(app, store) {
  const { db, transaction, log } = store;

  async function activeGoals(workspaceId) {
    const rows = await db
      .prepare(
        "SELECT * FROM records WHERE workspace_id = ? AND kind = 'objective' ORDER BY created_at",
      )
      .all(workspaceId);
    return rows.map(goalRecord);
  }
  async function goalById(workspaceId, id) {
    const row = await db
      .prepare("SELECT * FROM records WHERE id = ? AND workspace_id = ? AND kind = 'objective'")
      .get(id, workspaceId);
    if (!row) fail('Goal not found.', 404);
    return goalRecord(row);
  }

  async function toolCard(workspace, toolId, why, { goal, purchased }) {
    const code = PRIMARY[toolId];
    const accessible =
      (await hasToolAccess(store, workspace, code.toLowerCase())) ||
      sourceIds(toolId).some((id) => purchased.has(id));
    const tool = TOOLS[toolId];
    return {
      kind: 'tool',
      id: toolId,
      code,
      title: tool.name,
      why,
      area: tool.area,
      pointsCost: ENGINE_POINTS_COST,
      accessible,
      prefilled: Boolean(goal && goalPrefill(toolId, { goal })),
    };
  }

  /** Suggestions for one request, tailored to the goal it is about and that goal's stage. */
  app.post('/api/navigator/route', async (req, res) => {
    const input = routeInput.parse(req.body);
    const goals = await activeGoals(req.workspace.id);
    const open = goals.filter((g) => g.status !== 'Complete');
    let goal = input.goalId ? (goals.find((g) => g.id === input.goalId) ?? null) : null;
    let matchedBy = goal ? 'selected' : null;
    const matched = matchGoal(input.message, open);
    if (matched && matched.goal.id !== goal?.id && (!goal || matched.score >= 4)) {
      goal = matched.goal;
      matchedBy = 'message';
    }
    const stage = goal ? await stageOf(db, goal.id) : null;
    const purchased = await purchasedIds(store, req.workspace);
    const suggestions = [];
    const seen = new Set();

    // What worked (or did not) for this kind of goal in this workspace nudges the ranking.
    const routedType = classifyGoal(goal ?? { title: input.message });
    const learning = (await readAIRules(store, req.workspace.id)).rules.learnFromOutcomes;
    const ranked = applyBoost(
      scoreTools(input.message, { limit: 8 }),
      learning ? boostFrom(await learnedOutcomes(store, req.workspace.id, routedType)) : {},
    );
    for (const r of ranked.slice(0, 3)) {
      if (r.confidence < 0.5) break;
      seen.add(r.toolId);
      const fit = `${r.matched.length ? `Matches “${r.matched.slice(0, 2).join('”, “')}”. ` : ''}${
        r.learned > 0 ? 'It has worked well for goals like this here. ' : ''
      }`;
      const forGoal = goal ? `Runs against “${goal.title}”` : 'Works from your own figures';
      const prefill = goal && goalPrefill(r.toolId, { goal, goals: open });
      suggestions.push(
        await toolCard(
          req.workspace,
          r.toolId,
          `${fit}${forGoal}${prefill ? `, with ${prefill.filled.join(' and ')} already filled in` : ''}.`,
          { goal, purchased },
        ),
      );
    }

    // Specialists draft and act; offer one only when the request names that kind of work.
    const agentId = chooseAgent(input.message, {
      page: input.page ?? '',
      context: req.workspace.context,
    });
    if (SPECIALIST_TITLES[agentId])
      suggestions.push({
        kind: 'specialist',
        id: agentId,
        title: SPECIALIST_TITLES[agentId],
        why: goal
          ? `Your Companion brings in the right specialist, with “${goal.title}” as context.`
          : 'Your Companion brings in the right specialist for this.',
      });

    // A workspace area that fits the request better than any calculator ("hire two developers" is
    // a job post before it is a workforce plan) goes first.
    const areas = scoreDestinations(input.message).slice(0, 2);
    const topTool = ranked[0]?.score ?? 0;
    for (const d of areas) {
      const card = { kind: 'area', id: d.id, title: d.title, why: d.why, href: d.href };
      if (d.score >= topTool) suggestions.unshift(card);
      else suggestions.push(card);
    }

    // The goal's own next move, so every answer also moves the goal on — not only the question.
    let nextMove = null;
    if (goal) {
      const play = playFor(goal, stage);
      nextMove = { stage, goalType: play.type, guidance: play.next };
      for (const toolId of play.tools) {
        if (seen.has(toolId) || suggestions.length >= 6) continue;
        seen.add(toolId);
        suggestions.push(
          await toolCard(req.workspace, toolId, `Next step for this goal: ${play.next}`, {
            goal,
            purchased,
          }),
        );
        break;
      }
    }

    const capture = !goal ? goalFromText(input.message) : null;
    // A goal stated for the first time gets the first step for its kind of goal straight away,
    // even when no tool matched the wording — so "get promoted" is never met with nothing.
    let captureType = null;
    if (capture) {
      const play = playFor({ title: capture }, 'captured');
      captureType = play.type;
      for (const toolId of play.tools) {
        if (seen.has(toolId) || suggestions.length >= 6) continue;
        seen.add(toolId);
        suggestions.push(
          await toolCard(
            req.workspace,
            toolId,
            `A good first step for a ${GOAL_TYPES[play.type]?.label ?? 'goal'}: ${play.next}`,
            {
              goal: null,
              purchased,
            },
          ),
        );
        if (suggestions.filter((x) => x.kind === 'tool').length >= 3) break;
      }
    }
    res.json({
      goal: goal
        ? { id: goal.id, title: goal.title, stage, matchedBy, goalType: classifyGoal(goal) }
        : null,
      captureGoal: capture ? { title: capture, goalType: captureType } : null,
      nextMove,
      suggestions,
      reply: replyFor({
        goal,
        stage,
        capture,
        suggestions,
        play: goal ? playFor(goal, stage) : null,
      }),
    });
  });

  /** Everything a screen needs to work on a goal without asking for it again. */
  app.get('/api/navigator/goals/:id/brief', async (req, res) => {
    const goal = await goalById(req.workspace.id, req.params.id);
    const stage = await stageOf(db, goal.id);
    const results = await db
      .prepare(
        "SELECT agent_id, status, conclusion, computed_at FROM intelligence_results WHERE workspace_id = ? AND subject_kind = 'goal' AND subject_id = ? AND agent_id LIKE 'tool:%' ORDER BY computed_at DESC LIMIT 20",
      )
      .all(req.workspace.id, goal.id);
    const purchased = await purchasedIds(store, req.workspace);
    const play = playFor(goal, stage);
    const next = [];
    for (const toolId of play.tools)
      next.push(await toolCard(req.workspace, toolId, play.next, { goal, purchased }));
    const { rules } = await readAIRules(store, req.workspace.id);
    res.json({
      goal: {
        id: goal.id,
        title: goal.title,
        success: goal.success,
        targetDate: goal.targetDate,
        priority: goal.priority,
      },
      stage,
      goalType: play.type,
      advanceMode: rules.changes[ADVANCE_RULE],
      guidance: play.next,
      next,
      results: results.map((r) => ({
        toolId: r.agent_id.slice('tool:'.length),
        tool: TOOLS[r.agent_id.slice('tool:'.length)]?.name ?? r.agent_id,
        status: r.status,
        conclusion: r.conclusion,
        computedAt: r.computed_at,
      })),
    });
  });

  /** A tool's input for a goal: this goal's last run of the tool, else built from the goal. */
  app.get('/api/navigator/prefill', async (req, res) => {
    const code = String(req.query.tool ?? '');
    const toolId = /^T\d\d$/.test(code) ? code : CODE_TO_TOOL[code.toUpperCase()];
    if (!toolId || !TOOLS[toolId]) return res.status(404).json({ error: 'Unknown tool.' });
    const goalId = String(req.query.goalId ?? '');
    if (!z.string().uuid().safeParse(goalId).success)
      return res.status(400).json({ error: 'Choose a goal first.' });
    const goal = await goalById(req.workspace.id, goalId);
    const last = await db
      .prepare(
        "SELECT input, created_at FROM agent_runs WHERE workspace_id = ? AND agent_id = ? AND subject_kind = 'goal' AND subject_id = ? ORDER BY created_at DESC LIMIT 1",
      )
      .get(req.workspace.id, PRIMARY[toolId].toLowerCase(), goal.id);
    if (last) {
      return res.json({
        source: 'previous_run',
        input: JSON.parse(last.input),
        filled: ['your last run for this goal'],
        at: last.created_at,
      });
    }
    const goals = (await activeGoals(req.workspace.id)).filter((g) => g.status !== 'Complete');
    const built = goalPrefill(toolId, { goal, goals, ownerName: req.user.name });
    res.json(built ? { source: 'goal', ...built } : { source: 'none', input: null, filled: [] });
  });

  /** Captures a goal from how the person phrased it — no form to fill in again. */
  app.post('/api/navigator/goals', requirePermission('work:write'), async (req, res) => {
    const { message } = captureInput.parse(req.body);
    const title = goalFromText(message) ?? message.replace(/\s+/g, ' ').slice(0, 120);
    const result = await transaction(async () => {
      const created = await store.insert(req.workspace.id, 'objective', {
        title,
        description: message.slice(0, 2000),
        context: req.workspace.context,
        priority: 'Medium',
        status: 'Active',
        targetDate: '',
        constraints: '',
        success: '',
      });
      await db
        .prepare(
          "INSERT INTO goal_lifecycle VALUES (?, ?, 'captured', ?) ON CONFLICT (goal_id) DO NOTHING",
        )
        .run(created.id, req.workspace.id, new Date().toISOString());
      await log(req.workspace.id, req.user.name, 'Objective created', created.id, title);
      return created;
    });
    res.status(201).json(result);
  });

  /** Confirms a move proposed after a run (AI rule "ask"). Re-checked: the rule must still allow
   * it, the goal must still be at `from`, and the cited run must justify the move. */
  app.post(
    '/api/navigator/goals/:id/advance',
    requirePermission('work:write'),
    async (req, res) => {
      const input = advanceInput.parse(req.body);
      const goal = await goalById(req.workspace.id, req.params.id);
      const { rules } = await readAIRules(store, req.workspace.id);
      if (rules.changes[ADVANCE_RULE] === 'block')
        fail('Your AI rules block goal stage changes. Update AI Settings to allow them.', 403);
      const out = await transaction(async () => {
        const run = await db
          .prepare(
            "SELECT agent_id, output FROM agent_runs WHERE id = ? AND workspace_id = ? AND subject_kind = 'goal' AND subject_id = ?",
          )
          .get(input.runId, req.workspace.id, goal.id);
        if (!run) fail('That tool run was not made for this goal.', 404);
        // The tool is read from the run, never taken from the request: otherwise a run of one
        // tool could be cited as evidence only a different tool provides.
        if (CODE_TO_TOOL[String(run.agent_id).toUpperCase()] !== input.toolId)
          fail('That result does not support this change.', 409);
        const stage = await stageOf(db, goal.id, { lock: true });
        if (stage !== input.from)
          fail('This goal has moved on since. Reload to see where it stands.', 409);
        const move = proposeAdvance(stage, input.toolId, JSON.parse(run.output), {
          goalType: classifyGoal(goal),
        });
        if (!move || move.to !== input.to) fail('That result does not support this change.', 409);
        return setStage(store, {
          workspaceId: req.workspace.id,
          goalId: goal.id,
          ...move,
          actor: req.user.name,
        });
      });
      res.json(out);
    },
  );
}

/** One plain sentence answering the person, without route or system talk. */
export function replyFor({ goal, stage, capture, suggestions, play = null }) {
  const top = suggestions[0];
  if (!top && !goal && !capture)
    return 'Tell me a little more about what you are trying to achieve, and I will point you to the right place.';
  const parts = [];
  if (goal) parts.push(`This is about “${goal.title}”.`);
  else if (capture)
    parts.push(
      `That sounds like a goal: “${capture.title}”. Save it once and every tool will work from it.`,
    );
  if (top)
    parts.push(
      `Start with ${top.title}${top.kind === 'tool' && top.prefilled ? ' — I have filled in what you already told me' : ''}.`,
    );
  const guidance = play?.next ?? (stage ? STAGE_PLAYS[stage]?.next : null);
  if (goal && guidance) parts.push(guidance);
  return parts.join(' ');
}
