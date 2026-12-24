/**
 * DEV/TEST ONLY. Simplified port of the config import and v3 migration in
 * crates/snapkey-core. The desktop app always uses the Rust implementation.
 */
import { defaultConfig } from '../../domain/config';
import type { ImportResult, KeyCode, KeyGroup, Layout } from '../../domain/types';
import { validateConfig } from '../../domain/validation';

const US_VK: Record<number, KeyCode> = {
  16: 'ShiftLeft',
  17: 'ControlLeft',
  18: 'AltLeft',
  32: 'Space',
  37: 'ArrowLeft',
  38: 'ArrowUp',
  39: 'ArrowRight',
  40: 'ArrowDown',
};
for (let i = 0; i < 26; i++) US_VK[65 + i] = `Key${String.fromCharCode(65 + i)}`;
for (let i = 0; i < 10; i++) US_VK[48 + i] = `Digit${i}`;

const LAYOUT_VK: Record<Layout, Record<number, KeyCode>> = {
  qwerty: {},
  qwertz: { 0x59: 'KeyZ', 0x5a: 'KeyY' },
  azerty: { 0x41: 'KeyQ', 0x51: 'KeyA', 0x57: 'KeyZ', 0x5a: 'KeyW', 0x4d: 'Semicolon' },
};

const fail = (code: string, message: string): ImportResult => ({
  ok: false,
  errors: [{ path: '', code, message }],
});

export function parseConfigText(text: string, layout: Layout): ImportResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return fail('invalid_json', `Invalid JSON: ${(e as Error).message}`);
  }
  if (typeof value !== 'object' || value === null)
    return fail('unrecognized_format', 'Not a SnapKey Advanced configuration');
  const doc = value as Record<string, unknown>;
  if (!('schemaVersion' in doc) && !('profiles' in doc)) {
    if ('groups' in doc || 'keymap' in doc || 'settings' in doc) return migrate(doc, layout);
    return fail('unrecognized_format', 'Not a SnapKey Advanced configuration');
  }
  const errors = validateConfig(value);
  if (errors.length > 0) return { ok: false, errors };
  // The Rust core always writes appRules; mirror that for a v4 file that predates them.
  const config = { ...(doc as Record<string, unknown>) };
  if (!Array.isArray(config.appRules)) config.appRules = [];
  return { ok: true, config: config as never, migration: null };
}

function migrate(doc: Record<string, unknown>, layout: Layout): ImportResult {
  const notes: string[] = [];
  const dropped: string[] = [];
  const settings = (doc.settings ?? {}) as Record<string, unknown>;
  for (const [key, value] of Object.entries(settings)) {
    if (key === 'version') continue;
    if (key.endsWith('_delay_ns'))
      dropped.push(
        `settings.${key} = ${value}: randomized delays are intentionally not carried over`,
      );
    else if (key === 'use_keyboard')
      dropped.push(`settings.${key} = ${value}: the v3 input modes no longer exist`);
    else dropped.push(`Unknown setting "${key}"`);
  }

  const used = new Set<KeyCode>();
  const groups: KeyGroup[] = [];
  ((doc.groups ?? []) as { name?: string; keys?: number[] }[]).forEach((g, i) => {
    const label = `groups[${i}]`;
    const keys: KeyCode[] = [];
    for (const vk of g.keys ?? []) {
      const code = LAYOUT_VK[layout][vk] ?? US_VK[vk];
      if (!code) dropped.push(`${label}: unsupported key code ${vk}`);
      else if (used.has(code)) dropped.push(`${label}: ${code} already belongs to another group`);
      else {
        used.add(code);
        keys.push(code);
      }
    }
    if (keys.length < 2) dropped.push(`${label}: fewer than 2 usable keys remain`);
    else
      groups.push({
        id: `group-${i + 1}`,
        name: g.name?.trim().slice(0, 40) || `Group ${i + 1}`,
        keys,
        resolution: 'lastInput',
        color: groups.length % 6,
      });
  });
  notes.push(
    `Imported ${groups.length} key group(s) with last-input resolution, reading key codes as ${layout.toUpperCase()}`,
    'Key groups run in the Test bench, and on your real keyboard only in the apps you allow in App rules',
  );
  if ('keymap' in doc)
    dropped.push('keymap: key labels now come from the selected keyboard layout');

  const config = defaultConfig();
  for (const p of config.profiles) p.groups = groups;
  return {
    ok: true,
    config,
    migration: { fromVersion: String(settings.version ?? 'unknown'), notes, dropped },
  };
}
