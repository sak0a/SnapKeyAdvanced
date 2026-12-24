import { describe, expect, it } from 'vitest';
import { activeProfile, defaultConfig, engineHasEffect } from './config';
import type { AppRule, Config } from './types';

/** Default config: one empty active profile ("default"), two groups, no app rules. */
function base(): Config {
  return defaultConfig();
}

const rule = (over: Partial<AppRule>): AppRule => ({
  id: 'r',
  exe: 'game.exe',
  action: 'profile',
  profileId: 'default',
  applyGroups: false,
  enabled: true,
  ...over,
});

describe('engineHasEffect', () => {
  it('is false when nothing is enabled anywhere', () => {
    expect(engineHasEffect(base())).toBe(false);
  });

  it('is true when the active profile has an enabled binding', () => {
    const config = base();
    activeProfile(config).bindings = [{ id: 'b', from: 'CapsLock', to: 'Escape', enabled: true }];
    expect(engineHasEffect(config)).toBe(true);
  });

  it('is false when the active profile only has a disabled binding', () => {
    const config = base();
    activeProfile(config).bindings = [{ id: 'b', from: 'CapsLock', to: 'Escape', enabled: false }];
    expect(engineHasEffect(config)).toBe(false);
  });

  it('is true for an empty active profile plus an enabled profile rule that remaps', () => {
    const config = base();
    config.profiles.push({
      id: 'game',
      name: 'Game',
      bindings: [{ id: 'g', from: 'KeyG', to: 'KeyH', enabled: true }],
      groups: [],
    });
    config.appRules = [rule({ profileId: 'game' })];
    expect(engineHasEffect(config)).toBe(true);
  });

  it('counts a groups-only profile only when the rule applies its groups', () => {
    const config = base();
    config.profiles.push({
      id: 'socd',
      name: 'SOCD',
      bindings: [],
      groups: [{ id: 'h', name: 'H', keys: ['KeyA', 'KeyD'], resolution: 'lastInput', color: 0 }],
    });
    // Groups-only profile, but the rule does not apply groups: nothing happens.
    config.appRules = [rule({ profileId: 'socd', applyGroups: false })];
    expect(engineHasEffect(config)).toBe(false);
    // The same profile with applyGroups makes the engine startable.
    config.appRules = [rule({ profileId: 'socd', applyGroups: true })];
    expect(engineHasEffect(config)).toBe(true);
  });

  it('ignores block rules and disabled rules', () => {
    const config = base();
    config.profiles.push({
      id: 'game',
      name: 'Game',
      bindings: [{ id: 'g', from: 'KeyG', to: 'KeyH', enabled: true }],
      groups: [],
    });
    config.appRules = [
      { id: 'blk', exe: 'cs2.exe', action: 'block', applyGroups: false, enabled: true },
      rule({ id: 'off', profileId: 'game', enabled: false }),
    ];
    expect(engineHasEffect(config)).toBe(false);
  });
});
