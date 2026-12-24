import { createStore, type StoreApi } from 'zustand';
import { errorMessage, type Backend } from '../backend/types';
import { buildScenario } from '../domain/scenarios';
import type {
  Conflict,
  KeyCode,
  KeyOutput,
  KeyState,
  Profile,
  SimStep,
  SynthEvent,
} from '../domain/types';

/** In-memory ring buffer size. Nothing in this module is ever written to disk. */
export const INPUT_HISTORY_LIMIT = 200;

export type InputSource = 'keyboard' | 'board' | 'scenario';

export interface HistoryRow {
  n: number;
  /** On one clock for all sources, so rows can be compared. */
  tMs: number;
  code: KeyCode;
  down: boolean;
  source: InputSource;
  outputs: KeyOutput[];
  conflicts: Conflict[];
}

export interface TestState {
  mode: 'idle' | 'capturing' | 'playing';
  /** Input keys currently held, in press order, before bindings. */
  held: KeyCode[];
  latched: KeyCode[];
  /** Simulator state after the last input. */
  result: KeyState & { conflicts: Conflict[] };
  /** Newest first. */
  history: HistoryRow[];
  total: number;
  /** Profile being simulated; differs from the active one while a sample is playing. */
  profile: Profile;
  isSample: boolean;
  scenarioId: string | null;
  error: string | null;
}

export interface TestSession {
  store: StoreApi<TestState>;
  setProfile(profile: Profile): void;
  startCapture(): void;
  /** Stops capture or playback and releases every key. */
  stop(): void;
  press(code: KeyCode, source: InputSource): void;
  release(code: KeyCode): void;
  toggleLatch(code: KeyCode): void;
  play(scenarioId: string): Promise<void>;
  clear(): void;
  dispose(): void;
}

const IDLE: TestState['result'] = {
  physicalDown: [],
  logicalDown: [],
  suppressed: [],
  conflicts: [],
};

export function createTestSession(backend: Backend, profile: Profile): TestSession {
  /** Press events of the held keys. Replaying them reproduces the whole simulator state. */
  let heldEvents: (SynthEvent & { source: InputSource })[] = [];
  let queue = Promise.resolve();
  /** Bumped on every reset so late simulator replies are dropped. */
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active = profile;

  const store = createStore<TestState>()(() => ({
    mode: 'idle',
    held: [],
    latched: [],
    result: IDLE,
    history: [],
    total: 0,
    profile,
    isSample: false,
    scenarioId: null,
    error: null,
  }));
  const { getState, setState } = store;

  const openedAt = performance.now();
  const now = () => Math.round(performance.now() - openedAt);

  const record = (step: SimStep, source: InputSource, base: number) =>
    setState((s) => ({
      result: {
        physicalDown: step.physicalDown,
        logicalDown: step.logicalDown,
        suppressed: step.suppressed,
        conflicts: step.conflicts,
      },
      total: s.total + 1,
      history: [
        {
          n: s.total + 1,
          tMs: Math.round(base + step.input.tMs),
          code: step.input.code,
          down: step.input.down,
          source,
          outputs: step.outputs,
          conflicts: step.conflicts,
        },
        ...s.history,
      ].slice(0, INPUT_HISTORY_LIMIT),
    }));

  /** Simulate one input on top of the keys held before it, strictly in order. */
  const feed = (event: SynthEvent, before: SynthEvent[], source: InputSource) => {
    const run = generation;
    const events = [...before, event].map(({ code, down, tMs }) => ({ code, down, tMs }));
    const current = getState().profile;
    queue = queue.then(async () => {
      if (run !== generation) return;
      try {
        const step = (await backend.simulate(current, events)).steps.at(-1);
        if (run === generation && step) record(step, source, openedAt);
      } catch (e) {
        if (run === generation) setState({ error: errorMessage(e) });
      }
    });
  };

  const releaseAll = () => {
    generation += 1;
    clearTimeout(timer);
    heldEvents = [];
    setState({
      mode: 'idle',
      held: [],
      latched: [],
      result: IDLE,
      profile: active,
      isSample: false,
      scenarioId: null,
    });
  };

  const session: TestSession = {
    store,
    setProfile(next) {
      if (next === active) return;
      active = next;
      releaseAll();
    },
    startCapture() {
      releaseAll();
      setState({ mode: 'capturing', error: null });
    },
    stop: releaseAll,
    press(code, source) {
      if (getState().mode === 'playing') releaseAll();
      if (heldEvents.some((e) => e.code === code)) return;
      const event = { code, down: true, tMs: now(), source };
      feed(event, heldEvents, source);
      heldEvents = [...heldEvents, event];
      setState({ held: heldEvents.map((e) => e.code), error: null });
    },
    release(code) {
      const pressed = heldEvents.find((e) => e.code === code);
      if (!pressed) return;
      feed({ code, down: false, tMs: now() }, heldEvents, pressed.source);
      heldEvents = heldEvents.filter((e) => e !== pressed);
      setState((s) => ({
        held: heldEvents.map((e) => e.code),
        latched: s.latched.filter((k) => k !== code),
      }));
    },
    toggleLatch(code) {
      if (getState().latched.includes(code)) return session.release(code);
      session.press(code, 'board');
      setState((s) => ({ latched: [...s.latched, code] }));
    },
    async play(scenarioId) {
      releaseAll();
      const run = generation;
      const { profile: used, isSample, events } = buildScenario(scenarioId, active);
      setState({ mode: 'playing', profile: used, isSample, scenarioId, error: null });
      try {
        const { steps } = await backend.simulate(used, events);
        if (run !== generation) return;
        const base = performance.now();
        const playStep = (i: number) => {
          const step = steps[i];
          if (!step) return releaseAll();
          const { code, down } = step.input;
          setState((s) => ({
            held: down ? [...s.held, code] : s.held.filter((k) => k !== code),
          }));
          record(step, 'scenario', base);
          const next = steps[i + 1];
          timer = setTimeout(() => playStep(i + 1), next ? next.input.tMs - step.input.tMs : 400);
        };
        playStep(0);
      } catch (e) {
        if (run !== generation) return;
        releaseAll();
        setState({ error: errorMessage(e) });
      }
    },
    clear() {
      setState({ history: [], total: 0, error: null });
    },
    dispose() {
      releaseAll();
      session.clear();
    },
  };
  return session;
}
