/**
 * DEV/TEST ONLY. In-memory backend used when the UI runs in a plain browser: nothing is
 * hooked, saved or read from disk. Tests can reach it through `window.__snapkeyMock`.
 */
import { activeProfile, defaultConfig } from '../../domain/config';
import type {
  AppliedRule,
  Config,
  DetectedLayout,
  EngineStatus,
  ImportResult,
  MigrationReport,
  ProhibitionAdvisory,
  SystemRemapStatus,
} from '../../domain/types';
import { validateConfig } from '../../domain/validation';
import type { Backend, WindowControls } from '../types';
import { parseConfigText } from './import';
import { GERMAN } from './layouts';
import { simulate } from './simulate';

export interface MockBackend extends Backend {
  /** Saved config, as the shell would have it on disk. */
  readonly saved: Config;
  saveCount: number;
  /** Next result of the "open file" dialog. */
  nextImport: ImportResult | null;
  /** What `detect_keyboard_layout` answers. */
  detected: DetectedLayout | null;
  /** Emit an engine status as if it was changed from the tray. */
  emit(status: Partial<EngineStatus>): void;
  /**
   * Pretend `exe` came to the foreground while the engine runs, so the UI can show app-rule
   * auto-switching without a real OS. No effect while stopped. Dev/test only.
   */
  setForeground(exe: string | null): void;
  /** Emit `app://navigate`, as the tray does. */
  navigate(view: string): void;
  /** Calls the title bar made, in order. Empty without `__snapkeyFrame`. */
  frameCalls: string[];
}

declare global {
  interface Window {
    __snapkeyMock?: MockBackend;
    /** Set by tests before load to start from a given config. */
    __snapkeySeed?: Config;
    /** Detected layout to start with (default: German QWERTZ). */
    __snapkeyLayout?: DetectedLayout | null;
    /** Migration report returned by the first `load_config`. */
    __snapkeyMigration?: MigrationReport;
    /** Pretend to be in the desktop window, which has no native title bar. */
    __snapkeyFrame?: boolean;
  }
}

export function createMockBackend(seed?: Config): MockBackend {
  const page = typeof window === 'undefined' ? undefined : window;
  const initial = seed ?? page?.__snapkeySeed;
  let saved = structuredClone(initial ?? defaultConfig());
  const listeners = new Set<(s: EngineStatus) => void>();
  const navigators = new Set<(view: string) => void>();
  const DEFAULT_APPLIED: AppliedRule = {
    kind: 'default',
    ruleId: null,
    profileId: null,
    groupsLive: false,
  };
  let engine: EngineStatus = {
    state: 'stopped',
    activeBindings: 0,
    lastError: null,
    foregroundExe: null,
    appliedRule: DEFAULT_APPLIED,
    stats: { eventsSeen: 0, eventsRemapped: 0, avgHookMicros: null, maxHookMicros: null },
  };

  // The display-only publisher advisories, mirroring snapkey-core's list.
  const advisories: ProhibitionAdvisory[] = [
    {
      exe: 'cs2.exe',
      title: 'Counter-Strike 2',
      reason:
        'Counter-Strike 2 prohibits input assistance such as opposing-key resolution. Valve kicks players for it on its official servers.',
    },
  ];

  /** Mirror of snapkey-core's `resolve_app_plan`: what applies while `exe` is in front. */
  const resolveApplied = (exe: string | null): AppliedRule => {
    const rule =
      exe === null
        ? undefined
        : saved.appRules.find((r) => r.enabled && r.exe.toLowerCase() === exe.toLowerCase());
    if (!rule) return { ...DEFAULT_APPLIED, profileId: saved.activeProfileId };
    if (rule.action === 'block')
      return { kind: 'blocked', ruleId: rule.id, profileId: null, groupsLive: false };
    return {
      kind: 'profile',
      ruleId: rule.id,
      profileId: rule.profileId ?? null,
      groupsLive: rule.applyGroups,
    };
  };

  /** Enabled remaps that the applied rule puts in effect (0 when the app is blocked). */
  const bindingsFor = (applied: AppliedRule): number => {
    if (applied.kind === 'blocked') return 0;
    const profile = saved.profiles.find((p) => p.id === applied.profileId) ?? activeProfile(saved);
    return profile.bindings.filter((b) => b.enabled).length;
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

  const frameCalls: string[] = [];
  const mockFrame = (): WindowControls => {
    let maximized = false;
    const watchers = new Set<(maximized: boolean) => void>();
    const call = (name: string) => async () => void frameCalls.push(name);
    return {
      minimize: call('minimize'),
      close: call('close'),
      startDragging: call('startDragging'),
      async toggleMaximize() {
        frameCalls.push('toggleMaximize');
        maximized = !maximized;
        watchers.forEach((w) => w(maximized));
      },
      async watchMaximized(listener) {
        watchers.add(listener);
        listener(maximized);
        return () => watchers.delete(listener);
      },
    };
  };

  const backend: MockBackend = {
    kind: 'mock',
    window: page?.__snapkeyFrame ? mockFrame() : null,
    frameCalls,
    get saved() {
      return saved;
    },
    saveCount: 0,
    nextImport: null,
    detected: page?.__snapkeyLayout === undefined ? GERMAN : page.__snapkeyLayout,
    navigate: (view) => navigators.forEach((l) => l(view)),
    emit: (status) => void setEngine(status),
    setForeground: (exe) => {
      if (engine.state !== 'running') return;
      const appliedRule = resolveApplied(exe);
      setEngine({ foregroundExe: exe, appliedRule, activeBindings: bindingsFor(appliedRule) });
    },
    getAppInfo: async () => ({
      name: 'SnapKey Advanced',
      version: '4.0.0-alpha.1',
      platform: 'windows',
      configPath: 'C:\\Users\\you\\AppData\\Roaming\\SnapKeyAdvanced\\config.json',
      capabilities: { sessionRemap: true, systemRemap: true, tray: true, appRules: true },
    }),
    loadConfig: async () => ({
      config: structuredClone(saved),
      migration: page?.__snapkeyMigration ?? null,
    }),
    saveConfig: async (config) => {
      const errors = validateConfig(config);
      if (errors.length > 0) return { ok: false, errors };
      saved = structuredClone(config);
      backend.saveCount += 1;
      // The engine reads the saved config, so a running plan swaps to the new rules.
      if (engine.state === 'running') {
        const appliedRule = resolveApplied(engine.foregroundExe);
        setEngine({ appliedRule, activeBindings: bindingsFor(appliedRule) });
      }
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
    engineStart: async () =>
      setEngine({
        state: 'running',
        activeBindings: enabledCount(),
        foregroundExe: null,
        appliedRule: DEFAULT_APPLIED,
      }),
    engineStop: async () =>
      setEngine({
        state: 'stopped',
        activeBindings: 0,
        foregroundExe: null,
        appliedRule: DEFAULT_APPLIED,
      }),
    listProhibitionAdvisories: async () => structuredClone(advisories),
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
    detectKeyboardLayout: async () => structuredClone(backend.detected),
    onEngineStatus: async (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onNavigate: async (listener) => {
      navigators.add(listener);
      return () => navigators.delete(listener);
    },
  };
  if (page) page.__snapkeyMock = backend;
  return backend;
}
