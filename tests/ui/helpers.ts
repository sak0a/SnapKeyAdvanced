import { expect, type Locator, type Page } from '@playwright/test';
import { defaultConfig } from '../../src/domain/config';
import { US_ENGLISH } from '../../src/backend/mock/layouts';
import type { Config, DetectedLayout, MigrationReport } from '../../src/domain/types';

export const VIEWS = [
  'Remap keys',
  'Key groups',
  'Test bench',
  'Profiles',
  'App rules',
  'Remapping',
  'Settings',
  'About',
] as const;

/** A lived-in config, so checks and screenshots cover more than empty states. */
export function sampleConfig(): Config {
  const config = defaultConfig();
  const [profile] = config.profiles;
  if (!profile) throw new Error('no profile');
  profile.bindings = [
    { id: 'caps', from: 'CapsLock', to: 'Escape', enabled: true },
    { id: 'j', from: 'KeyJ', to: 'ArrowLeft', enabled: true },
    { id: 'l', from: 'KeyL', to: 'ArrowRight', enabled: true },
    { id: 'ins', from: 'Insert', to: 'ShiftRight', enabled: false },
  ];
  profile.groups.push({
    id: 'numbers',
    name: 'Quick slots',
    keys: ['Digit1', 'Digit2', 'Digit3'],
    resolution: 'neutral',
    color: 2,
  });
  config.profiles.push(
    { id: 'writing', name: 'Writing', bindings: [], groups: [] },
    {
      id: 'left-hand',
      name: 'Left hand only',
      bindings: [{ id: 'x', from: 'KeyG', to: 'KeyH', enabled: true }],
      groups: [],
    },
  );
  config.appRules = [
    {
      id: 'rule-game',
      exe: 'game.exe',
      action: 'profile',
      profileId: 'left-hand',
      applyGroups: true,
      enabled: true,
    },
    {
      id: 'rule-doc',
      exe: 'notepad.exe',
      action: 'profile',
      profileId: 'writing',
      applyGroups: false,
      enabled: false,
    },
    { id: 'rule-cs2', exe: 'cs2.exe', action: 'block', applyGroups: false, enabled: true },
  ];
  return config;
}

interface OpenOptions {
  detected?: DetectedLayout | null;
  migration?: MigrationReport;
  /** `''` is the first window after the config was created. */
  hash?: string;
  /** With our own window controls, as in the desktop app. */
  frame?: boolean;
}

export async function open(page: Page, seed?: Config, options: OpenOptions = {}): Promise<void> {
  const { detected = US_ENGLISH, migration, hash = '#bindings', frame } = options;
  await page.addInitScript(
    (init) => {
      window.__snapkeySeed = init.seed;
      window.__snapkeyLayout = init.detected;
      window.__snapkeyMigration = init.migration;
      window.__snapkeyFrame = init.frame;
    },
    { seed, detected, migration, frame },
  );
  await page.goto(`/${hash}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

export async function goTo(page: Page, view: (typeof VIEWS)[number]): Promise<void> {
  await page.getByRole('navigation').getByRole('button', { name: view }).click();
  await expect(page.getByRole('heading', { level: 1, name: view })).toBeVisible();
}

export const bindingRows = (page: Page): Locator =>
  page.getByRole('list', { name: 'Remaps' }).getByRole('listitem');

export const key = (page: Page, code: string): Locator => page.locator(`[data-code="${code}"]`);
