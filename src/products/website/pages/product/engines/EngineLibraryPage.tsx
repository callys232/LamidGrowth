import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, ChevronRight, Lock, Play } from 'lucide-react';
import { EngineVectorThumb } from '../EngineVectorArt';
import { getEngineGuide } from '../suitePlaybooksAndUseCases';
import {
  ENGINE_POINTS,
  LIBRARY_GROUPS,
  LIBRARY_SUITES,
  TIERS,
  groupUse,
  tiersFor,
  type LibraryGroup,
  type LibrarySuite,
} from './engineLibraryData';
import '../product.css';
import '../product-suite.css';
import { SuiteVector } from './SuiteVector';
import './engine-library.css';
import '../../../../../shared/ui/brand-logo.css';

/**
 * /product/engines — every suite, engine and tool in LAMID ONE: what each does, how to use it,
 * its artwork, which plan opens it, and how each user group uses it.
 *
 * Suites use the home page's stacked product cards (sticky, each card settling a step lower
 * than the last). Inside a card one engine is shown at a time: pick it from the list and the
 * detail swaps in place, so no card ever grows past the screen. User groups use a fanned deck:
 * the chosen group sits in front, the others fan out behind it and can be pulled forward.
 */
function GroupGlance({ group }: { group: LibraryGroup }) {
  const rank = TIERS.findIndex((t) => t.id === group.tier);
  const tier = TIERS[rank];
  const open = LIBRARY_SUITES.filter((s) => TIERS.findIndex((t) => t.id === s.tier) <= rank);
  return (
    <dl className="elib-glance">
      <div>
        <dt>Works on</dt>
        <dd>{group.lens.scope}</dd>
      </div>
      <div>
        <dt>Open on {tier?.name}</dt>
        <dd>{open.map((s) => s.name).join(' · ')}</dd>
      </div>
      <div>
        <dt>Price</dt>
        <dd>
          {tier?.price} {tier?.note}
        </dd>
      </div>
    </dl>
  );
}

/** Brand-red accent phrase: letters write in one by one, a pen-stroke underline sweeps under
 * them, then a soft wave ripples through the letters on a loop. Screen readers get the plain
 * phrase; the per-letter spans and the stroke are decorative. */
function AccentText({ text }: { text: string }) {
  return (
    <em className="elib-accent" aria-label={text}>
      <span className="elib-accent-letters" aria-hidden="true">
        {Array.from(text).map((ch, i) => (
          <span key={i} style={{ '--l': i } as CSSProperties}>
            {ch === ' ' ? '\u00a0' : ch}
          </span>
        ))}
      </span>
      <svg viewBox="0 0 200 14" preserveAspectRatio="none" aria-hidden="true">
        <path d="M3 9.5C38 4.5 92 3 197 7.5" pathLength={1} />
      </svg>
    </em>
  );
}

export function EngineLibraryPage() {
  return (
    <div className="prod-page elib-page" data-scroll-feedback="off">
      <LibraryHero />
      <TierLadder />
      <SuiteStack />
      <GroupDeck />
      <section className="prod-close">
        <h2>
          Start with the <span className="elib-key">dashboards</span> that fit your work.
        </h2>
        <div className="prod-actions">
          <Link className="prod-btn prod-btn-light" to="/signup">
            Get Started Free
          </Link>
          <Link className="prod-btn prod-btn-ghost" to="/demo">
            Get a Demo
          </Link>
          <Link className="prod-btn prod-btn-ghost" to="/pricing">
            See pricing
          </Link>
        </div>
      </section>
    </div>
  );
}

/** The fanned hero deck: four suites whose drawings read well side by side. */
const HERO_SUITES = ['decisions', 'finance', 'risk-governance', 'people'];

