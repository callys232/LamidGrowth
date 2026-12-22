import { useLayoutEffect, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import './text-reveal.css';

/* Public pages only: the workspace shell owns its own motion. */
const scopes = 'main.content-page, .lamid-home';
const headings = 'h1, h2';
const labels = '[class*="eyebrow"], [class*="kicker"]';
const targets = `${headings}, ${labels}`;
const excluded =
  'nav, footer, [role="dialog"], [role="menu"], [role="tablist"], [data-text-reveal="off"], .workspace-main';

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
let firstSync = true;

function kindOf(el: HTMLElement): 'title' | 'heading' | 'label' {
  if (el.tagName === 'H1') return 'title';
  if (el.tagName === 'H2') return 'heading';
  return 'label';
}

/**
 * Page titles and section headings rise and wipe in, left to right, as they come into view;
 * the eyebrow above a heading leads it in. CSS-only on each element: no text is split, so the
 * markup React renders is never touched beyond one data attribute.
 */
export function TextReveal() {
  const { pathname } = useLocation();
  useIsoLayoutEffect(() => {
    const root = document.getElementById('root');
    if (!root || !('IntersectionObserver' in window)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    // A prerendered page is already painted: leave what is on screen alone the first time.
    const skipVisible = firstSync && root.hasAttribute('data-prerendered');
    firstSync = false;

    const tracked = new Set<HTMLElement>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          el.dataset.textReveal = 'in';
          observer.unobserve(el);
        }
      },
      { rootMargin: '0px 0px -10% 0px', threshold: 0.2 },
    );
    const finish = (event: AnimationEvent) => {
      const el = event.target as HTMLElement;
      if (el.dataset.textReveal === 'in' && event.animationName.startsWith('text-reveal')) {
        el.dataset.textReveal = 'done';
      }
    };
    root.addEventListener('animationend', finish);

    const consider = (el: HTMLElement) => {
      if (tracked.has(el) || el.dataset.textReveal || !el.closest(scopes) || el.closest(excluded))
        return;
      if (!el.textContent?.trim()) return;
      // Leave headings that already animate (or are driven by Motion) as they are.
      const style = getComputedStyle(el);
      if (style.animationName !== 'none' || el.style.transform || el.style.opacity) return;
      tracked.add(el);
      if (skipVisible) {
        const box = el.getBoundingClientRect();
        if (box.top < window.innerHeight && box.bottom > 0) {
          el.dataset.textReveal = 'done';
          return;
        }
      }
      const kind = kindOf(el);
      el.dataset.textRevealKind = kind;
      // An eyebrow directly above leads the heading in.
      const prev = el.previousElementSibling;
      const led = kind !== 'label' && prev instanceof HTMLElement && prev.matches(labels);
      el.style.setProperty('--text-reveal-delay', led ? '120ms' : '0ms');
      el.dataset.textReveal = 'out';
      observer.observe(el);
    };
    const scan = (node: ParentNode) => {
      if (node instanceof HTMLElement && node.matches(targets)) consider(node);
      node.querySelectorAll<HTMLElement>(targets).forEach(consider);
    };
    scan(root);

    // Runs before paint, so lazily loaded sections never flash their headings.
    const mutations = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (node instanceof HTMLElement) scan(node);
        });
      }
    });
    mutations.observe(root, { childList: true, subtree: true });

    return () => {
      mutations.disconnect();
      observer.disconnect();
      root.removeEventListener('animationend', finish);
      for (const el of tracked) {
        delete el.dataset.textReveal;
        delete el.dataset.textRevealKind;
        el.style.removeProperty('--text-reveal-delay');
      }
    };
  }, [pathname]);
  return null;
}
