import { useLayoutEffect, useRef, useState } from 'react';

/** A comet that travels round a pill's edge at an even speed. Drop it inside any pill with
 * `position: relative`; it inherits the pill's text colour. The corner radius is measured
 * from the rendered height (half of it), so the track is an exact pill, never an ellipse. */
export function PillTrace({ className = '' }: { className?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const [radius, setRadius] = useState(0);
  useLayoutEffect(() => {
    const svg = ref.current;
    if (!svg) return undefined;
    const measure = () => setRadius(Math.max(0, svg.getBoundingClientRect().height / 2 - 0.75));
    measure();
    if (!('ResizeObserver' in window)) return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);
  return (
    <svg ref={ref} className={`pill-trace ${className}`.trim()} aria-hidden="true">
      {(['track', 'tail', 'head'] as const).map((part) => (
        <rect
          key={part}
          className={`pill-trace-${part}`}
          rx={radius}
          ry={radius}
          pathLength={100}
        />
      ))}
    </svg>
  );
}
