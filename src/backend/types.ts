import type {
  AppInfo,
  Config,
  DetectedLayout,
  EngineStatus,
  ImportResult,
  Layout,
  LoadResult,
  Profile,
  RemapPair,
  SaveResult,
  SimulationResult,
  SynthEvent,
  SystemRemapStatus,
} from '../domain/types';

/** Everything the UI needs from the shell. One method per IPC command in docs/CONTRACT.md. */
export interface Backend {
  readonly kind: 'tauri' | 'mock';
  getAppInfo(): Promise<AppInfo>;
  loadConfig(): Promise<LoadResult>;
  saveConfig(config: Config): Promise<SaveResult>;
  resetConfig(): Promise<Config>;
  parseConfigText(text: string, layout: Layout): Promise<ImportResult>;
  importConfigFromFile(layout: Layout): Promise<ImportResult | null>;
  exportConfigToFile(config: Config): Promise<string | null>;
  simulate(profile: Profile, events: SynthEvent[]): Promise<SimulationResult>;
  engineStatus(): Promise<EngineStatus>;
  engineStart(): Promise<EngineStatus>;
  engineStop(): Promise<EngineStatus>;
  systemRemapStatus(): Promise<SystemRemapStatus>;
  systemRemapApply(bindings: RemapPair[]): Promise<SystemRemapStatus>;
  systemRemapClear(): Promise<SystemRemapStatus>;
  openConfigFolder(): Promise<void>;
  /** Active OS input layout, or null where detection is not supported. */
  detectKeyboardLayout(): Promise<DetectedLayout | null>;
  /** Subscribe to `engine://status`. Returns an unsubscribe function. */
  onEngineStatus(listener: (status: EngineStatus) => void): Promise<() => void>;
  /** Subscribe to `app://navigate` (payload: a view id, not validated here). */
  onNavigate(listener: (view: string) => void): Promise<() => void>;
}

/** Commands reject with `{ code, message }`; anything else becomes a readable string. */
export function errorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (typeof error === 'object' && error !== null && 'message' in error)
    return String(error.message);
  return 'Unknown error';
}
