import type { KeyShape } from '../domain/keyboard';

/** Space around a cell, in key units. The hit area of a key has none. */
export const INSET = 0.065;

/** Outline of a key in its own units: a disc, a pill, or the L of the ISO Enter. */
export function Outline(p: {
  shape: Pick<KeyShape, 'w' | 'h' | 'isoEnter'>;
  className?: string;
  /** Extra distance from the edge. */
  inset?: number;
}) {
  const { w, h, isoEnter } = p.shape;
  const i = INSET + (p.inset ?? 0);
  const r = 0.5 - i;
  if (isoEnter) {
    // The left lobe meets the column where its circle crosses the column's edge.
    const left = 0.25 + i;
    const meet = 0.5 + Math.sqrt(Math.max(0, r * r - (0.5 - left) ** 2));
    const arc = `A${r} ${r} 0 0 1`;
    return (
      <path
        className={p.className}
        d={`M.5 ${i}H1${arc} ${1.5 - i} .5V1.5${arc} 1 ${2 - i}H${left + r}${arc} ${left} 1.5V${meet}${arc} .5 ${i}Z`}
      />
    );
  }
  return (
    <rect className={p.className} x={i} y={i} width={w - 2 * i} height={h - 2 * i} rx={r} ry={r} />
  );
}

/**
 * The line pattern of a group, so groups differ without color: dotted, dashed, double, four
 * arcs, dash-dot and two arcs. The patterns themselves are in the CSS (`data-color`).
 */
export function GroupRing({ shape, color }: { shape: KeyShape; color: number }) {
  return (
    <g className="ring" data-color={color}>
      <Outline shape={shape} inset={0.025} />
      {color === 2 && <Outline shape={shape} inset={0.085} />}
    </g>
  );
}
