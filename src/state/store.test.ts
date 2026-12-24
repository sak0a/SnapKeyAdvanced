import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockBackend, type MockBackend } from '../backend/mock';
import { US_ENGLISH } from '../backend/mock/layouts';
import { withActiveProfile } from '../domain/config';
import type { Config } from '../domain/types';
import { createAppStore, HISTORY_LIMIT, type AppStore } from './store';

let backend: MockBackend;
let store: AppStore;
const s = () => store.getState();

const addBinding =
  (from: string, to: string) =>
  (c: Config): Config =>
    withActiveProfile(c, (p) => ({
      ...p,
      bindings: [
        ...p.bindings,
        { id: `${from}-${to}-${p.bindings.length}`, from, to, enabled: true },
      ],
    }));
const rename = (name: string) => (c: Config) => withActiveProfile(c, (p) => ({ ...p, name }));

beforeEach(async () => {
  vi.useFakeTimers();
  backend = createMockBackend();
  store = createAppStore(backend);
  await s().init();
});
afterEach(() => vi.useRealTimers());

describe('mutate', () => {
  it('rejects invalid changes without touching state or history', () => {
    const before = s().config;
    const result = s().mutate('bad', addBinding('KeyA', 'KeyA'));
    expect(result).toMatchObject({ ok: false, errors: [{ code: 'self_binding' }] });
    expect(s().config).toBe(before);
    expect(s().past).toHaveLength(0);
  });

  it('ignores no-op changes', () => {
    s().mutate('same', (c) => structuredClone(c));
    expect(s().past).toHaveLength(0);
  });

  it('saves once after a burst of edits', async () => {
    s().mutate('1', rename('One'));
    s().mutate('2', rename('Two'));
    expect(s().saveState).toBe('pending');
    expect(backend.saveCount).toBe(0);
    await vi.runAllTimersAsync();
    expect(backend.saveCount).toBe(1);
    expect(backend.saved.profiles[0]?.name).toBe('Two');
    expect(s().saveState).toBe('saved');
  });

  it('surfaces a failed save', async () => {
    backend.saveConfig = () => Promise.reject({ code: 'io', message: 'Disk full' });
    s().mutate('1', rename('One'));
    await vi.runAllTimersAsync();
    expect(s().saveState).toBe('error');
    expect(s().problem).toContain('Disk full');
  });

  it('saves edits made while a save is running', async () => {
    const original = backend.saveConfig;
    let finish: () => void = () => undefined;
    backend.saveConfig = async (c) => {
      await new Promise<void>((r) => (finish = r));
      return original(c);
    };
    s().mutate('1', rename('One'));
    const first = s().flush();
    s().mutate('2', rename('Two'));
    backend.saveConfig = original;
    finish();
    await first;
    expect(backend.saved.profiles[0]?.name).toBe('Two');
  });
});

describe('undo and redo', () => {
  it('walks back and forth and saves the result', async () => {
    s().mutate('Add', addBinding('KeyA', 'KeyB'));
    s().undo();
    expect(s().config.profiles[0]?.bindings).toHaveLength(0);
    expect(s().message.text).toBe('Undone: Add');
    s().redo();
    expect(s().config.profiles[0]?.bindings).toHaveLength(1);
    await vi.runAllTimersAsync();
    expect(backend.saved.profiles[0]?.bindings).toHaveLength(1);
  });

  it('drops redo entries after a new edit', () => {
    s().mutate('1', rename('One'));
    s().undo();
    s().mutate('2', rename('Two'));
    expect(s().future).toHaveLength(0);
    s().redo();
    expect(s().config.profiles[0]?.name).toBe('Two');
  });

  it('caps the history', () => {
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) s().mutate(`${i}`, rename(`N${i}`));
    expect(s().past).toHaveLength(HISTORY_LIMIT);
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) s().undo();
    expect(s().config.profiles[0]?.name).toBe('N19');
  });

  it('can undo a reset', async () => {
    s().mutate('1', rename('Mine'));
    await s().resetConfig();
    expect(s().config.profiles[0]?.name).toBe('Default');
    s().undo();
    await vi.runAllTimersAsync();
    expect(backend.saved.profiles[0]?.name).toBe('Mine');
  });
});

describe('engine', () => {
  it('saves pending edits before starting', async () => {
    s().mutate('Add', addBinding('KeyA', 'KeyB'));
    await s().startEngine();
    expect(s().engine).toMatchObject({ state: 'running', activeBindings: 1 });
    expect(s().engineConsent).toBe(true);
  });

  it('does not start when the latest edits cannot be saved', async () => {
    backend.saveConfig = () => Promise.reject({ code: 'io', message: 'Disk full' });
    const start = vi.spyOn(backend, 'engineStart');
    s().mutate('Add', addBinding('KeyA', 'KeyB'));
    await s().startEngine();
    expect(start).not.toHaveBeenCalled();
    expect(s().problem).toContain('could not start');
  });

  it('follows status events from the shell', () => {
    backend.emit({ state: 'running' });
    expect(s().engine?.state).toBe('running');
    expect(s().message.text).toBe('Remapping is on');
  });
});

it('reports a failed load', async () => {
  backend.loadConfig = () => Promise.reject({ code: 'invalid_json', message: 'Broken file' });
  await s().init();
  expect(s()).toMatchObject({ phase: 'failed', loadError: 'Broken file' });
});

describe('shell integration', () => {
  it('detects the layout on start and again on request', async () => {
    expect(s().detected?.name).toBe('German');
    const { message } = s();
    await s().detectLayout();
    expect(s().message).toBe(message);
    backend.detected = US_ENGLISH;
    await s().detectLayout();
    expect(s().detected?.name).toBe('US English');
    expect(s().message.text).toBe('Keyboard layout: US English');
  });

  it('starts without a detected layout when detection fails', async () => {
    backend.detectKeyboardLayout = () => Promise.reject({ message: 'no' });
    await s().init();
    expect(s()).toMatchObject({ phase: 'ready', detected: null });
  });

  it('follows navigation requests and ignores unknown views', () => {
    backend.navigate('engine');
    expect(s().view).toBe('engine');
    backend.navigate('nope');
    expect(s().view).toBe('engine');
  });

  it('asks for consent once before starting', async () => {
    s().requestStart();
    expect(s()).toMatchObject({ askingConsent: true, engine: { state: 'stopped' } });
    s().cancelStart();
    await s().startEngine();
    await s().stopEngine();
    s().requestStart();
    expect(s().askingConsent).toBe(false);
  });

  it('offers the matching history step in the toast', () => {
    s().mutate('One', rename('One'));
    expect(s().toast).toMatchObject({ text: 'One', action: 'undo' });
    s().undo();
    expect(s().toast).toMatchObject({ text: 'Undone: One', action: 'redo' });
  });
});
