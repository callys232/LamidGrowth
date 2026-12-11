import { ChevronDown } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CopyLine } from '../../../../shared/content/CopyLine';
import { SkeletonCards, SkeletonLine } from '../../../../shared/ui/Skeleton';
import content from './content.json';
import { formatMinor, type Billable, type Billables, type Bundle } from './usePublicBillables';

/** HubSpot-style pricing flow for /pricing: light centred hero → sticky plan bar → tier cards →
 * live price cards → bundle calculator → compare table → closing band. Tier names and lines are
 * the canonical copy; every price is the live price list the app bills against. Plan tiers carry
 * no prices of their own until commercially approved (see content.json gates), so none are
 * invented here — the tier cards point to the live prices instead. */

const [, lede, heroActions] = content.hero.paragraphs;

export const pricingAnchors = [
  { id: 'plans', label: 'Plans' },
  { id: 'billables', label: 'Prices' },
  { id: 'bundle', label: 'Build a bundle' },
  { id: 'compare', label: 'All products' },
  { id: 'help', label: 'Help' },
] as const;

export function PricingHero() {
  return (
    <section className="pricing-hero section-wrap" aria-labelledby="pricing-title">
      <span className="pricing-eyebrow">{content.name.toLowerCase()}</span>
      <h1 id="pricing-title" data-source-paragraph={content.hero.paragraphs[0].sourceParagraph}>
        {content.title}
      </h1>
      <p data-source-paragraph={lede.sourceParagraph}>{lede.text}</p>
      <CopyLine text={heroActions.text} paragraph={heroActions.sourceParagraph} />
      <div className="pricing-hero-more">
        <Link className="button button-secondary" to="/signup">
          Get Started Free
        </Link>
        <Link className="button button-secondary" to="/demo">
          Get a Demo
        </Link>
      </div>
      <PricingAssist
        lead="Not sure where to start?"
        links={[
          { to: '/help/getting-started', label: 'Getting started' },
          { to: '/support', label: 'Contact support' },
        ]}
      />
    </section>
  );
}

/** Sticky bar under the header that tracks where you are in the pricing flow. */
export function PricingNav() {
  const [active, setActive] = useState<string>('plans');
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting);
        if (visible.length) setActive(visible[0].target.id);
      },
      { rootMargin: '-80px 0px -60% 0px' },
    );
    for (const { id } of pricingAnchors) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, []);
  return (
    <nav className="pricing-nav" aria-label="Pricing">
      <div className="section-wrap">
        {pricingAnchors.map(({ id, label }) => (
          <a
            key={id}
            href={`#${id}`}
            aria-current={active === id ? 'location' : undefined}
            onClick={() => setActive(id)}
          >
            {label}
          </a>
        ))}
      </div>
    </nav>
  );
}

/** Signup that carries the chosen plan through to checkout: after signup (and verification) the
 * visitor lands on /os/settings/plan with that plan already selected (PlanPicker). */
const signupFor = (plan: string) =>
  `/signup?plan=${plan}&returnTo=${encodeURIComponent(`/os/settings/plan?plan=${plan}`)}`;

