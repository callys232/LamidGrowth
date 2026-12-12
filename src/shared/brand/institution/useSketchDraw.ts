import { useEffect, type RefObject } from 'react';

/**
 * Plays an illustration like a hand-drawn video, on a loop: every shape is sketched in turn
 * (outlined shapes trace their own stroke, solid shapes get a quick ink sketch line), colour
 * washes in behind each line, the finished picture holds, then it erases in the same order
 * and redraws.
 *
 * Every shape runs one Web Animation sharing a single clock, with its own keyframe offsets,
 * so the whole picture stays in sync on every loop (staggered CSS animation-delays drift
 * apart instead). The paper and the faint pattern stay put. Shapes that already have their
 * own CSS animation (orbit, floating cards, dashed links) only fade in, so their motion is
 * kept. Pauses off-screen; does nothing under prefers-reduced-motion.
 */
const CYCLE = 15000; // ms per loop
const DRAW_SPREAD = 0.36; // share of the loop over which shapes start drawing
const DRAW = 0.085; // share of the loop one shape takes to draw
const COLOUR = 0.06; // share of the loop its colour takes to wash in
const ERASE_AT = 0.82; // erasing starts here…
const ERASE_SPREAD = 0.1; // …and is staggered over this share
const ERASE = 0.04;
const INK = '#0d1a2b';
const SHAPES = 'path, rect, circle, ellipse, line, polyline, polygon, text, image, use';
const SKIP_INSIDE = 'defs, clipPath, mask, pattern, linearGradient, radialGradient, symbol, title';

export function useSketchDraw(ref: RefObject<SVGSVGElement | null>) {
  useEffect(() => {
    const svg = ref.current;
    if (!svg || typeof svg.animate !== 'function') return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;

    const shapes = Array.from(svg.querySelectorAll<SVGGraphicsElement>(SHAPES)).filter(
      (el) =>
        !el.closest(SKIP_INSIDE) &&
        !el.classList.contains('inst-bg') &&
        !el.classList.contains('inst-pattern-fill') &&
        !(el.getAttribute('fill') || '').startsWith('url('),
    );
    const n = shapes.length;
    if (!n) return undefined;

    const animations: Animation[] = [];
    const restore: Array<() => void> = [];
    const clamp = (v: number) => Math.min(0.999, Math.max(0.001, v));

    shapes.forEach((el, i) => {
      const cs = getComputedStyle(el);
      const start = clamp((i / n) * DRAW_SPREAD);
      const drawn = clamp(start + DRAW);
      const coloured = clamp(drawn + COLOUR);
      const eraseStart = clamp(ERASE_AT + (i / n) * ERASE_SPREAD);
      const erased = clamp(eraseStart + ERASE);
      const opacity = parseFloat(cs.opacity) || 1;
      const timing = { duration: CYCLE, iterations: Infinity, easing: 'linear' } as const;

      // Whole-shape visibility: hidden → shown at its turn → erased in order.
      const visible = (from: number) => [
        { offset: 0, opacity: 0 },
        { offset: from, opacity: 0 },
        { offset: clamp(from + 0.005), opacity },
        { offset: eraseStart, opacity },
        { offset: erased, opacity: 0 },
        { offset: 1, opacity: 0 },
      ];

      const tag = el.tagName.toLowerCase();
      const hasOwnMotion = cs.animationName && cs.animationName !== 'none';
      const dashed = cs.strokeDasharray && cs.strokeDasharray !== 'none';
      const stroked = cs.stroke && cs.stroke !== 'none' && parseFloat(cs.strokeWidth) > 0;
      const filled = cs.fill && cs.fill !== 'none';

      if (tag === 'text' || tag === 'image' || tag === 'use' || hasOwnMotion || dashed) {
        // Fade in at its turn (keeps any motion the shape already has).
        animations.push(el.animate(visible(start), timing));
        return;
      }

      el.setAttribute('pathLength', '1');
      restore.push(() => el.removeAttribute('pathLength'));
      const fillOpacity = parseFloat(cs.fillOpacity) || 1;

      if (stroked) {
        // Trace its own stroke, then let any fill wash in behind it.
        el.style.strokeDasharray = '1';
        restore.push(() => (el.style.strokeDasharray = ''));
        animations.push(
          el.animate(
            [
              { offset: 0, strokeDashoffset: 1 },
              { offset: start, strokeDashoffset: 1 },
              { offset: drawn, strokeDashoffset: 0 },
              { offset: 1, strokeDashoffset: 0 },
            ],
            timing,
          ),
        );
        if (filled) {
          animations.push(
            el.animate(
              [
                { offset: 0, fillOpacity: 0 },
                { offset: clamp(drawn - DRAW / 3), fillOpacity: 0 },
                { offset: coloured, fillOpacity },
                { offset: 1, fillOpacity },
              ],
              timing,
            ),
          );
        }
      } else {
        // Solid shape: a quick ink sketch line, colour washes in, the line lifts away.
        el.style.stroke = INK;
        el.style.strokeWidth = '1.4';
        el.style.strokeLinejoin = 'round';
        el.style.strokeLinecap = 'round';
        el.style.strokeDasharray = '1';
        restore.push(() => {
          el.style.stroke = '';
          el.style.strokeWidth = '';
          el.style.strokeLinejoin = '';
          el.style.strokeLinecap = '';
          el.style.strokeDasharray = '';
        });
        animations.push(
          el.animate(
            [
              { offset: 0, strokeDashoffset: 1, strokeOpacity: 0.85, fillOpacity: 0 },
              { offset: start, strokeDashoffset: 1, strokeOpacity: 0.85, fillOpacity: 0 },
              { offset: drawn, strokeDashoffset: 0, strokeOpacity: 0.85, fillOpacity: 0 },
              { offset: coloured, strokeDashoffset: 0, strokeOpacity: 0, fillOpacity },
              { offset: 1, strokeDashoffset: 0, strokeOpacity: 0, fillOpacity },
            ],
            timing,
          ),
        );
      }
      animations.push(el.animate(visible(start), timing));
    });

    // Save work while the scene is off-screen.
    let observer: IntersectionObserver | undefined;
    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver(([entry]) => {
        for (const a of animations) {
          if (entry.isIntersecting) a.play();
          else a.pause();
        }
      });
      observer.observe(svg);
    }

    return () => {
      observer?.disconnect();
      for (const a of animations) a.cancel();
      for (const undo of restore) undo();
    };
  }, [ref]);
}
