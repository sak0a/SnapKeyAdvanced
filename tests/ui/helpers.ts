import { expect, type Locator, type Page } from '@playwright/test';
import { defaultConfig } from '../../src/domain/config';
import { US_ENGLISH } from '../../src/backend/mock/layouts';
import type { Config, DetectedLayout, MigrationReport } from '../../src/domain/types';

export const VIEWS = [
  'Bindings',
  'Groups',
  'Test bench',
  'Profiles',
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
  return config;
}

interface OpenOptions {
  detected?: DetectedLayout | null;
  migration?: MigrationReport;
  hash?: string;
}

export async function open(page: Page, seed?: Config, options: OpenOptions = {}): Promise<void> {
  const { detected = US_ENGLISH, migration, hash = '' } = options;
  await page.addInitScript(
    (init) => {
      window.__snapkeySeed = init.seed;
      window.__snapkeyLayout = init.detected;
      window.__snapkeyMigration = init.migration;
    },
    { seed, detected, migration },
  );
  await page.goto(`/${hash}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

export async function goTo(page: Page, view: (typeof VIEWS)[number]): Promise<void> {
  await page.getByRole('navigation').getByRole('button', { name: view }).click();
  await expect(page.getByRole('heading', { level: 1, name: view })).toBeVisible();
}

export const bindingRows = (page: Page): Locator =>
  page.getByRole('list', { name: 'Bindings' }).getByRole('listitem');

export const key = (page: Page, code: string): Locator => page.locator(`[data-code="${code}"]`);
