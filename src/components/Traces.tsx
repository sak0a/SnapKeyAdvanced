import { BOARD_HEIGHT, BOARD_WIDTH, type KeyShape } from '../domain/keyboard';
import type { KeyCode } from '../domain/types';
import { INSET } from './KeyShape';

export interface Trace {
  from: KeyCode;
  to: KeyCode;
  /** The binding is turned off: drawn dashed. */
  off?: boolean;
}

export interface Point {
  x: number;
  y: number;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** The channel between two rows. The function row stands a little apart. */
const above = (k: KeyShape) => (k.y === 1.25 ? 1.125 : k.y);
const below = (k: KeyShape) => (k.y + k.h === 1 ? 1.125 : k.y + k.h);

/** Corners of a wire from one key to another: out of the row, along its channel, in. */
export function route(a: KeyShape, b: KeyShape, lane = 0): Point[] {
  const ax = a.x + a.w / 2;
  const bx = b.x + b.w / 2;
  // Wires that share a channel run next to each other.
  const shift = [0, 0.05, -0.05][lane % 3] ?? 0;
  const down = b.y >= a.y + a.h - 0.01;
  const up = a.y >= b.y + b.h - 0.01;
  const start = { x: ax, y: down ? a.y + a.h - INSET : a.y + INSET };
  const end = { x: bx, y: up ? b.y + b.h - INSET : b.y + INSET };
  const leave = (down ? below(a) : above(a)) + shift;
  const enter = down ? above(b) + shift : up ? below(b) + shift : leave;
  if (Math.abs(leave - enter) < 0.2) {
    if (Math.abs(ax - bx) < 0.05) return [start, { x: ax, y: end.y }];
    return [start, { x: ax, y: leave }, { x: bx, y: leave }, end];
  }
  // Further rows are crossed along the border of the target's column, not through legends.
  const side = (ax <= bx ? b.x : b.x + b.w) + shift;
  return [
    start,
    { x: ax, y: leave },
    { x: side, y: leave },
    { x: side, y: enter },
    { x: bx, y: enter },
    end,
  ];
}

/** Path through the points with rounded corners. */
function pathOf(points: Point[]): string {
  return points
    .map((p, i) => {
      const before = points[i - 1];
      const after = points[i + 1];
      if (!before) return `M${round(p.x)} ${round(p.y)}`;
      if (!after) return `L${round(p.x)} ${round(p.y)}`;
      const near = (q: Point) => {
        const length = Math.hypot(q.x - p.x, q.y - p.y);
        const r = Math.min(0.2, length / 2) / (length || 1);
        return `${round(p.x + (q.x - p.x) * r)} ${round(p.y + (q.y - p.y) * r)}`;
      };
      return `L${near(before)}Q${round(p.x)} ${round(p.y)} ${near(after)}`;
    })
    .join('');
}

interface Props {
  board: KeyShape[];
  /** All bindings, drawn quietly behind the keys. */
  quiet: Trace[];
  /** What the user is looking at, drawn on top. */
  lit: Trace[];
  /** Key being dragged and where the pointer is, in key units. */
  drag: ({ from: KeyCode; over: KeyCode | null } & Point) | null;
}

/** Decorative wires from a key to what it acts as. The keys carry the same facts. */
export function Traces({ board, quiet, lit, drag }: Props) {
  const at = (code: KeyCode | null) => board.find((k) => k.code === code);
  const wire = (t: Trace, i: number) => {
    const a = at(t.from);
    const b = at(t.to);
    return a && b ? { id: `${t.from}-${t.to}`, off: t.off, points: route(a, b, i) } : null;
  };
  const wires = lit.map(wire).filter((w) => w !== null);
  const from = drag && at(drag.from);
  if (drag && from) {
    const over = at(drag.over);
    const center = { x: from.x + from.w / 2, y: from.y + from.h / 2 };
    wires.push({ id: 'drag', off: undefined, points: over ? route(from, over) : [center, drag] });
  }
  const viewBox = `0 0 ${BOARD_WIDTH} ${BOARD_HEIGHT}`;
  return (
    <>
      <svg className="traces" data-layer="back" viewBox={viewBox} aria-hidden>
        {quiet.map((t, i) => {
          const w = wire(t, i);
          return w && <path key={w.id} d={pathOf(w.points)} />;
        })}
      </svg>
      <svg className="traces" data-layer="front" viewBox={viewBox} aria-hidden>
        {wires.map(({ id, off, points }) => {
          const d = pathOf(points);
          const end = points.at(-1) as Point;
          return (
            <g
              key={id}
              className="trace"
              data-off={off || undefined}
              data-drag={id === 'drag' || undefined}
            >
              <path className="trace-halo" d={d} pathLength={1} />
              <path className="trace-line" d={d} pathLength={1} />
              <circle className="trace-end" cx={end.x} cy={end.y} r={0.1} />
            </g>
          );
        })}
      </svg>
    </>
  );
}
