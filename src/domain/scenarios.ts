import type { KeyCode, Profile, SynthEvent } from './types';

/** Scripted event sequences for the test bench. They only ever reach the simulator. */
export interface Scenario {
  id: string;
  name: string;
  description: string;
}

export const SCENARIOS: Scenario[] = [
  {
    id: 'overlap',
    name: 'Opposing keys overlap',
    description: 'Hold one key of a group, tap the opposing one, then let go.',
  },
  {
    id: 'alternate',
    name: 'Rapid alternation',
    description: 'Switch quickly between two keys of a group with short overlaps.',
  },
  {
    id: 'swap',
    name: 'Swap binding',
    description: 'Press two keys that are mapped to each other.',
  },
];

export interface ScenarioRun {
  profile: Profile;
  /** True when the active profile has no fitting group or swap and a sample was used. */
  isSample: boolean;
  events: SynthEvent[];
}

const SAMPLE: Profile = {
  id: 'sample',
  name: 'Sample',
  bindings: [
    { id: 'q-e', from: 'KeyQ', to: 'KeyE', enabled: true },
    { id: 'e-q', from: 'KeyE', to: 'KeyQ', enabled: true },
  ],
  groups: [
    {
      id: 'sample-group',
      name: 'Sample group',
      keys: ['KeyA', 'KeyD'],
      resolution: 'lastInput',
      color: 0,
    },
  ],
};

/** The input key that ends up as `target` once enabled bindings are applied. */
function inputFor(profile: Profile, target: KeyCode): KeyCode | null {
  const enabled = profile.bindings.filter((b) => b.enabled);
  const source = enabled.find((b) => b.to === target);
  if (source) return source.from;
  return enabled.some((b) => b.from === target) ? null : target;
}

function groupPair(profile: Profile): [KeyCode, KeyCode] | null {
  for (const g of profile.groups) {
    const [a, b] = g.keys.map((k) => inputFor(profile, k)).filter((k) => k !== null);
    if (a && b) return [a, b];
  }
  return null;
}

function swapPair(profile: Profile): [KeyCode, KeyCode] | null {
  const enabled = profile.bindings.filter((b) => b.enabled);
  const b = enabled.find((x) => enabled.some((y) => y.from === x.to && y.to === x.from));
  return b ? [b.from, b.to] : null;
}

export function buildScenario(id: string, active: Profile): ScenarioRun {
  const find = id === 'swap' ? swapPair : groupPair;
  const own = find(active);
  const profile = own ? active : SAMPLE;
  const [a, b] = own ?? (find(SAMPLE) as [KeyCode, KeyCode]);
  const press = (code: KeyCode, from: number, to: number): SynthEvent[] => [
    { code, down: true, tMs: from },
    { code, down: false, tMs: to },
  ];

  let events: SynthEvent[];
  if (id === 'overlap') events = [...press(a, 0, 900), ...press(b, 300, 600)];
  else if (id === 'alternate')
    events = Array.from({ length: 8 }, (_, i) =>
      press(i % 2 ? b : a, i * 120, i * 120 + 160),
    ).flat();
  else
    events = [
      ...press(a, 0, 250),
      ...press(b, 400, 650),
      ...press(a, 800, 1200),
      ...press(b, 950, 1100),
    ];
  return { profile, isSample: !own, events: events.sort((x, y) => x.tMs - y.tMs) };
}
