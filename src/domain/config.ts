import type { Config, KeyCode, KeyGroup, Profile } from './types';

export function defaultConfig(): Config {
  return {
    schemaVersion: 4,
    activeProfileId: 'default',
    settings: {
      theme: 'system',
      layout: 'qwerty',
      closeToTray: true,
      startMinimized: false,
      reducedMotion: 'system',
      diagnosticsEnabled: false,
    },
    profiles: [
      {
        id: 'default',
        name: 'Default',
        bindings: [],
        groups: [
          {
            id: 'horizontal',
            name: 'Horizontal',
            keys: ['KeyA', 'KeyD'],
            resolution: 'lastInput',
            color: 0,
          },
          {
            id: 'vertical',
            name: 'Vertical',
            keys: ['KeyW', 'KeyS'],
            resolution: 'lastInput',
            color: 1,
          },
        ],
      },
    ],
  };
}

export function activeProfile(config: Config): Profile {
  const p = config.profiles.find((x) => x.id === config.activeProfileId) ?? config.profiles[0];
  if (!p) throw new Error('Config has no profiles');
  return p;
}

/** Copy of the config with the active profile replaced. */
export function withActiveProfile(config: Config, change: (p: Profile) => Profile): Config {
  return {
    ...config,
    profiles: config.profiles.map((p) => (p.id === config.activeProfileId ? change(p) : p)),
  };
}

let counter = 0;
export function newId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}`;
}

/** Turn "Name" into a name not yet used in `taken` ("Name 2", "Name 3", ...). */
export function uniqueName(base: string, taken: string[]): string {
  let name = base.slice(0, 40).trim();
  for (let i = 2; taken.includes(name); i++) {
    const suffix = ` ${i}`;
    name = base.slice(0, 40 - suffix.length).trim() + suffix;
  }
  return name;
}

export function groupOf(groups: KeyGroup[], code: KeyCode): { group: KeyGroup; n: number } | null {
  const i = groups.findIndex((g) => g.keys.includes(code));
  const group = groups[i];
  return group ? { group, n: i + 1 } : null;
}

export const RESOLUTIONS = {
  lastInput: {
    label: 'Last input',
    hint: 'The most recently pressed key wins. Releasing it restores the one still held.',
  },
  firstInput: { label: 'First input', hint: 'The key held longest stays active.' },
  neutral: { label: 'Neutral', hint: 'While two or more are held, none is active.' },
} as const;
