/** Wire types shared with the Rust side. Keep in sync with docs/CONTRACT.md. */

/** W3C `KeyboardEvent.code`: a physical key position, independent of layout. */
export type KeyCode = string;
export type Layout = 'qwerty' | 'qwertz' | 'azerty';
/** `auto` follows the layout detected by the shell. */
export type LayoutSetting = 'auto' | Layout;
export type Theme = 'system' | 'dark' | 'light';
export type ReducedMotion = 'system' | 'on' | 'off';
export type Resolution = 'lastInput' | 'firstInput' | 'neutral';

export interface Settings {
  theme: Theme;
  layout: LayoutSetting;
  closeToTray: boolean;
  startMinimized: boolean;
  reducedMotion: ReducedMotion;
  diagnosticsEnabled: boolean;
}

export interface Binding {
  id: string;
  from: KeyCode;
  to: KeyCode;
  enabled: boolean;
}

export interface KeyGroup {
  id: string;
  name: string;
  keys: KeyCode[];
  resolution: Resolution;
  color: number;
}

export interface Profile {
  id: string;
  name: string;
  bindings: Binding[];
  groups: KeyGroup[];
}

export interface Config {
  schemaVersion: 4;
  activeProfileId: string;
  settings: Settings;
  profiles: Profile[];
}

export interface ValidationError {
  path: string;
  code: string;
  message: string;
}

export interface MigrationReport {
  fromVersion: string;
  notes: string[];
  dropped: string[];
}

export type ImportResult =
  | { ok: true; config: Config; migration: MigrationReport | null }
  | { ok: false; errors: ValidationError[] };

export type SaveResult = { ok: true } | { ok: false; errors: ValidationError[] };

export interface SynthEvent {
  code: KeyCode;
  down: boolean;
  tMs: number;
}

export interface KeyState {
  physicalDown: KeyCode[];
  logicalDown: KeyCode[];
  suppressed: KeyCode[];
}

export interface Conflict {
  groupId: string;
  keys: KeyCode[];
  winner: KeyCode | null;
}

export interface KeyOutput {
  code: KeyCode;
  down: boolean;
}

export interface SimStep extends KeyState {
  index: number;
  input: SynthEvent;
  outputs: KeyOutput[];
  conflicts: Conflict[];
}

export interface SimulationResult {
  steps: SimStep[];
  final: KeyState;
}

export interface AppInfo {
  name: string;
  version: string;
  platform: 'windows' | 'linux' | 'macos';
  configPath: string;
  capabilities: { sessionRemap: boolean; systemRemap: boolean; tray: boolean };
}

export interface EngineStatus {
  state: 'stopped' | 'running' | 'error';
  activeBindings: number;
  lastError: string | null;
  stats: {
    eventsSeen: number;
    eventsRemapped: number;
    avgHookMicros: number | null;
    maxHookMicros: number | null;
  };
}

export interface RemapPair {
  from: KeyCode;
  to: KeyCode;
}

export interface SystemRemapStatus {
  supported: boolean;
  installed: RemapPair[];
  foreignEntries: number;
  pendingRestart: boolean;
  lastError: string | null;
}

/** The active OS input layout, as reported by `detect_keyboard_layout`. */
export interface DetectedLayout {
  /** Windows KLID, e.g. "00000407". */
  id: string;
  name: string;
  family: Layout | null;
  /** Unshifted label of each printable key. */
  legends: Record<KeyCode, string>;
}

export interface LoadResult {
  config: Config;
  migration: MigrationReport | null;
}

export const LIMITS = {
  profiles: 32,
  bindings: 128,
  groups: 32,
  groupKeysMin: 2,
  groupKeysMax: 8,
  name: 40,
  simEvents: 2000,
} as const;
