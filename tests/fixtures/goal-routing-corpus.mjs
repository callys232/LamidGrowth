/**
 * How real people phrase goals and problems, by who they are, with the catalog tools a good answer
 * would offer. A case passes when one of `expect` is among the top three suggestions — the router
 * may offer several good tools, so `expect` lists every tool that would be a right first answer.
 * `type` is the goal type the classifier should assign when the text is saved as a goal (a list
 * where a goal is honestly two kinds at once).
 */
export const ROUTING_CORPUS = [
  // ── Individuals ──────────────────────────────────────────────────────────────────────────
  {
    who: 'Individual',
    text: 'I want to get promoted to senior manager within a year',
    expect: ['T48', 'T40'],
    type: 'career',
  },
  {
    who: 'Individual',
    text: 'get a better paying job by next summer',
    expect: ['T48', 'T40'],
    type: 'career',
  },
  {
    who: 'Individual',
    text: 'I want to switch careers into product management',
    expect: ['T48', 'T40'],
    type: 'career',
  },
  {
    who: 'Individual',
    text: 'am I ready to apply for a team lead role',
    expect: ['T48'],
    type: 'career',
  },
  {
    who: 'Individual',
    text: 'which skills am I missing for my next role',
    expect: ['T40', 'T48'],
    type: 'career',
  },
  {
    who: 'Individual',
    text: 'prepare for my performance review and ask for a raise',
    expect: ['T47', 'T48'],
    type: 'career',
  },
  {
    who: 'Individual',
    text: 'I need to save money and pay off my debt this year',
    expect: ['T59', 'T57'],
    type: 'finance',
  },
  { who: 'Individual', text: 'cut my monthly spending by 20%', expect: ['T59'], type: 'finance' },
  {
    who: 'Individual',
    text: 'I am overwhelmed with too many things to do',
    expect: ['T09', 'T03'],
    type: 'operations',
  },
  {
    who: 'Individual',
    text: 'figure out what to focus on first this quarter',
    expect: ['T03'],
    type: 'strategy',
  },
  { who: 'Individual', text: 'I want to learn data analysis', expect: ['T40'], type: 'career' },
  {
    who: 'Individual',
    text: 'set clear goals for the year and track them',
    expect: ['T04'],
    type: 'strategy',
  },

  // ── Professionals and consultants ────────────────────────────────────────────────────────
  {
    who: 'Professional',
    text: 'I need to decide whether to take the new job offer',
    expect: ['T21', 'T18', 'T27'],
    type: 'decision',
  },
  {
    who: 'Professional',
    text: 'should I go freelance or stay employed',
    expect: ['T21', 'T22', 'T18'],
    type: 'decision',
  },
  {
    who: 'Professional',
    text: 'choose between two clients for the next contract',
    expect: ['T21'],
    type: 'decision',
  },
  {
    who: 'Professional',
    text: 'I keep missing deadlines on client projects',
    expect: ['T09', 'T11', 'T06', 'T23'],
    type: 'operations',
  },
  {
    who: 'Professional',
    text: 'raise my day rate without losing clients',
    expect: ['T22', 'T51', 'T58'],
    type: ['growth', 'decision'] /* pricing is both a growth goal and a decision */,
  },
  {
    who: 'Professional',
    text: 'compare three software vendors for our team',
    expect: ['T21', 'T15'],
    type: 'decision',
  },
  {
    who: 'Professional',
    text: 'what happens if the project runs late',
    expect: ['T22', 'T23', 'T29'],
  },
  {
    who: 'Professional',
    text: 'make a hard call on whether to cancel the project',
    expect: ['T18', 'T21', 'T22', 'T27'],
    type: 'decision',
  },

  // ── Creators ─────────────────────────────────────────────────────────────────────────────
  {
    who: 'Creator',
    text: 'grow my audience and turn it into steady income',
    expect: ['T51', 'T52', 'T53'],
    type: 'growth',
  },
  {
    who: 'Creator',
    text: 'reach 100k subscribers by December',
    expect: ['T51', 'T52', 'T04'],
    type: 'growth',
  },
  {
    who: 'Creator',
    text: 'launch a paid course for my followers',
    expect: ['T51', 'T53', 'T52'],
    type: 'growth',
  },
  { who: 'Creator', text: 'find more brand sponsorships', expect: ['T51', 'T52'], type: 'growth' },
  {
    who: 'Creator',
    text: 'my income is unpredictable month to month',
    expect: ['T57', 'T56'],
    type: 'finance',
  },
  {
    who: 'Creator',
    text: 'publish consistently every week without burning out',
    expect: ['T09', 'T12'],
    type: 'operations',
  },
  {
    who: 'Creator',
    text: 'which platform should I focus on',
    expect: ['T03', 'T21'],
    type: 'decision',
  },

  // ── Founders ─────────────────────────────────────────────────────────────────────────────
  {
    who: 'Founder',
    text: 'we want to raise a seed round and reach 10k users',
    expect: ['T60', 'T53', 'T57', 'T51'],
    type: 'fundraising',
  },
  {
    who: 'Founder',
    text: 'prepare for investor meetings next month',
    expect: ['T60', 'T56', 'T57'],
    type: 'fundraising',
  },
  { who: 'Founder', text: 'how much is my startup worth', expect: ['T60'] },
  { who: 'Founder', text: 'how many months of runway do we have', expect: ['T57'] },
  {
    who: 'Founder',
    text: 'find product market fit',
    expect: ['T51', 'T05', 'T11'],
    type: 'growth',
  },
  {
    who: 'Founder',
    text: 'launch in two new countries next year',
    expect: ['T51', 'T05', 'T53'],
    type: 'growth',
  },
  { who: 'Founder', text: 'hire our first five engineers', expect: ['T41'], type: 'people' },
  {
    who: 'Founder',
    text: 'decide whether to pivot the product',
    expect: ['T21', 'T22', 'T18'],
    type: 'decision',
  },
  {
    who: 'Founder',
    text: 'customers keep cancelling after the first month',
    expect: ['T11', 'T43'],
  },
  {
    who: 'Founder',
    text: 'get a bank loan to fund expansion',
    expect: ['T56', 'T57', 'T60'],
    type: 'fundraising',
  },
  { who: 'Founder', text: 'set our company mission and values', expect: ['T01'], type: 'strategy' },
  {
    who: 'Founder',
    text: 'double monthly recurring revenue by Q3',
    expect: ['T58', 'T51', 'T52', 'T04'],
    type: 'growth',
  },

  // ── SMEs ─────────────────────────────────────────────────────────────────────────────────
  { who: 'SME', text: 'our cash keeps running out at month end', expect: ['T57'] },
  {
    who: 'SME',
    text: 'improve our profit margins',
    expect: ['T56', 'T59', 'T58'],
    type: 'finance',
  },
  { who: 'SME', text: 'reduce our operating costs by 15%', expect: ['T59'], type: 'finance' },
  { who: 'SME', text: 'customers are paying us late', expect: ['T57'] },
  {
    who: 'SME',
    text: 'open a second shop location',
    expect: ['T51', 'T53', 'T22'],
    type: 'growth',
  },
  { who: 'SME', text: 'our staff keep leaving', expect: ['T43', 'T45', 'T11'], type: 'people' },
  { who: 'SME', text: 'orders take too long to ship', expect: ['T06', 'T10'], type: 'operations' },
  {
    who: 'SME',
    text: 'we want to sell the business in three years',
    expect: ['T60'],
    type: 'fundraising',
  },
  { who: 'SME', text: 'win more repeat customers', expect: ['T51', 'T52', 'T11'], type: 'growth' },
  {
    who: 'SME',
    text: 'make sure we pay the right taxes and file on time',
    expect: ['T34', 'T33'],
    type: 'compliance',
  },
  { who: 'SME', text: 'what if a key supplier goes bust', expect: ['T36', 'T29', 'T22'] },
  { who: 'SME', text: 'too much stock sitting in the warehouse', expect: ['T59', 'T57', 'T10'] },

  // ── Teams ────────────────────────────────────────────────────────────────────────────────
  {
    who: 'Team',
    text: 'projects keep slipping and the team is overloaded',
    expect: ['T09', 'T06', 'T50'],
  },
  { who: 'Team', text: 'we have too many meetings', expect: ['T12'] },
  { who: 'Team', text: 'nobody knows who signs off on decisions', expect: ['T20'] },
  { who: 'Team', text: 'improve team morale', expect: ['T45', 'T31'], type: 'people' },
  {
    who: 'Team',
    text: 'deliver the platform migration by June',
    expect: ['T50', 'T54'],
    type: 'transformation',
  },
  { who: 'Team', text: 'we are blocked waiting on another department', expect: ['T08'] },
  { who: 'Team', text: 'the same bugs keep coming back', expect: ['T11'] },
  {
    who: 'Team',
    text: 'speed up how fast we ship features',
    expect: ['T06', 'T10'],
    type: 'operations',
  },
  {
    who: 'Team',
    text: 'give everyone useful feedback this cycle',
    expect: ['T47'],
    type: 'people',
  },
  { who: 'Team', text: 'the sales and product teams do not talk to each other', expect: ['T14'] },
  {
    who: 'Team',
    text: 'agree on our priorities for next quarter',
    expect: ['T03', 'T24'],
    type: 'strategy',
  },

  // ── Enterprises ──────────────────────────────────────────────────────────────────────────
  {
    who: 'Enterprise',
    text: 'we need to digitally transform operations across 3 regions',
    expect: ['T55', 'T50', 'T54'],
    type: 'transformation',
  },
  {
    who: 'Enterprise',
    text: 'roll out the new ERP system to every site',
    expect: ['T49', 'T50', 'T54'],
    type: 'transformation',
  },
  {
    who: 'Enterprise',
    text: 'automate our manual reporting',
    expect: ['T55', 'T10'],
    type: 'transformation',
  },
  {
    who: 'Enterprise',
    text: 'plan succession for the executive team',
    expect: ['T42'],
    type: 'people',
  },
  {
    who: 'Enterprise',
    text: 'build a workforce plan for the next three years',
    expect: ['T41'],
    type: 'people',
  },
  { who: 'Enterprise', text: 'protect the company from ransomware', expect: ['T37'], type: 'risk' },
  { who: 'Enterprise', text: 'what would happen if our data centre went down', expect: ['T36'] },
  {
    who: 'Enterprise',
    text: 'align every business unit to the new strategy',
    expect: ['T02', 'T04'],
    type: 'strategy',
  },
  {
    who: 'Enterprise',
    text: 'restructure the organisation into product lines',
    expect: ['T63'],
    type: 'strategy',
  },
  { who: 'Enterprise', text: 'are our technology investments paying off', expect: ['T15'] },
  {
    who: 'Enterprise',
    text: 'get the board to approve the new strategy',
    expect: ['T25', 'T32'],
    type: 'strategy',
  },
  {
    who: 'Enterprise',
    text: 'build a stronger risk culture',
    expect: ['T29', 'T31'],
    type: 'risk',
  },
  {
    who: 'Enterprise',
    text: 'merge the two finance teams',
    expect: ['T62', 'T63', 'T49'],
    type: 'transformation',
  },

  // ── Institutions (public sector, NGOs, schools, regulated bodies) ────────────────────────
  {
    who: 'Institution',
    text: 'make sure we are compliant with the new data protection law',
    expect: ['T34'],
    type: 'compliance',
  },
  {
    who: 'Institution',
    text: 'prepare for the external audit',
    expect: ['T34', 'T61', 'T32'],
    type: 'compliance',
  },
  { who: 'Institution', text: 'strengthen board governance', expect: ['T32'], type: 'compliance' },
  {
    who: 'Institution',
    text: 'pass our ISO 27001 certification',
    expect: ['T34', 'T37'],
    type: 'compliance',
  },
  {
    who: 'Institution',
    text: 'track every grant condition and reporting deadline',
    expect: ['T33'],
    type: 'compliance',
  },
  {
    who: 'Institution',
    text: 'prevent fraud in our procurement',
    expect: ['T38', 'T61'],
    type: 'risk',
  },
  {
    who: 'Institution',
    text: 'show donors the impact of our programmes',
    expect: ['T30', 'T46', 'T04'],
  },
  {
    who: 'Institution',
    text: 'keep services running during a crisis',
    expect: ['T36', 'T39'],
    type: 'risk',
  },
  {
    who: 'Institution',
    text: 'our staff need new digital skills',
    expect: ['T40'],
    type: 'people',
  },
  {
    who: 'Institution',
    text: 'get staff to adopt the new case management system',
    expect: ['T49'],
    type: 'transformation',
  },
  {
    who: 'Institution',
    text: 'stakeholders disagree about our direction',
    expect: ['T25', 'T24', 'T01'],
  },
  {
    who: 'Institution',
    text: 'deliver our five year strategic plan',
    expect: ['T04', 'T53', 'T50', 'T01'],
    type: 'strategy',
  },
];
