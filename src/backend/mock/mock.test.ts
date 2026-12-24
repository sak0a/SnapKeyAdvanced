import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../../domain/config';
import { buildScenario, SCENARIOS } from '../../domain/scenarios';
import type { Profile, Resolution, SynthEvent } from '../../domain/types';
import { validateConfig } from '../../domain/validation';
import { parseConfigText } from './import';
import { simulate } from './simulate';

const legacy = readFileSync('legacy/config.json', 'utf8');

/** "+A -A" → press and release KeyA. */
const events = (script: string): SynthEvent[] =>
  script.split(' ').map((s, i) => ({ code: `Key${s[1]}`, down: s[0] === '+', tMs: i * 10 }));

function profile(resolution: Resolution, swap = false): Profile {
  return {
    id: 'p',
    name: 'P',
    bindings: swap
      ? [
          { id: '1', from: 'KeyA', to: 'KeyB', enabled: true },
          { id: '2', from: 'KeyB', to: 'KeyA', enabled: true },
        ]
      : [],
    groups: [{ id: 'g', name: 'G', keys: ['KeyA', 'KeyD'], resolution, color: 0 }],
  };
}
const logical = (p: Profile, script: string) =>
  simulate(p, events(script)).steps.map((s) => s.logicalDown.map((k) => k.slice(3)).join(''));

describe('mock simulator', () => {
  it('resolves last input and restores the key still held', () => {
    expect(logical(profile('lastInput'), '+A +D -D -A')).toEqual(['A', 'D', 'A', '']);
  });
  it('resolves first input', () => {
    expect(logical(profile('firstInput'), '+A +D -A -D')).toEqual(['A', 'A', 'D', '']);
  });
  it('resolves neutral', () => {
    const { steps } = simulate(profile('neutral'), events('+A +D -D'));
    expect(steps.map((s) => s.logicalDown)).toEqual([['KeyA'], [], ['KeyA']]);
    expect(steps[1]?.conflicts).toEqual([{ groupId: 'g', keys: ['KeyA', 'KeyD'], winner: null }]);
  });
  it('maps in a single pass and before groups', () => {
    expect(logical(profile('lastInput', true), '+A -A +B +D')).toEqual(['B', '', 'A', 'D']);
  });
  it('treats repeats and stray releases as no-ops', () => {
    const { steps } = simulate(profile('lastInput'), events('+A +A -D'));
    expect(steps.slice(1).map((s) => s.outputs)).toEqual([[], []]);
  });
  it('rejects more than 2000 events', () => {
    expect(() => simulate(profile('neutral'), Array(2001).fill(events('+A')[0]))).toThrow();
  });
});

describe('scenarios', () => {
  it.each(SCENARIOS.map((s) => s.id))('%s releases every key', (id) => {
    const { profile: p, events: list } = buildScenario(id, defaultConfig().profiles[0] as Profile);
    const result = simulate(p, list);
    expect(result.final.physicalDown).toEqual([]);
    expect(result.steps.length).toBeGreaterThan(3);
  });
  it('uses the own profile when it fits and a sample otherwise', () => {
    expect(buildScenario('swap', profile('lastInput', true)).isSample).toBe(false);
    expect(buildScenario('swap', profile('lastInput')).isSample).toBe(true);
    expect(buildScenario('overlap', profile('lastInput')).isSample).toBe(false);
  });
});

describe('mock import', () => {
  it('migrates the legacy fixture', () => {
    const result = parseConfigText(legacy, 'qwerty');
    if (!result.ok) throw new Error('expected success');
    expect(result.migration?.fromVersion).toBe('3.0.0');
    expect(result.migration?.dropped.join()).toContain('max_delay_ns');
    expect(result.config.profiles[0]?.groups.map((g) => g.keys)).toEqual([
      ['KeyA', 'KeyD'],
      ['KeyS', 'KeyW'],
    ]);
    expect(validateConfig(result.config)).toEqual([]);
  });
  it('reads legacy codes by layout', () => {
    const result = parseConfigText('{"groups":[{"name":"x","keys":[81,68]}]}', 'azerty');
    expect(result.ok && result.config.profiles[0]?.groups[0]?.keys).toEqual(['KeyA', 'KeyD']);
  });
  it('reports broken and unrelated JSON', () => {
    expect(parseConfigText('{', 'qwerty')).toMatchObject({ errors: [{ code: 'invalid_json' }] });
    expect(parseConfigText('{"a":1}', 'qwerty')).toMatchObject({
      errors: [{ code: 'unrecognized_format' }],
    });
  });
});