/** The five plans, mirrored from the billing source of truth (src/app/plans.mjs). */
const plans = [
  {
    name: 'Free',
    forWho: 'To try LAMID ONE',
    price: '$0',
    note: '500-point welcome reward once verified',
    includes: ['Strategy and decision engines', '1 person'],
    cta: 'Get started',
    to: '/signup',
    explore: { to: '/product/strategy', label: 'See strategy and decision engines' },
  },
  {
    name: 'Personal',
    forWho: 'For individuals and creators',
    price: '$25',
    note: 'per month, or $250 a year',
    includes: [
      'Everything in Free, plus:',
      'Operations, risk and governance engines',
      '600 points a month',
    ],
    cta: 'Get started',
    to: signupFor('personal'),
    explore: { to: '/product/operations', label: 'See operations, risk and governance engines' },
  },
  {
    name: 'Professional',
    forWho: 'For professionals and founders',
    price: '$39',
    note: 'per month, or $390 a year',
    includes: [
      'Everything in Personal, plus:',
      'Growth, change and finance engines',
      '1,500 points a month',
    ],
    cta: 'Get started',
    to: signupFor('professional'),
    explore: { to: '/product/growth-change', label: 'See growth, change and finance engines' },
  },
  {
    name: 'Team',
    forWho: 'For teams and small businesses',
    price: '$29',
    note: 'per person a month, for 3 to 10 people',
    includes: ['Every engine, including people', '1,000 points per person a month'],
    cta: 'Get started',
    to: signupFor('team'),
    explore: { to: '/product/people', label: 'See the people engines' },
  },
  {
    name: 'Enterprise',
    forWho: 'For organisations and institutions',
    price: 'Custom',
    note: 'by agreement',
    includes: ['Every engine', 'Up to 200 people or more', 'Expert advisers'],
    cta: 'Talk to our team',
    to: '/contact',
    explore: { to: '/product/advisory', label: 'See expert advisory' },
  },
] as const;

/** Plan cards side by side, each stating who it is for and what it adds, as on HubSpot's tiers. */
export function PricingTiers() {
  return (
    <section className="pricing-block" id="plans" aria-label="Plans">
      <div className="pricing-tiers">
        {plans.map((plan, index) => (
          <article key={plan.name} className="pricing-tier">
            <span className="pricing-tier-dots" aria-hidden="true">
              {Array.from({ length: index + 1 }, (_, i) => (
                <span key={i} />
              ))}
            </span>
            <h2>{plan.name}</h2>
            <p className="pricing-tier-for">{plan.forWho}</p>
            <p className="pricing-tier-price">
              <strong>{plan.price}</strong>
              <small>{plan.note}</small>
            </p>
            <ul className="pricing-tier-list">
              {plan.includes.map((item) => {
                const lead = item.startsWith('Everything in ');
                const points = /points/i.test(item);
                return (
                  <li key={item} className={lead ? 'is-lead' : points ? 'is-points' : undefined}>
                    {item.replace(/, plus:$/, '')}
                    {lead && <span aria-hidden="true"> +</span>}
                  </li>
                );
              })}
            </ul>
            <Link
              className={`button ${index === plans.length - 1 ? 'button-primary' : 'button-secondary'}`}
              to={plan.to}
            >
              {plan.cta}
            </Link>
            <Link className="pricing-tier-explore" to={plan.explore.to}>
              {plan.explore.label} →
            </Link>
          </article>
        ))}
      </div>
      <PricingAssist
        lead="Help choosing a plan?"
        links={[
          { to: '/demo', label: 'Get a Demo' },
          { to: '/contact', label: 'Talk to our team' },
          { to: '/support', label: 'Contact support' },
        ]}
      />
    </section>
  );
}

