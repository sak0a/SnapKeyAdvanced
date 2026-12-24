import { createStore, useStore, type StoreApi } from 'zustand';
import { errorMessage, type Backend } from '../backend/types';
import { defaultConfig } from '../domain/config';
import type {
  AppInfo,
  Config,
  DetectedLayout,
  EngineStatus,
  MigrationReport,
  ProhibitionAdvisory,
  ValidationError,
} from '../domain/types';
import { validateConfig } from '../domain/validation';

const VIEW_IDS = [
  'bindings',
  'groups',
  'test',
  'profiles',
  'app-rules',
  'engine',
  'settings',
  'about',
] as const;
export type ViewId = (typeof VIEW_IDS)[number];

const isViewId = (id: string): id is ViewId => (VIEW_IDS as readonly string[]).includes(id);

/** A visible message. `action` offers the matching history step right in the toast. */
export interface Toast {
  n: number;
  text: string;
  action: 'undo' | 'redo' | null;
}

export const HISTORY_LIMIT = 100;
const SAVE_DELAY_MS = 300;

/** A config as it was before (undo) or after (redo) the change described by `label`. */
interface HistoryEntry {
  config: Config;
  label: string;
}

/** Just created from the defaults or converted from version 3, but not reset after damage. */
function isNew(config: Config, migration: MigrationReport | null): boolean {
  if (migration) return migration.fromVersion !== 'unknown';
  return config.profiles.length === 1 && config.profiles[0]?.bindings.length === 0;
}

export type MutateResult = { ok: true } | { ok: false; errors: ValidationError[] };

export interface AppState {
  backend: Backend;
  phase: 'loading' | 'ready' | 'failed';
  loadError: string | null;
  config: Config;
  past: HistoryEntry[];
  future: HistoryEntry[];
  saveState: 'saved' | 'pending' | 'error';
  appInfo: AppInfo | null;
  engine: EngineStatus | null;
  /** Display-only publisher advisories from the shell. */
  advisories: ProhibitionAdvisory[];
  engineBusy: boolean;
  /** The user confirmed the engine consent dialog in this app session. Never persisted. */
  engineConsent: boolean;
  migration: MigrationReport | null;
  view: ViewId;
  /** Active OS layout; used while `settings.layout` is `auto`. */
  detected: DetectedLayout | null;
  paletteOpen: boolean;
  /** The consent dialog of the live engine is open. */
  askingConsent: boolean;
  /** Bumped to start a fresh binding from anywhere in the app. */
  composeN: number;
  /** "How SnapKey works" is open. */
  welcomeOpen: boolean;
  /** The steps under the title are shown. One switch for all views, kept while the window is open. */
  stepsOpen: boolean;
  toast: Toast | null;
  /** Last status message, announced by screen readers. */
  message: { text: string; n: number };
  /** An error that needs attention; shown as a dismissible banner. */
  problem: string | null;

  /** `introduce`: this may be the first run, so explain the app if the config is new too. */
  init(introduce?: boolean): Promise<void>;
  setView(view: ViewId): void;
  /** View request from the shell (tray, start link). Unknown ids are ignored. */
  navigate(view: string): void;
  detectLayout(): Promise<void>;
  setPaletteOpen(open: boolean): void;
  setWelcomeOpen(open: boolean): void;
  setStepsOpen(open: boolean): void;
  newBinding(): void;
  /** True once after `newBinding`, for the view that has to act on it. */
  takeNewBinding(): boolean;
  announce(text: string): void;
  /** Announce and show as a toast. */
  notify(text: string, action?: Toast['action']): void;
  dismissToast(): void;
  setProblem(problem: string | null): void;
  dismissMigration(): void;
  /** The only way to change the config: validates, records history, saves. */
  mutate(label: string, change: (config: Config) => Config): MutateResult;
  undo(): void;
  redo(): void;
  /** Write pending changes now. Resolves to false when the shell rejected them. */
  flush(): Promise<boolean>;
  resetConfig(): Promise<void>;
  /** Start, asking for consent first unless it was given in this session. */
  requestStart(): void;
  cancelStart(): void;
  startEngine(): Promise<void>;
  stopEngine(): Promise<void>;
  refreshEngine(): Promise<void>;
}

