import { useEffect, useMemo, useRef } from 'react';
import { keyName, type BoardLayout } from '../domain/keyboard';
import type { KeyCode, Profile } from '../domain/types';
import { motionReduced } from '../motion/motion';
import type { HistoryRow } from '../state/testSession';

/** What the trace shows at once. */
const SPAN_MS = 4000;
const LANES = 5;
/** A pause with nothing held is drawn no longer than this. */
const PAUSE_MS = 500;
/** Far beyond the right edge: the end of a key that is still held. */
const OPEN = 1e7;

interface Pulse {
  start: number;
  end: number;
  /** Whether its output was active during this part. */
  active: boolean;
}

interface Lane {
  code: KeyCode;
  pulses: Pulse[];
  last: number;
}

/** Turns the history into one lane per key, on a time axis without long pauses. */
function read(history: HistoryRow[], profile: Profile) {
  const lanes = new Map<KeyCode, Lane>();
  const held = new Map<KeyCode, Pulse>();
  const output = new Set<KeyCode>();
  let t = 0;
  let before: number | null = null;
  for (const row of history.toReversed()) {
    const gap = before === null ? 0 : row.tMs - before;
    t += held.size > 0 ? gap : Math.min(gap, PAUSE_MS);
    before = row.tMs;
    let lane = lanes.get(row.code);
    if (!lane) lanes.set(row.code, (lane = { code: row.code, pulses: [], last: t }));
    lane.last = t;
    if (row.down) {
      const pulse = { start: t, end: OPEN, active: false };
      lane.pulses.push(pulse);
      held.set(row.code, pulse);
    } else {
      const pulse = held.get(row.code);
      if (pulse) pulse.end = t;
      held.delete(row.code);
    }
    for (const o of row.outputs) {
      if (o.down) output.add(o.code);
      else output.delete(o.code);
    }
    // A key that wins or loses while it is held starts a new part.
    for (const [code, pulse] of held) {
      const sends = profile.bindings.find((b) => b.enabled && b.from === code)?.to ?? code;
      const active = output.has(sends);
      if (active === pulse.active) continue;
      if (pulse.start === t) pulse.active = active;
      else {
        pulse.end = t;
        const next = { start: t, end: OPEN, active };
        lanes.get(code)?.pulses.push(next);
        held.set(code, next);
      }
    }
  }
  const recent = [...lanes.values()].sort((a, b) => b.last - a.last).slice(0, LANES);
  return {
    lanes: [...lanes.values()].filter((l) => recent.includes(l)),
    end: t,
    at: before,
    held: held.size > 0,
  };
}

/** Square wave of a lane: up while the key is held. */
function wave(pulses: Pulse[]): string {
  let d = `M-${OPEN} 1`;
  pulses.forEach((p, i) => {
    if (pulses[i - 1]?.end !== p.start) d += `H${p.start}V0`;
    d += `H${p.end}`;
    if (pulses[i + 1]?.start !== p.end) d += 'V1';
  });
  return `${d}H${OPEN}`;
}

interface Props {
  history: HistoryRow[];
  profile: Profile;
  layout: BoardLayout;
}

/**
 * The history as a logic trace: one lane per key, up while it is held, filled while its output
 * is active. Decorative; the list view has the same events as text.
 */
export function Signal({ history, profile, layout }: Props) {
  const { lanes, end, at, held } = useMemo(() => read(history, profile), [history, profile]);
  const root = useRef<HTMLDivElement>(null);

  // Runs while something is held and for a moment after, then stands still.
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      const past = at === null ? 0 : Math.max(0, performance.now() - at);
      const now = end + (held ? past : Math.min(past, PAUSE_MS));
      root.current?.querySelectorAll('.signal-time').forEach((g) => {
        g.setAttribute('transform', `translate(${SPAN_MS - now} 0)`);
      });
      if (!motionReduced() && (held || past < PAUSE_MS)) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [lanes, end, at, held]);

  return (
    <div ref={root} className="signal" aria-hidden>
      {Array.from({ length: LANES }, (_, i) => {
        const lane = lanes[i];
        return (
          <div key={lane?.code ?? i} className="lane" data-idle={!lane || undefined}>
            <span className="lane-key">{lane && keyName(lane.code, layout)}</span>
            <svg viewBox={`0 0 ${SPAN_MS} 1`} preserveAspectRatio="none">
              <g className="signal-time">
                {lane?.pulses.map((p) => (
                  <g key={p.start}>
                    {p.active ? (
                      <rect
                        className="lane-active"
                        x={p.start}
                        width={p.end - p.start}
                        height={1}
                      />
                    ) : (
                      <path
                        className="lane-mute"
                        d={`M${p.start} .5H${Math.min(p.end, end + 1e5)}`}
                      />
                    )}
                  </g>
                ))}
                <path className="lane-wave" d={wave(lane?.pulses ?? [])} />
              </g>
            </svg>
          </div>
        );
      })}
    </div>
  );
}