/** Live price cards: pay-as-you-go points first, then every published bundle. */
export function PricingCards({
  billables,
  bundles,
  error,
}: {
  billables: Billables | null;
  bundles: Bundle[] | null;
  error: string;
}) {
  return (
    <section className="pricing-block" id="billables" aria-labelledby="pricing-prices-title">
      <header className="pricing-block-head">
        <h2 id="pricing-prices-title">Every product, in the open</h2>
        <p>
          {billables ? (
            <>
              Points cover every engine call — 1 point costs{' '}
              {formatMinor(billables.pointsUnitPriceMinor, billables.currency)}. Engine access and
              points are separate: check that your plan or bundle includes the engine you want.
            </>
          ) : (
            <SkeletonLine width={320} height={12} />
          )}
        </p>
      </header>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {!billables && !error && <SkeletonCards count={3} />}
      {billables && (
        <div className="pricing-cards">
          <article className="pricing-card">
            <h3>Pay as you go</h3>
            <p>
              Top up usage for engines you already have access to. This points purchase is one-time
              and does not unlock excluded engines.
            </p>
            <div className="pricing-card-price">
              {formatMinor(billables.pointsUnitPriceMinor, billables.currency)}
              <span>/point</span>
            </div>
            <Link className="button button-secondary" to="/signup">
              Buy points
            </Link>
          </article>
          {bundles?.map((bundle) => (
            <article key={bundle.id} className="pricing-card is-bundle">
              <h3>{bundle.name}</h3>
              <p>{bundle.description || `${bundle.points_included} points included`}</p>
              <div className="pricing-card-price">
                {formatMinor(bundle.price_minor, bundle.currency)}
                <span>{bundle.billing_cycle === 'monthly' ? '/mo' : ' one-time'}</span>
              </div>
              <Link className="button button-primary" to="/signup">
                Buy now
              </Link>
              {bundle.items.length > 0 && (
                <>
                  <span className="pricing-card-label">Included</span>
                  <ul className="pricing-card-features" data-scroll-feedback="off">
                    <li>{bundle.points_included} points included</li>
                    {bundle.items.map((item) => (
                      <li key={item.id}>{item.name}</li>
                    ))}
                  </ul>
                </>
              )}
            </article>
          ))}
          <article className="pricing-card is-bundle">
            <h3>Build your own bundle</h3>
            <p>
              Pick only the engines you need, add points, and pay once. No subscription and no
              automatic renewal.
            </p>
            <a className="button button-primary" href="#bundle">
              Build a bundle
            </a>
          </article>
        </div>
      )}
      <PricingAssist
        lead="Questions about points, charges or refunds?"
        links={[
          { to: '/help/account', label: 'Billing help' },
          { to: '/support', label: 'Contact support' },
        ]}
      />
    </section>
  );
}

const PREVIEW_ROWS = 8;

/** Seats the Free plan opens — mirrors PLANS.free.seats in src/app/plans.mjs. */
const FREE_PLAN_SEATS = new Set(['Clarity']);
/** Catalog engine ids (s01, Q12…), the only tools the plan's seats open (entitlements.mjs). */
const ENGINE_CODE = /^[a-z]\d{2,3}$/i;

/** Everything a Free-plan workspace can use: zero-point tools open to everyone, plus every
 * catalog engine in a Free seat (same rule as hasToolAccess in src/app/entitlements.mjs). */
const isFreeTool = (tool: Billable) =>
  tool.points_cost === 0 || (ENGINE_CODE.test(tool.id) && FREE_PLAN_SEATS.has(tool.home_engine));

/** The full line-item list, filtered by engine; the first rows show, the rest open on request. */
export function PricingCompare({ billables }: { billables: Billables | null }) {
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState(false);
  const engines = useMemo(
    () => (billables ? Array.from(new Set(billables.tools.map((t) => t.home_engine))).sort() : []),
    [billables],
  );
  const rows = useMemo(() => {
    if (!billables) return [];
    if (filter === 'all') return billables.tools;
    if (filter === 'free') return billables.tools.filter(isFreeTool);
    return billables.tools.filter((t) => t.home_engine === filter);
  }, [billables, filter]);
  const shown = open ? rows : rows.slice(0, PREVIEW_ROWS);
  const filters = [
    { id: 'all', label: 'All products' },
    { id: 'free', label: 'FREE' },
    ...engines.map((e) => ({ id: e, label: e })),
  ];

  return (
    <section className="pricing-block" id="compare" aria-labelledby="pricing-compare-title">
      <header className="pricing-block-head">
        <h2 id="pricing-compare-title">All products</h2>
      </header>
      {!billables ? (
        <SkeletonCards count={2} />
      ) : (
        <>
          <div className="pricing-filters" role="group" aria-label="Filter products">
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => {
                  setFilter(f.id);
                  setOpen(false);
                }}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="pricing-table-wrap">
            <table className="pricing-table">
              <thead>
                <tr>
                  <th>Engine</th>
                  <th>Suite</th>
                  <th>Oversight</th>
                  <th>Cost</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((tool) => (
                  <tr key={tool.id}>
                    <td>{tool.name}</td>
                    <td>{tool.home_engine}</td>
                    <td>100% Human (Human controlled)</td>
                    <td>
                      {tool.points_cost === 0
                        ? 'Free'
                        : `${tool.points_cost} pt${tool.points_cost === 1 ? '' : 's'}`}
                    </td>
                  </tr>
                ))}
                {filter === 'all' &&
                  (open || rows.length <= PREVIEW_ROWS) && (
                    <tr>
                      <td>{billables.deepReview.name}</td>
                      <td>—</td>
                      <td>{billables.deepReview.description}</td>
                      <td>{billables.deepReview.pointsCost} pts</td>
                    </tr>
                  )}
              </tbody>
            </table>
          </div>
          {rows.length > PREVIEW_ROWS && (
            <button
              type="button"
              className="pricing-show-all"
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
            >
              {open ? 'Show fewer' : 'Show all products'}
              <ChevronDown size={16} aria-hidden="true" />
            </button>
          )}
          <div className="pricing-compare-actions">
            <Link className="button button-secondary" to="/product">
              See what each engine does
            </Link>
            <Link className="button button-primary" to="/signup">
              {filter === 'free' ? 'Start free' : 'Create an account'}
            </Link>
          </div>
          <PricingAssist
            lead="Not sure which engine fits your work?"
            links={[
              { to: '/help/product', label: 'Product help' },
              { to: '/support', label: 'Ask support' },
            ]}
          />
        </>
      )}
    </section>
  );
}

