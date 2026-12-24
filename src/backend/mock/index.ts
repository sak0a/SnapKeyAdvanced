/**
 * DEV/TEST ONLY. In-memory backend used when the UI runs in a plain browser: nothing is
 * hooked, saved or read from disk. Tests can reach it through `window.__snapkeyMock`.
 */
import { activeProfile, defaultConfig } from '../../domain/config';
import type { Config, EngineStatus, ImportResult, SystemRemapStatus } from '../../domain/types';
import { validateConfig } from '../../domain/validation';
import type { Backend } from '../types';
import { parseConfigText } from './import';
import { simulate } from './simulate';

export interface MockBackend extends Backend {
  /** Saved config, as the shell would have it on disk. */
  readonly saved: Config;
  saveCount: number;
  /** Next result of the "open file" dialog. */
  nextImport: ImportResult | null;
  /** Emit an engine status as if it was changed from the tray. */
  emit(status: Partial<EngineStatus>): void;
}

declare global {
  interface Window {
    __snapkeyMock?: MockBackend;
    /** Set by tests before load to start from a given config. */
    __snapkeySeed?: Config;
  }
}

export function createMockBackend(seed?: Config): MockBackend {
  const initial = seed ?? (typeof window === 'undefined' ? undefined : window.__snapkeySeed);
  let saved = structuredClone(initial ?? defaultConfig());
  const listeners = new Set<(s: EngineStatus) => void>();
  let engine: EngineStatus = {
    state: 'stopped',
    activeBindings: 0,
    lastError: null,
    stats: { eventsSeen: 0, eventsRemapped: 0, avgHookMicros: null, maxHookMicros: null },
  };
  let system: SystemRemapStatus = {
    supported: true,
    installed: [],
    foreignEntries: 0,
    pendingRestart: false,
    lastError: null,
  };
  const enabledCount = () => activeProfile(saved).bindings.filter((b) => b.enabled).length;
  const setEngine = (change: Partial<EngineStatus>) => {
    engine = { ...engine, ...change };
    for (const l of listeners) l(structuredClone(engine));
    return structuredClone(engine);
  };

  const backend: MockBackend = {
    kind: 'mock',
    get saved() {
      return saved;
    },
    saveCount: 0,
    nextImport: null,
    emit: (status) => void setEngine(status),
    getAppInfo: async () => ({
      name: 'SnapKey Advanced',
      version: '4.0.0',
      platform: 'windows',
      configPath: 'C:\\Users\\you\\AppData\\Roaming\\SnapKeyAdvanced\\config.json',
      capabilities: { sessionRemap: true, systemRemap: true, tray: true },
    }),
    loadConfig: async () => ({ config: structuredClone(saved), migration: null }),
    saveConfig: async (config) => {
      const errors = validateConfig(config);
      if (errors.length > 0) return { ok: false, errors };
      saved = structuredClone(config);
      backend.saveCount += 1;
      if (engine.state === 'running') setEngine({ activeBindings: enabledCount() });
      return { ok: true };
    },
    resetConfig: async () => structuredClone((saved = defaultConfig())),
    parseConfigText: async (text, layout) => parseConfigText(text, layout),
    importConfigFromFile: async () => backend.nextImport,
    exportConfigToFile: async () => 'C:\\Users\\you\\Documents\\snapkey-config.json',
    simulate: async (profile, events) => simulate(profile, events),
    engineStatus: async () => {
      if (engine.state === 'running') {
        // Plausible counters so the live panel can be seen updating.
        const timing = saved.settings.diagnosticsEnabled;
        engine.stats = {
          eventsSeen: engine.stats.eventsSeen + 6,
          eventsRemapped: engine.stats.eventsRemapped + 2,
          avgHookMicros: timing ? 4.2 : null,
          maxHookMicros: timing ? 31 : null,
        };
      }
      return structuredClone(engine);
    },
    engineStart: async () => setEngine({ state: 'running', activeBindings: enabledCount() }),
    engineStop: async () => setEngine({ state: 'stopped', activeBindings: 0 }),
    systemRemapStatus: async () => structuredClone(system),
    systemRemapApply: async (bindings) => {
      system = { ...system, installed: structuredClone(bindings), pendingRestart: true };
      return structuredClone(system);
    },
    systemRemapClear: async () => {
      system = { ...system, installed: [], pendingRestart: true };
      return structuredClone(system);
    },
    openConfigFolder: async () => undefined,
    onEngineStatus: async (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  if (typeof window !== 'undefined') window.__snapkeyMock = backend;
  return backend;
}
