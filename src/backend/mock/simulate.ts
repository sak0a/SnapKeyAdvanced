/**
 * DEV/TEST ONLY. Port of crates/snapkey-core/src/sim.rs for running the UI in a plain
 * browser. The desktop app always uses the Rust simulator.
 */
import {
  LIMITS,
  type Conflict,
  type KeyCode,
  type KeyState,
  type Profile,
  type SimStep,
  type SimulationResult,
  type SynthEvent,
} from '../../domain/types';

interface Held {
  input: KeyCode;
  mapped: KeyCode;
}

export function simulate(profile: Profile, events: SynthEvent[]): SimulationResult {
  if (events.length > LIMITS.simEvents)
    throw { code: 'too_many_events', message: `At most ${LIMITS.simEvents} events are allowed` };

  const map = new Map(profile.bindings.filter((b) => b.enabled).map((b) => [b.from, b.to]));
  const held: Held[] = [];
  let state: KeyState = { physicalDown: [], logicalDown: [], suppressed: [] };

  const steps = events.map((input, index): SimStep => {
    const at = held.findIndex((h) => h.input === input.code);
    if (input.down && at < 0)
      held.push({ input: input.code, mapped: map.get(input.code) ?? input.code });
    else if (!input.down && at >= 0) held.splice(at, 1);

    const before = state.logicalDown;
    const resolved = resolve(profile, held);
    state = resolved.state;
    const after = state.logicalDown;
    return {
      index,
      input,
      ...state,
      outputs: [
        ...before.filter((k) => !after.includes(k)).map((code) => ({ code, down: false })),
        ...after.filter((k) => !before.includes(k)).map((code) => ({ code, down: true })),
      ],
      conflicts: resolved.conflicts,
    };
  });
  return { steps, final: state };
}

function resolve(profile: Profile, held: Held[]): { state: KeyState; conflicts: Conflict[] } {
  const physicalDown = [...new Set(held.map((h) => h.mapped))];
  const lost = new Set<KeyCode>();
  const conflicts: Conflict[] = [];
  for (const group of profile.groups) {
    const keys = physicalDown.filter((k) => group.keys.includes(k));
    if (keys.length < 2) continue;
    const winner =
      group.resolution === 'neutral'
        ? null
        : group.resolution === 'firstInput'
          ? (keys[0] ?? null)
          : (held.findLast((h) => group.keys.includes(h.mapped))?.mapped ?? null);
    for (const k of keys) if (k !== winner) lost.add(k);
    conflicts.push({ groupId: group.id, keys, winner });
  }
  return {
    state: {
      physicalDown,
      logicalDown: physicalDown.filter((k) => !lost.has(k)),
      suppressed: physicalDown.filter((k) => lost.has(k)),
    },
    conflicts,
  };
}