export type AppStore = StoreApi<AppState>;

export function createAppStore(backend: Backend): AppStore {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  let composePending = false;
  let inFlight: Promise<void> | null = null;
  let unlisten: (() => void)[] = [];

  return createStore<AppState>()((set, get) => {
    const save = async () => {
      try {
        const result = await backend.saveConfig(get().config);
        if (result.ok) {
          if (!dirty) set({ saveState: 'saved' });
          return;
        }
        const first = result.errors[0];
        set({
          saveState: 'error',
          problem: `Changes were not saved. ${first ? `${first.path}: ${first.message}` : ''}`,
        });
      } catch (e) {
        set({ saveState: 'error', problem: `Changes were not saved. ${errorMessage(e)}` });
      }
    };

    const flush = async () => {
      clearTimeout(timer);
      while (dirty || inFlight) {
        if (!inFlight) {
          dirty = false;
          inFlight = save().finally(() => (inFlight = null));
        }
        await inFlight;
      }
      return get().saveState !== 'error';
    };

    const scheduleSave = () => {
      dirty = true;
      set({ saveState: 'pending' });
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), SAVE_DELAY_MS);
    };

    const announce = (text: string) => set((s) => ({ message: { text, n: s.message.n + 1 } }));

    const notify = (text: string, action: Toast['action'] = null) => {
      announce(text);
      set((s) => ({ toast: { n: s.message.n, text, action } }));
    };

    /** Never rejects: without an answer the UI falls back to QWERTY legends. */
    const detect = () => backend.detectKeyboardLayout().catch(() => null);

    const pushPast = (label: string) => ({
      past: [...get().past, { config: get().config, label }].slice(-HISTORY_LIMIT),
      future: [],
    });

    const runEngine = async (action: () => Promise<EngineStatus>, what: string) => {
      if (get().engineBusy) return;
      set({ engineBusy: true });
      try {
        const engine = await action();
        set({ engine, problem: null });
        notify(engine.state === 'running' ? 'Remapping is on' : 'Remapping is off');
      } catch (e) {
        set({ problem: `${what} ${errorMessage(e)}` });
      } finally {
        set({ engineBusy: false });
      }
    };

    return {
      backend,
      phase: 'loading',
      loadError: null,
      config: defaultConfig(),
      past: [],
      future: [],
      saveState: 'saved',
      appInfo: null,
      engine: null,
      advisories: [],
      engineBusy: false,
      engineConsent: false,
      migration: null,
      view: 'bindings',
      detected: null,
      paletteOpen: false,
      askingConsent: false,
      composeN: 0,
      welcomeOpen: false,
      stepsOpen: true,
      toast: null,
      message: { text: '', n: 0 },
      problem: null,

      async init(introduce = false) {
        set({ phase: 'loading', loadError: null });
        try {
          const [{ config, migration }, appInfo, engine, detected, advisories] = await Promise.all([
            backend.loadConfig(),
            backend.getAppInfo(),
            backend.engineStatus(),
            detect(),
            backend.listProhibitionAdvisories().catch(() => []),
          ]);
          unlisten.forEach((stop) => stop());
          const stopNavigate = await backend.onNavigate((view) => get().navigate(view));
          const stopStatus = await backend.onEngineStatus((status) => {
            const was = get().engine?.state;
            set({ engine: status });
            if (get().engineBusy || was === status.state) return;
            if (status.state === 'running') notify('Remapping is on');
            else if (status.state === 'stopped') notify('Remapping is off');
            else notify('Remapping stopped because of an error');
          });
          unlisten = [stopNavigate, stopStatus];
          set({
            config,
            migration,
            appInfo,
            engine,
            detected,
            advisories,
            phase: 'ready',
            welcomeOpen: introduce && isNew(config, migration),
          });
        } catch (e) {
          set({ phase: 'failed', loadError: errorMessage(e) });
        }
      },

      setView: (view) => set((s) => ({ view, message: { text: '', n: s.message.n + 1 } })),
      navigate(view) {
        if (isViewId(view) && view !== get().view) get().setView(view);
      },
      async detectLayout() {
        const detected = await detect();
        const before = get().detected;
        if (JSON.stringify(detected) === JSON.stringify(before)) return;
        set({ detected });
        if (detected && before && get().config.settings.layout === 'auto')
          notify(`Keyboard layout: ${detected.name}`);
      },
      setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
      setWelcomeOpen: (welcomeOpen) => set({ welcomeOpen }),
      setStepsOpen: (stepsOpen) => set({ stepsOpen }),
      newBinding() {
        composePending = true;
        set((s) => ({ view: 'bindings', composeN: s.composeN + 1 }));
      },
      takeNewBinding() {
        const pending = composePending;
        composePending = false;
        return pending;
      },
      announce,
      notify,
      dismissToast: () => set({ toast: null }),
      setProblem: (problem) => set({ problem }),
      dismissMigration: () => set({ migration: null }),

      mutate(label, change) {
        const config = change(get().config);
        if (JSON.stringify(config) === JSON.stringify(get().config)) return { ok: true };
        const errors = validateConfig(config);
        if (errors.length > 0) return { ok: false, errors };
        set({ ...pushPast(label), config, problem: null });
        notify(label, 'undo');
        scheduleSave();
        return { ok: true };
      },

      undo() {
        const { past, future, config } = get();
        const entry = past.at(-1);
        if (!entry) return;
        set({
          config: entry.config,
          past: past.slice(0, -1),
          future: [...future, { config, label: entry.label }],
        });
        notify(`Undone: ${entry.label}`, 'redo');
        scheduleSave();
      },

      redo() {
        const { past, future, config } = get();
        const entry = future.at(-1);
        if (!entry) return;
        set({
          config: entry.config,
          past: [...past, { config, label: entry.label }],
          future: future.slice(0, -1),
        });
        notify(`Redone: ${entry.label}`, 'undo');
        scheduleSave();
      },

      flush,

      async resetConfig() {
        try {
          await flush();
          const config = await backend.resetConfig();
          // After a failed load there is no real previous config to go back to.
          set({
            ...(get().phase === 'ready' ? pushPast('Reset to defaults') : {}),
            config,
            saveState: 'saved',
            problem: null,
          });
          notify('Reset to defaults', get().past.length > 0 ? 'undo' : null);
        } catch (e) {
          set({ problem: `Reset failed. ${errorMessage(e)}` });
        }
      },

      requestStart() {
        if (get().engineConsent) void get().startEngine();
        else set({ askingConsent: true });
      },
      cancelStart: () => set({ askingConsent: false }),
      startEngine: () =>
        runEngine(async () => {
          // The engine reads the saved config, so pending edits must reach it first.
          if (!(await flush())) throw { message: 'Your latest changes could not be saved.' };
          const status = await backend.engineStart();
          set({ engineConsent: true });
          return status;
        }, 'Remapping could not start.'),
      stopEngine: () => runEngine(() => backend.engineStop(), 'Remapping could not stop.'),
      async refreshEngine() {
        try {
          const engine = await backend.engineStatus();
          if (!get().engineBusy) set({ engine });
        } catch {
          // Counters are cosmetic; real failures arrive through engine://status.
        }
      },
    };
  });
}

let appStore: AppStore | undefined;

export function setAppStore(store: AppStore): void {
  appStore = store;
}

export function getAppStore(): AppStore {
  if (!appStore) throw new Error('Store used before it was created');
  return appStore;
}

export function useApp<T>(selector: (state: AppState) => T): T {
  return useStore(getAppStore(), selector);
}
