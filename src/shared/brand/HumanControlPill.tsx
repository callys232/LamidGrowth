import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Check, ShieldCheck } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { brandTaglines } from './pillars';
import './human-control-pill.css';

const SKIP = '.hc-pill-band, .hc-pill-slot, footer.public-footer, nav, script, style';

/** The element holding the page's sections: walk down from <main> while one child wraps everything. */
function sectionList(main: HTMLElement): HTMLElement[] {
  let el: HTMLElement = main;
  for (let depth = 0; depth < 6; depth += 1) {
    const kids = [...el.children].filter(
      (c): c is HTMLElement => c instanceof HTMLElement && !c.matches(SKIP) && c.offsetHeight > 0,
    );
    if (kids.length !== 1) return kids;
    el = kids[0];
  }
  return [];
}

/** The three moments where the person decides — the humanControl sentence, as checkpoints. */
const STEPS = [
  'You set the objective',
  'You review recommendations',
  'You approve consequential work',
];
/** "Continuous intelligence." + "You in control." — the second half is the accent. */
const [first, rest] = (() => {
  const i = brandTaglines.authority.indexOf('. ');
  return i < 0
    ? [brandTaglines.authority, '']
    : [brandTaglines.authority.slice(0, i + 1), brandTaglines.authority.slice(i + 2)];
})();

function Pill() {
  return (
    <aside className="hc-pill-band" aria-label="Human control">
      <Link className="hc-pill" to="/trust/governance">
        <span className="hc-pill-icon" aria-hidden="true">
          <ShieldCheck size={22} strokeWidth={1.8} />
        </span>
        <span className="hc-pill-text">
          <strong className="hc-pill-title">
            {first}
            {rest && <em> {rest}</em>}
          </strong>
          <span className="hc-pill-steps">
            {STEPS.map((step) => (
              <span key={step} className="hc-pill-step">
                <Check size={13} strokeWidth={3} aria-hidden="true" />
                {step}
              </span>
            ))}
          </span>
          <span className="hc-pill-note">Advisers join when you want their perspective.</span>
        </span>
        <span className="hc-pill-more">
          How it works
          <ArrowRight size={14} aria-hidden="true" />
        </span>
      </Link>
    </aside>
  );
}

/**
 * The LAMID ONE promise, on every public page: intelligence assists, people decide.
 * Links to the governance page that explains how approval and review work.
 *
 * Rendered at the end of <main>, then placed just before the page's second-to-last section
 * (on home: above "From your objective to steady progress"). Pages with fewer than three
 * sections keep it at the end.
 *
 * `ready` must stay false until the page's sections have mounted. On a prerendered page they are
 * already visible before React has taken them over; inserting an element among them that early makes
 * React discard the prerendered page and draw it again (hydration error #418).
 */
export function HumanControlPill({ ready }: { ready: boolean }) {
  const { pathname } = useLocation();
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!ready) return undefined;
    const main = document.querySelector<HTMLElement>('main.content-page');
    if (!main) return undefined;
    const holder = document.createElement('div');
    holder.className = 'hc-pill-slot';
    let timer = 0;

    const place = () => {
      const sections = sectionList(main);
      if (sections.length < 3) return;
      const target = sections[sections.length - 2];
      if (holder.nextElementSibling === target) return;
      target.parentElement?.insertBefore(holder, target);
      setSlot(holder);
    };
    // Lazy pages and late sections mount after this effect: re-check while the page settles.
    const observer = new MutationObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(place, 150);
    });
    observer.observe(main, { childList: true, subtree: true });
    const stop = window.setTimeout(() => observer.disconnect(), 6000);
    place();

    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
      window.clearTimeout(stop);
      setSlot(null);
      holder.remove();
    };
  }, [pathname, ready]);

  return slot ? createPortal(<Pill />, slot) : <Pill />;
}