/** Steps a visitor takes after reading the prices, then where to get help choosing. */
const steps = [
  {
    title: 'Start free',
    body: 'Create an account and use the strategy and decision engines. Verify it to get 500 welcome points.',
    link: { to: '/help/getting-started', label: 'Getting started guide' },
  },
  {
    title: 'Run engines with points',
    body: 'Each engine run uses points. Your plan adds points every month, and you can top up at any time.',
    link: { to: '/product', label: 'Browse the engines' },
  },
  {
    title: 'Upgrade or build a bundle',
    body: 'Move to a plan that opens more engines, or buy only the engines you need as a one-time bundle.',
    link: { to: '#bundle', label: 'Build a bundle' },
  },
] as const;

const helpLinks = [
  { to: '/help', label: 'Help centre', note: 'Answers about accounts, points and billing' },
  { to: '/support', label: 'Contact support', note: 'Ask about a charge, a plan or an engine' },
  { to: '/contact', label: 'Talk to our team', note: 'Team, enterprise and custom pricing' },
  { to: '/demo', label: 'See a demo', note: 'Try LAMID ONE before you sign up' },
] as const;

export function PricingHelp() {
  return (
    <section className="pricing-block" id="help" aria-labelledby="pricing-help-title">
      <header className="pricing-block-head">
        <h2 id="pricing-help-title">How it works</h2>
      </header>
      <div className="pricing-help">
        <ol className="pricing-steps">
          {steps.map((step) => (
            <li key={step.title}>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
              {step.link.to.startsWith('#') ? (
                <a href={step.link.to}>{step.link.label} →</a>
              ) : (
                <Link to={step.link.to}>{step.link.label} →</Link>
              )}
            </li>
          ))}
        </ol>
        <aside className="pricing-help-links" aria-labelledby="pricing-help-links-title">
          <h3 id="pricing-help-links-title">Need help choosing?</h3>
          <ul>
            {helpLinks.map((item) => (
              <li key={item.to}>
                <Link to={item.to}>
                  <strong>{item.label}</strong>
                  <span>{item.note}</span>
                </Link>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </section>
  );
}

/** One quiet line of help links under a pricing section: where to ask before buying. */
export function PricingAssist({
  lead,
  links,
}: {
  lead: string;
  links: readonly { to: string; label: string }[];
}) {
  return (
    <p className="pricing-assist">
      <span>{lead}</span>
      {links.map((link) => (
        <Link key={link.to} to={link.to}>
          {link.label}
        </Link>
      ))}
    </p>
  );
}
