import { BOARD_HEIGHT, BOARD_WIDTH, type KeyShape } from '../domain/keyboard';
import type { KeyCode } from '../domain/types';

export interface Arc {
  from: KeyCode;
  to: KeyCode;
  /** The binding is turned off: drawn dashed. */
  off?: boolean;
}

interface Point {
  x: number;
  y: number;
}

/** Connections meet the back edge of a cap, clear of what is printed on it. */
const anchor = (k: KeyShape): Point => ({ x: k.x + k.w * (k.w > 1 ? 0.5 : 0.54), y: k.y + 0.13 });

const round = (n: number) => Math.round(n * 1000) / 1000;

function curve(a: Point, b: Point) {
  const dx = b.x - a.x;
  const length = Math.hypot(dx, b.y - a.y);
  const lift = Math.min(1.9, 0.2 + length * 0.25);
  // Bows upwards; keys above each other get a sideways bow instead of a straight line.
  const c = {
    x: (a.x + b.x) / 2 + (Math.abs(dx) < 1 ? Math.min(0.9, length * 0.35) : 0),
    y: Math.max(-0.6, Math.min(a.y, b.y) - lift),
  };
  const angle = (Math.atan2(b.y - c.y, b.x - c.x) * 180) / Math.PI;
  return {
    d: `M${round(a.x)} ${round(a.y)}Q${round(c.x)} ${round(c.y)} ${round(b.x)} ${round(b.y)}`,
    angle: round(angle),
  };
}

interface Props {
  board: KeyShape[];
  arcs: Arc[];
  /** Key being dragged and where the pointer is, in key units. */
  drag: ({ from: KeyCode; over: KeyCode | null } & Point) | null;
}

/** Decorative connections from a key to what it acts as. The keys carry the same facts. */
export function Arcs({ board, arcs, drag }: Props) {
  const at = (code: KeyCode) => {
    const shape = board.find((k) => k.code === code);
    return shape && anchor(shape);
  };
  const lines = arcs.flatMap(({ from, to, off }) => {
    const a = at(from);
    const b = at(to);
    return a && b ? [{ id: `${from}-${to}`, a, b, off, live: false }] : [];
  });
  const start = drag && at(drag.from);
  // Snaps to the key under the pointer.
  const end = drag && ((drag.over && at(drag.over)) || drag);
  if (start && end) lines.push({ id: 'drag', a: start, b: end, off: false, live: true });

  return (
    <svg className="arcs" viewBox={`0 0 ${BOARD_WIDTH} ${BOARD_HEIGHT}`} aria-hidden>
      {lines.map(({ id, a, b, off, live }) => {
        const { d, angle } = curve(a, b);
        return (
          <g key={id} className="arc" data-off={off || undefined} data-live={live || undefined}>
            <linearGradient
              id={`arc-${id}`}
              gradientUnits="userSpaceOnUse"
              x1={a.x}
              y1={a.y}
              x2={b.x === a.x && b.y === a.y ? a.x + 0.01 : b.x}
              y2={b.y}
            >
              <stop className="stop-from" />
              <stop className="stop-to" offset="1" />
            </linearGradient>
            <path className="arc-halo" d={d} pathLength={1} />
            <path className="arc-line" d={d} pathLength={1} stroke={`url(#arc-${id})`} />
            <circle className="arc-start" cx={a.x} cy={a.y} r={0.085} />
            <path
              className="arc-tip"
              d="M0.04 0L-0.2 -0.13V0.13Z"
              transform={`translate(${b.x} ${b.y}) rotate(${angle})`}
            />
          </g>
        );
      })}
    </svg>
  );
}
