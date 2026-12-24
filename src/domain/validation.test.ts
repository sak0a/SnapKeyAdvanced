import { describe, expect, it } from 'vitest';
import { defaultConfig, uniqueName, withoutProfile } from './config';
import type { AppRule, Config, Profile } from './types';
import { validateConfig } from './validation';

function check(change: (c: Config, p: Profile) => void) {
  const config = defaultConfig();
  change(config, config.profiles[0] as Profile);
  return validateConfig(config).map((e) => `${e.path} ${e.code}`);
}
const bind = (id: string, from: string, to: string, enabled = true) => ({ id, from, to, enabled });

describe('validateConfig', () => {
  it('accepts the default config', () => {
    expect(check(() => undefined)).toEqual([]);
  });

  it('accepts a swap and a disabled duplicate', () => {
    expect(
      check((_, p) => {
        p.bindings = [
          bind('1', 'KeyA', 'KeyB'),
          bind('2', 'KeyB', 'KeyA'),
          bind('3', 'KeyA', 'KeyC', false),
        ];
      }),
    ).toEqual([]);
  });

  it('rejects bad bindings', () => {
    expect(
      check((_, p) => {
        p.bindings = [
          bind('1', 'KeyA', 'KeyA'),
          bind('1', 'KeyA', 'KeyB'),
          bind('3', 'KeyC', 'Nope'),
        ];
      }),
    ).toEqual([
      '/profiles/0/bindings/0/to self_binding',
      '/profiles/0/bindings/1/id duplicate_id',
      '/profiles/0/bindings/1/from duplicate_binding',
      '/profiles/0/bindings/2/to unknown_key',
    ]);
  });

  it('rejects bad groups', () => {
    expect(
      check((_, p) => {
        const [h, v] = p.groups;
        if (!h || !v) return;
        h.keys = ['KeyA'];
        v.keys = ['KeyA', 'KeyW', 'KeyW'];
        v.color = 6;
        v.name = ' ';
      }),
    ).toEqual([
      '/profiles/0/groups/0/keys too_few_group_keys',
      '/profiles/0/groups/1/name invalid_name',
      '/profiles/0/groups/1/color invalid_color',
      '/profiles/0/groups/1/keys/0 key_in_multiple_groups',
      '/profiles/0/groups/1/keys/2 duplicate_group_key',
    ]);
  });

  it('rejects unknown and missing fields, versions and profiles', () => {
    expect(
      check((c) => {
        Object.assign(c, { extra: 1, schemaVersion: 3, activeProfileId: 'gone' });
        Reflect.deleteProperty(c.settings, 'theme');
      }),
    ).toEqual([
      '/extra unknown_field',
      '/schemaVersion unsupported_schema_version',
      '/settings/theme missing_field',
      '/activeProfileId active_profile_not_found',
    ]);
    expect(check((c) => void (c.profiles = []))).toContain('/profiles no_profiles');
    expect(validateConfig([])[0]?.code).toBe('invalid_value');
  });
});

const rule = (over: Partial<AppRule> = {}): AppRule => ({
  id: 'r1',
  exe: 'game.exe',
  action: 'profile',
  profileId: 'default',
  applyGroups: false,
  enabled: true,
  ...over,
});

describe('validateConfig app rules', () => {
  const withRules = (rules: AppRule[]) =>
    check((c) => {
      c.appRules = rules;
    });

  it('accepts a missing list, a profile rule and a block rule', () => {
    expect(check((c) => Reflect.deleteProperty(c, 'appRules'))).toEqual([]);
    expect(
      withRules([
        rule(),
        rule({ id: 'r2', exe: 'editor.exe', action: 'block', profileId: undefined }),
      ]),
    ).toEqual([]);
  });

  it('flags a bad exe, a duplicate enabled exe and a duplicate id', () => {
    expect(withRules([rule({ exe: 'C:/game.exe' })])).toContain('/appRules/0/exe invalid_exe');
    expect(withRules([rule({ exe: 'Game.EXE' })])).toContain('/appRules/0/exe invalid_exe');
    expect(withRules([rule({ id: 'a' }), rule({ id: 'b' })])).toContain(
      '/appRules/1/exe duplicate_exe',
    );
    expect(withRules([rule(), rule({ exe: 'editor.exe' })])).toContain(
      '/appRules/1/id duplicate_id',
    );
  });

  it('enforces the profile rules of each action', () => {
    expect(withRules([rule({ action: 'profile', profileId: undefined })])).toContain(
      '/appRules/0/profileId profile_required',
    );
    expect(withRules([rule({ action: 'block', profileId: 'default' })])).toContain(
      '/appRules/0/profileId profile_not_allowed',
    );
    expect(withRules([rule({ profileId: 'missing' })])).toContain(
      '/appRules/0/profileId profile_not_found',
    );
  });

  it('caps the number of rules', () => {
    const many = Array.from({ length: 65 }, (_, i) => rule({ id: `r${i}`, exe: `g${i}.exe` }));
    expect(withRules(many)).toContain('/appRules too_many_app_rules');
  });
});

describe('withoutProfile', () => {
  it('drops the profile, fixes the active id and removes its app rules', () => {
    const config = defaultConfig();
    config.profiles.push({ id: 'game', name: 'Game', bindings: [], groups: [] });
    config.appRules = [
      rule({ id: 'keep', exe: 'a.exe', profileId: 'default' }),
      rule({ id: 'gone', exe: 'b.exe', profileId: 'game', enabled: false }),
    ];
    config.activeProfileId = 'game';
    const next = withoutProfile(config, 'game');
    expect(next.profiles.map((p) => p.id)).toEqual(['default']);
    expect(next.activeProfileId).toBe('default');
    expect(next.appRules.map((r) => r.id)).toEqual(['keep']);
    expect(validateConfig(next)).toEqual([]);
  });
});

describe('uniqueName', () => {
  it('numbers duplicates and respects the length limit', () => {
    expect(uniqueName('A', ['B'])).toBe('A');
    expect(uniqueName('A', ['A', 'A 2'])).toBe('A 3');
    const long = 'x'.repeat(40);
    expect(uniqueName(long, [long])).toHaveLength(40);
  });
});
