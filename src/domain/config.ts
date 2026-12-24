import type { Config, KeyCode, KeyGroup, Profile } from './types';

export function defaultConfig(): Config {
  return {
    schemaVersion: 4,
    activeProfileId: 'default',
    settings: {
      theme: 'system',
      layout: 'auto',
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
    appRules: [],
  };
}

/**
 * Copy of the config with profile `id` removed. The active profile falls back to the first that
 * remains, and any app rule that referenced the profile (enabled or not) is dropped so the config
 * stays valid.
 */
export function withoutProfile(config: Config, id: string): Config {
  const profiles = config.profiles.filter((p) => p.id !== id);
  const activeProfileId =
    config.activeProfileId === id ? (profiles[0]?.id ?? '') : config.activeProfileId;
  return {
    ...config,
    profiles,
    activeProfileId,
    appRules: config.appRules.filter((r) => r.profileId !== id),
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
    label: 'Last pressed',
    hint: 'The key you pressed last wins. Let go of it and the one still held is back.',
  },
  firstInput: { label: 'First pressed', hint: 'The key held longest keeps winning.' },
  neutral: { label: 'Neither', hint: 'While two or more are held, none of them comes out.' },
} as const;
