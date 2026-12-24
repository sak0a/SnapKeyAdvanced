import { createStore, useStore, type StoreApi } from 'zustand';
import { errorMessage, type Backend } from '../backend/types';
import { defaultConfig } from '../domain/config';
import type {
  AppInfo,
  Config,
  EngineStatus,
  MigrationReport,
  ValidationError,
} from '../domain/types';
import { validateConfig } from '../domain/validation';

export type ViewId = 'bindings' | 'groups' | 'test' | 'profiles' | 'engine' | 'settings' | 'about';

export const HISTORY_LIMIT = 100;
const SAVE_DELAY_MS = 300;

/** A config as it was before (undo) or after (redo) the change described by `label`. */
interface HistoryEntry {
  config: Config;
  label: string;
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
  engineBusy: boolean;
  /** The user confirmed the engine consent dialog in this app session. Never persisted. */
  engineConsent: boolean;
  migration: MigrationReport | null;
  view: ViewId;
  /** Last status message; shown in the status bar and announced by screen readers. */
  message: { text: string; n: number };
  /** An error that needs attention; shown as a dismissible banner. */
  problem: string | null;

  init(): Promise<void>;
  setView(view: ViewId): void;
  announce(text: string): void;
  setProblem(problem: string | null): void;
  dismissMigration(): void;
  /** The only way to change the config: validates, records history, saves. */
  mutate(label: string, change: (config: Config) => Config): MutateResult;
  undo(): void;
  redo(): void;
  /** Write pending changes now. Resolves to false when the shell rejected them. */
  flush(): Promise<boolean>;
  resetConfig(): Promise<void>;
  startEngine(): Promise<void>;
  stopEngine(): Promise<void>;
  refreshEngine(): Promise<void>;
}

export type AppStore = StoreApi<AppState>;

export function createAppStore(backend: Backend): AppStore {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  let inFlight: Promise<void> | null = null;
  let unlisten: (() => void) | undefined;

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
        announce(engine.state === 'running' ? 'Remapping is on' : 'Remapping is off');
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
      engineBusy: false,
      engineConsent: false,
      migration: null,
      view: 'bindings',
      message: { text: '', n: 0 },
      problem: null,

      async init() {
        set({ phase: 'loading', loadError: null });
        try {
          const [{ config, migration }, appInfo, engine] = await Promise.all([
            backend.loadConfig(),
            backend.getAppInfo(),
            backend.engineStatus(),
          ]);
          unlisten?.();
          unlisten = await backend.onEngineStatus((status) => {
            const was = get().engine?.state;
            set({ engine: status });
            if (get().engineBusy || was === status.state) return;
            if (status.state === 'running') announce('Remapping is on');
            else if (status.state === 'stopped') announce('Remapping is off');
            else announce('Remapping stopped because of an error');
          });
          set({ config, migration, appInfo, engine, phase: 'ready' });
        } catch (e) {
          set({ phase: 'failed', loadError: errorMessage(e) });
        }
      },

      setView: (view) => set((s) => ({ view, message: { text: '', n: s.message.n + 1 } })),
      announce,
      setProblem: (problem) => set({ problem }),
      dismissMigration: () => set({ migration: null }),

      mutate(label, change) {
        const config = change(get().config);
        if (JSON.stringify(config) === JSON.stringify(get().config)) return { ok: true };
        const errors = validateConfig(config);
        if (errors.length > 0) return { ok: false, errors };
        set({ ...pushPast(label), config, problem: null });
        announce(label);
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
        announce(`Undone: ${entry.label}`);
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
        announce(`Redone: ${entry.label}`);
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
          announce('Reset to defaults');
        } catch (e) {
          set({ problem: `Reset failed. ${errorMessage(e)}` });
        }
      },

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
