/**
 * The LAMID ONE signature for artwork: the navbar logo with its name (shared/ui/Brand.tsx,
 * `full`), on a small paper chip, placed in a corner of an SVG illustration. Render it as the
 * last child of the <svg> so it sits on top; give it the svg's viewBox size.
 *
 * Rule across the site: one signature per picture. Photos and 3D renders carry it baked into
 * the image file (public/media), so SVG overlays drawn on top of a photo don't add another.
 *
 * The light logo is used on every surface: its ring, "1" and name are all brand red and stay
 * legible on paper and dark backgrounds alike. Chip styles are inline so artwork CSS that styles
 * every rect or path in its svg can't repaint it.
 */
export const LAMID_LOGO = {
  full: '/brand/lamidone-full-logo.png',
  mark: '/brand/lamidone-icon.png',
  ratio: 958 / 182,
} as const;

type Corner = 'tl' | 'tr' | 'bl' | 'br' | 'bc' | 'tc';

export function LamidSignature({
  width,
  height,
  corner = 'br',
  size,
  chip = true,
  inset: insetOverride,
}: {
  /** The svg's viewBox width and height. */
  width: number;
  height: number;
  corner?: Corner;
  /** Logo height in viewBox units; defaults to ~6% of the shorter side. */
  size?: number;
  chip?: boolean;
  /** Distance from the edges, for art that is cropped to fill its box (`slice`). */
  inset?: number;
}) {
  const h = size ?? Math.max(9, Math.round(Math.min(width, height) * 0.06));
  const w = h * LAMID_LOGO.ratio;
  const padX = chip ? h * 0.55 : 0;
  const padY = chip ? h * 0.4 : 0;
  const boxW = w + padX * 2;
  const boxH = h + padY * 2;
  const inset = insetOverride ?? h * 0.7;
  const x =
    corner === 'tl' || corner === 'bl'
      ? inset
      : corner === 'bc' || corner === 'tc'
        ? (width - boxW) / 2
        : width - boxW - inset;
  const y = corner.startsWith('t') ? inset : height - boxH - inset;
  return (
    <g className="lamid-signature" aria-hidden="true" style={{ pointerEvents: 'none' }}>
      {chip && (
        <rect
          x={x}
          y={y}
          width={boxW}
          height={boxH}
          rx={boxH / 2}
          style={{
            fill: 'rgba(251, 250, 247, 0.94)',
            stroke: 'rgba(13, 26, 43, 0.12)',
            strokeWidth: Math.max(0.6, h * 0.06),
            opacity: 1,
          }}
        />
      )}
      <image
        href={LAMID_LOGO.full}
        x={x + padX}
        y={y + padY}
        width={w}
        height={h}
        preserveAspectRatio="xMidYMid meet"
      />
    </g>
  );
}