function LibraryHero() {
  return (
    <section className="elib-hero">
      <nav className="ps-crumbs" aria-label="Breadcrumb">
        <Link to="/">Home</Link> <span aria-hidden="true">›</span>{' '}
        <Link to="/product">Product</Link> <span aria-hidden="true">›</span>{' '}
        <span>LAMID ONE Suite</span>
      </nav>
      <div className="elib-hero-grid">
        <div>
          {/* Same wordmark files as the navbar (Brand full), light/dark swapped by brand-logo.css. */}
          <div className="elib-brand-eyebrow" role="img" aria-label="LAMID ONE Suite">
            <img
              className="brand-full-logo-img brand-full-logo-light"
              src="/brand/lamidone-full-logo.png"
              alt="LAMID ONE"
              width={958}
              height={182}
            />
            <img
              className="brand-full-logo-img brand-full-logo-dark"
              src="/brand/lamidone-full-logo-dark.png"
              alt="LAMID ONE"
              width={958}
              height={182}
            />
            <span className="elib-suite-word">Suite</span>
          </div>
          <h1>
            Each <span className="elib-key">Dashboard</span>, what it does, and{' '}
            <span className="elib-nowrap">
              <AccentText text="how to use it" />.
            </span>
          </h1>
          <p className="prod-lede">
            Each module does one job — score a decision, find a skills gap, project cash — and shows
            the method it used. Browse them by dashboard, see which plan opens each one, and how
            your kind of work puts them to use. You stay in control of every result.
          </p>
        </div>
        <div className="elib-hero-art" aria-hidden="true">
          {HERO_SUITES.map((id, i) => (
            <div
              key={id}
              className="elib-hero-tile"
              style={{ '--i': i } as CSSProperties}
              data-suite={id}
            >
              <SuiteVector suite={id} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Plans as a climbing ladder: each step adds suites to the ones below it. */
function TierLadder() {
  const ladder = useRef<HTMLOListElement>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ladder.current;
    if (!el || !('IntersectionObserver' in window)) {
      setInView(true);
      return undefined;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setInView(true);
        io.disconnect();
      },
      { threshold: 0.25 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <section className="elib-section" aria-labelledby="elib-tiers-title">
      <header className="elib-head">
        <p className="prod-eyebrow">Plans</p>
        <h2 id="elib-tiers-title">
          Each <span className="elib-key">plan</span> opens more{' '}
          <span className="elib-key">dashboards</span>.
        </h2>
        <p>
          Every plan includes everything in the plan before it. Runs use points: {ENGINE_POINTS} per
          module run.
        </p>
      </header>
      <ol ref={ladder} className={`elib-ladder${inView ? ' is-in-view' : ''}`}>
        {TIERS.map((tier, i) => {
          const added = LIBRARY_SUITES.filter((s) => s.tier === tier.id);
          return (
            <li key={tier.id} style={{ '--step': i } as CSSProperties}>
              <div className="elib-ladder-top">
                <strong>{tier.name}</strong>
                <span className="elib-ladder-price">
                  {tier.price} <small>{tier.note}</small>
                </span>
              </div>
              <p>{tier.forWho}</p>
              {i > 0 && (
                <span className="elib-ladder-inherit">+ everything in {TIERS[i - 1].name}</span>
              )}
              <ul>
                {added.map((s) => (
                  <li key={s.id} data-suite={s.id}>
                    <s.icon size={14} aria-hidden="true" /> {s.name}
                  </li>
                ))}
                {added.length === 0 && (
                  <li className="is-muted">Every dashboard, for 3–10 people</li>
                )}
              </ul>
            </li>
          );
        })}
      </ol>
      <p className="elib-ladder-cta">
        <Link to="/pricing#plans">Compare plans and prices</Link>
        <Link to="/support">Ask which plan fits</Link>
      </p>
    </section>
  );
}

function SuiteStack() {
  const [active, setActive] = useState(LIBRARY_SUITES[0]?.id);
  return (
    <section className="elib-section" aria-labelledby="elib-suites-title">
      <header className="elib-head">
        <p className="prod-eyebrow">Dashboards</p>
        <h2 id="elib-suites-title">
          What each <span className="elib-key">dashboard</span> does, and{' '}
          <span className="elib-nowrap">
            <AccentText text="how to use it" />.
          </span>
        </h2>
        <p>
          Scroll through the dashboards. In each one, pick a module to see its method, the steps to
          run it, and a worked example.
        </p>
      </header>
      {/* Phones: pick a dashboard from the chip strip and see one card at a time, instead of
          scrolling nine full cards. Desktop keeps the sticky stack and hides the strip. */}
      <div className="elib-stack-chips" role="tablist" aria-label="Dashboards">
        {LIBRARY_SUITES.map((suite) => {
          const Icon = suite.icon;
          return (
            <button
              key={suite.id}
              type="button"
              role="tab"
              data-suite={suite.id}
              aria-selected={suite.id === active}
              onClick={() => setActive(suite.id)}
            >
              <Icon size={15} aria-hidden="true" />
              {suite.name}
            </button>
          );
        })}
      </div>
      <div className="elib-stack">
        {LIBRARY_SUITES.map((suite, i) => (
          <SuiteCard key={suite.id} suite={suite} index={i} active={suite.id === active} />
        ))}
      </div>
    </section>
  );
}

function SuiteCard({
  suite,
  index,
  active,
}: {
  suite: LibrarySuite;
  index: number;
  active: boolean;
}) {
  const [code, setCode] = useState(suite.engines[0]?.code);
  // Phones fold the steps and worked example behind a toggle; desktop always shows them.
  const [expanded, setExpanded] = useState(false);
  const engine = suite.engines.find((e) => e.code === code) ?? suite.engines[0];
  const guide = engine ? getEngineGuide(engine) : null;
  const engineIndex = suite.engines.indexOf(engine);
  const Icon = suite.icon;
  return (
    <article
      className={`elib-card${active ? ' is-active' : ''}`}
      data-suite={suite.id}
      style={{ '--card-i': index } as CSSProperties}
      aria-labelledby={`elib-${suite.id}`}
    >
      <aside className="elib-card-side">
        <div className="elib-card-head">
          <span className="elib-card-icon" aria-hidden="true">
            <Icon size={20} />
          </span>
          <div>
            <h3 id={`elib-${suite.id}`}>{suite.name}</h3>
            <span className="elib-card-eyebrow">{suite.config.eyebrow}</span>
          </div>
        </div>
        <SuiteVector suite={suite.id} />
        <p className="elib-card-line">{suite.config.thesis.description}</p>
        <div className="elib-card-tiers" aria-label="Plans that include this dashboard">
          {tiersFor(suite).map((t) => (
            <span key={t.id}>{t.name}</span>
          ))}
        </div>
        <Link className="elib-card-more" to={`/product/${suite.id}`}>
          Explore the {suite.name} dashboard <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </aside>

      <div className="elib-card-body">
        <div className="elib-engine-nav">
          <p className="elib-engine-nav-label">{suite.service ? 'Services' : 'Modules'}</p>
          <div
            className="elib-engine-list"
            role="listbox"
            aria-label={`${suite.name} ${suite.service ? 'services' : 'modules'}`}
          >
            {suite.engines.map((e) => (
              <button
                key={e.code}
                type="button"
                role="option"
                aria-selected={e.code === engine.code}
                onClick={() => setCode(e.code)}
              >
                <span className="elib-engine-name">{e.name}</span>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>

        {engine && guide && (
          <div className="elib-engine" aria-live="polite">
            <div className="elib-engine-top">
              <EngineVectorThumb code={engine.code} index={engineIndex} name={engine.name} />
              <div className="elib-engine-title">
                <h4>{engine.name}</h4>
                {engine.standard && <span className="elib-standard">{engine.standard}</span>}
              </div>
            </div>
            <p className="elib-purpose">{engine.purpose}</p>
            <dl className="elib-facts">
              <div className="elib-fact-wide">
                <dt>How it works</dt>
                <dd>{guide.howItWorks}</dd>
              </div>
              <div className="elib-fact-tile">
                <dt>When to run it</dt>
                <dd>{guide.cadence}</dd>
              </div>
              <div className="elib-fact-tile">
                <dt>{suite.service ? 'Engagement' : 'Each run'}</dt>
                <dd>
                  {suite.service
                    ? 'Agreed per piece of work, funded by milestone'
                    : `${ENGINE_POINTS} points · opens from ${tiersFor(suite)[0].name}`}
                </dd>
              </div>
            </dl>
            <button
              type="button"
              className="elib-more-toggle"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? 'Hide steps and example' : 'Steps and worked example'}
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            <div className={`elib-engine-more${expanded ? ' is-open' : ''}`}>
              <h5>How to use it</h5>
              <ol className="elib-steps">
                {guide.playbookSteps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <h5>Worked example</h5>
              <div className="elib-sample">
                <span className="elib-sample-in">
                  <small>You enter</small>
                  {guide.sampleRun.inputs}
                </span>
                <span className="elib-sample-arrow" aria-hidden="true">
                  <ArrowRight size={16} />
                </span>
                <span className="elib-sample-out">
                  <small>You get</small>
                  {guide.sampleRun.output}
                </span>
              </div>
            </div>
            <div className="elib-engine-cta">
              {suite.service ? (
                <Link className="elib-try" to="/contact">
                  Talk to us about {engine.name} <ArrowRight size={16} aria-hidden="true" />
                </Link>
              ) : (
                <Link className="elib-try" to={`/demo#engine-${engine.code}`}>
                  <Play size={15} aria-hidden="true" /> Try {engine.name} in the demo
                </Link>
              )}
              <span className="elib-try-note">
                {suite.service ? 'Scoped with an adviser' : 'No sign-up · sample data'}
              </span>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

/** User groups as a fanned deck: the chosen group in front, the rest fanned behind it. */
function GroupDeck() {
  const [active, setActive] = useState(0);
  const group = LIBRARY_GROUPS[active];
  const groupSuites = useMemo(
    () => LIBRARY_SUITES.filter((s) => group.suites.includes(s.id) && !s.service),
    [group],
  );
  const [suiteId, setSuiteId] = useState<string | null>(null);
  const suite = groupSuites.find((s) => s.id === suiteId) ?? groupSuites[0] ?? LIBRARY_SUITES[0];
  const [engineCode, setEngineCode] = useState<string | null>(null);
  const engine = suite.engines.find((e) => e.code === engineCode) ?? suite.engines[0];
  const use = groupUse(group, engine, suite);

  function pick(i: number) {
    setActive(i);
    setSuiteId(null);
    setEngineCode(null);
  }

  return (
    <section className="elib-section" aria-labelledby="elib-groups-title">
      <header className="elib-head">
        <p className="prod-eyebrow">User groups</p>
        <h2 id="elib-groups-title">
          How each user group uses the <span className="elib-key">dashboards</span>.
        </h2>
        <p>
          Pick who you are. The card in front shows the dashboards to start with, the plan that
          fits, and how to use any module on your own work.
        </p>
      </header>

      <div className="elib-deck-wrap">
        <div className="elib-deck-tabs" role="tablist" aria-label="User groups">
          {LIBRARY_GROUPS.map((g, i) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={i === active}
              aria-controls="elib-deck-front"
              onClick={() => pick(i)}
              style={{ '--g': g.accent } as CSSProperties}
            >
              {g.name}
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          ))}
        </div>

        <div className="elib-deck">
          {LIBRARY_GROUPS.map((g, i) => {
            const depth = (i - active + LIBRARY_GROUPS.length) % LIBRARY_GROUPS.length;
            if (depth > 3) return null;
            if (depth > 0)
              return (
                <button
                  key={g.id}
                  type="button"
                  className="elib-deck-card is-behind"
                  style={{ '--depth': depth, '--g': g.accent } as CSSProperties}
                  onClick={() => pick(i)}
                  aria-label={`Show ${g.name}`}
                >
                  <img src={g.photo} alt="" loading="lazy" />
                  <span>{g.name}</span>
                </button>
              );
            return (
              <article
                key={g.id}
                id="elib-deck-front"
                className="elib-deck-card is-front"
                role="tabpanel"
                style={{ '--depth': 0, '--g': g.accent } as CSSProperties}
              >
                <div className="elib-deck-photo">
                  <img src={g.photo} alt={g.photoAlt} />
                  <span className="elib-deck-tier">
                    Fits the {TIERS.find((t) => t.id === g.tier)?.name} plan
                  </span>
                </div>
                <GroupGlance group={g} />
                <div className="elib-deck-body">
                  <span className="elib-card-eyebrow">For {g.name}</span>
                  <h3>{g.lead}</h3>
                  <div className="elib-chips" role="group" aria-label="Start with these dashboards">
                    {groupSuites.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        aria-pressed={s.id === suite.id}
                        data-suite={s.id}
                        onClick={() => {
                          setSuiteId(s.id);
                          setEngineCode(null);
                        }}
                      >
                        <s.icon size={14} aria-hidden="true" /> {s.name}
                      </button>
                    ))}
                  </div>
                  <label className="elib-select">
                    <span>Module</span>
                    <select value={engine.code} onChange={(e) => setEngineCode(e.target.value)}>
                      {suite.engines.map((e) => (
                        <option key={e.code} value={e.code}>
                          {e.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="elib-use" aria-live="polite">
                    <p className="elib-use-point">{use.point}</p>
                    <p>{use.does}</p>
                    <p>{use.review}</p>
                    <p className={`elib-use-plan${use.included ? '' : ' is-upgrade'}`}>
                      {use.included ? (
                        <Check size={15} aria-hidden="true" />
                      ) : (
                        <Lock size={15} aria-hidden="true" />
                      )}
                      {use.included
                        ? `Included in the ${use.plan.name} plan`
                        : `Opens on the ${use.plan.name} plan`}
                    </p>
                  </div>
                  <Link className="elib-card-more" to={LIBRARY_ROUTES[g.id] ?? '/who-its-for'}>
                    More for {g.name} <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

const LIBRARY_ROUTES: Record<string, string> = {
  individuals: '/who-its-for/individuals',
  professionals: '/who-its-for/professionals',
  creators: '/who-its-for/creators',
  founders: '/who-its-for/founders',
  teams: '/who-its-for/teams',
  smes: '/who-its-for/smes',
  organisations: '/who-its-for/enterprises',
  social: '/who-its-for/institutions',
};
