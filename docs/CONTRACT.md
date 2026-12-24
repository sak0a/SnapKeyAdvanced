# SnapKey Advanced v4 — architecture and contract

This file is the shared contract between the lanes. If you need to deviate, keep the
wire shapes below intact and note the deviation in your final report.

## Product boundaries (non-negotiable)

- Live input handling is **one-to-one key remapping only** (key A acts as key B), off by
  default, started only by an explicit user action, using documented Windows facilities:
  `WH_KEYBOARD_LL` + `SendInput` for the session engine, and the documented
  `Scancode Map` registry value for the optional system-wide remap.
- Key **groups** (opposing-key resolution) and any timing behaviour exist **only in the
  offline simulator / in-app test bench**, driven by synthetic events. They are never
  applied to live input.
- No randomized delays, no input "humanization", no concealment (injected events keep the
  OS `LLKHF_INJECTED` flag; nothing tries to hide the process or hook), no drivers, no
  anti-cheat interaction, no automated play. No claims of game compatibility or ban safety.
- Diagnostics are opt-in and in-memory only. Never store or log typed text. Only physical
  key codes are handled, only while the test view is focused and the user started a test.
  Engine statistics are counters and timings, never key content.
- No auto-start. No telemetry. No network access.

## Layout

```
legacy/                  v3 C++ app, untouched (reference + preserved binary)
crates/snapkey-core/     pure Rust, no OS deps: key table, config v4, validation,
                         legacy migration, simulator
crates/snapkey-platform/ RemapEngine trait + Windows impl (hook engine, Scancode Map
                         encoder); non-Windows builds get an "unsupported" stub
src-tauri/               Tauri 2 shell: commands, tray, single instance, installer config
src/                     React + TypeScript + Vite UI (package.json at repo root, pnpm)
schema/                  JSON Schema for config v4 (owned by core lane)
.github/workflows/       CI
docs/                    docs
```

Root `Cargo.toml` is a workspace (`crates/*`; integration adds `src-tauri`). Build your own
crate with `cargo <cmd> -p <crate>`; the `target/` dir is shared between lanes.

## Key identity

Keys are identified by the W3C `KeyboardEvent.code` string (physical position, layout
independent): `KeyA`, `Digit1`, `ArrowLeft`, `ShiftLeft`, `Numpad0`, `IntlBackslash`, …
The supported set is a standard full-size 104/105-key board: letters, digits, punctuation,
`F1`–`F12`, modifiers, `Space`, `Enter`, `Tab`, `Backspace`, `Escape`, `CapsLock`,
navigation cluster, arrows, numpad (+ `NumLock`), `PrintScreen`, `ScrollLock`, `Pause`,
`ContextMenu`, `IntlBackslash`. `snapkey-core` owns the table
`code -> { scancode (set 1, 0xE0xx for extended), windows vk }`.
Keyboard layout (QWERTY/QWERTZ/AZERTY) only changes the **legends** shown in the UI and
how legacy virtual-key codes are interpreted during migration.

## Config v4 (JSON, camelCase)

```ts
type KeyCode = string;                       // W3C code, must be in the supported set
type Layout = "qwerty" | "qwertz" | "azerty";

interface Config {
  schemaVersion: 4;
  activeProfileId: string;
  settings: {
    theme: "system" | "dark" | "light";
    layout: "auto" | Layout;                 // default "auto": follow the detected OS layout
    closeToTray: boolean;                    // default true
    startMinimized: boolean;                 // default false
    reducedMotion: "system" | "on" | "off";
    diagnosticsEnabled: boolean;             // default false (engine timing counters)
  };
  profiles: Profile[];                       // 1..=32
}
interface Profile {
  id: string;                                // [a-z0-9-]{1,40}, unique
  name: string;                              // 1..=40 chars, trimmed
  bindings: Binding[];                       // <= 128
  groups: KeyGroup[];                        // <= 32
}
interface Binding { id: string; from: KeyCode; to: KeyCode; enabled: boolean; }
interface KeyGroup {
  id: string; name: string;                  // name 1..=40 chars
  keys: KeyCode[];                           // 2..=8, unique
  resolution: "lastInput" | "firstInput" | "neutral";
  color: number;                             // 0..=5 palette index
}
```

Validation rules (errors carry a JSON-pointer-ish `path`, a stable `code`, and a `message`):
unknown fields rejected; ids unique in their scope; `activeProfileId` must exist;
`from != to`; at most one *enabled* binding per `from` in a profile; a key belongs to at
most one group per profile; unknown key codes rejected. Remapping is single-pass (A→B and
B→A is a valid swap; no chaining).

Default config: one profile `default` / "Default", no bindings, two example groups
("Horizontal" `KeyA`,`KeyD`; "Vertical" `KeyW`,`KeyS`, both `lastInput`), theme `system`,
layout `qwerty`.

### Legacy (v3) migration

Legacy shape: `legacy/config.json` (`groups[{id,name,keys:[vk…]}]`, `keymap`, `settings`
with `*_delay_ns`, `use_keyboard`, `version`). `migrate_legacy(json, layout)` converts
virtual-key codes to `KeyCode` **according to the given layout** (e.g. VK 81 `Q` is
physical `KeyA` on AZERTY), turns groups into `lastInput` groups, and produces a
`MigrationReport { fromVersion: string, notes: string[], dropped: string[] }`. Delay
settings and `use_keyboard` are dropped and reported (randomized delays are intentionally
not carried over). Unknown VKs are dropped and reported, never fatal. Migration never
modifies or deletes the source file; the shell writes a timestamped backup before any
overwrite and writes atomically (temp file + rename).

## Simulator (offline)

```ts
interface SynthEvent { code: KeyCode; down: boolean; tMs: number; }
interface KeyState { physicalDown: KeyCode[]; logicalDown: KeyCode[]; suppressed: KeyCode[]; }
interface Conflict { groupId: string; keys: KeyCode[]; winner: KeyCode | null; }
interface SimStep extends KeyState {
  index: number; input: SynthEvent;
  outputs: { code: KeyCode; down: boolean }[];   // what would be emitted for this input
  conflicts: Conflict[];                          // groups with >= 2 members held after this step
}
interface SimulationResult { steps: SimStep[]; final: KeyState; }
```

Pure and deterministic: `simulate(profile, events) -> SimulationResult`. Enabled bindings
map the input first; group resolution is then evaluated on the mapped keys.
`lastInput`: most recently pressed held member is logically down, releasing it restores the
previous still-held member. `firstInput`: earliest held member stays down. `neutral`: when
two or more are held, none is logically down. `suppressed` = physically held (after
mapping) but not logically down. Repeated `down` for an already-held key is a no-op step
with empty `outputs`. Max 2000 events per call.

## IPC (Tauri `invoke`, camelCase payloads; errors are `{ code: string, message: string }`)

| Command | Args | Returns |
|---|---|---|
| `get_app_info` | – | `AppInfo` |
| `load_config` | – | `{ config: Config, migration: MigrationReport \| null }` |
| `save_config` | `{ config }` | `{ ok: true } \| { ok: false, errors: ValidationError[] }` |
| `reset_config` | – | `Config` (previous file backed up) |
| `parse_config_text` | `{ text, layout }` | `ImportResult` |
| `import_config_from_file` | `{ layout }` | `ImportResult \| null` (native open dialog; null = cancelled) |
| `export_config_to_file` | `{ config }` | `string \| null` (saved path) |
| `simulate` | `{ profile, events }` | `SimulationResult` |
| `engine_status` | – | `EngineStatus` |
| `engine_start` | `{ consent: true }` | `EngineStatus` |
| `engine_stop` | – | `EngineStatus` |
| `system_remap_status` | – | `SystemRemapStatus` |
| `system_remap_apply` | `{ bindings, consent: true }` | `SystemRemapStatus` |
| `system_remap_clear` | `{ consent: true }` | `SystemRemapStatus` |
| `open_config_folder` | – | `void` |
| `detect_keyboard_layout` | – | `DetectedLayout \| null` (null = unsupported) |

```ts
interface AppInfo {
  name: string; version: string; platform: "windows" | "linux" | "macos";
  configPath: string;
  capabilities: { sessionRemap: boolean; systemRemap: boolean; tray: boolean };
}
interface ValidationError { path: string; code: string; message: string; }
type ImportResult =
  | { ok: true; config: Config; migration: MigrationReport | null }
  | { ok: false; errors: ValidationError[] };
interface EngineStatus {
  state: "stopped" | "running" | "error";
  activeBindings: number;
  lastError: string | null;
  stats: {                                   // counters only; timing fields are null
    eventsSeen: number; eventsRemapped: number;   // unless diagnosticsEnabled
    avgHookMicros: number | null; maxHookMicros: number | null;
  };
}
interface SystemRemapStatus {
  supported: boolean;
  installed: { from: KeyCode; to: KeyCode }[];   // decoded from the registry value
  foreignEntries: number;                        // entries we cannot express; never clobbered silently
  pendingRestart: boolean;
  lastError: string | null;
}
```

```ts
interface DetectedLayout {
  id: string;                    // Windows KLID of the active input layout, e.g. "00000407"
  name: string;                  // display name, e.g. "German"
  family: Layout | null;         // qwerty/qwertz/azerty classification from the letter row, else null
  legends: Record<KeyCode, string>;   // unshifted label of each printable key under this layout
}
```

Layout detection reads the active Windows input layout (`GetKeyboardLayout` /
`MapVirtualKeyExW` / `ToUnicodeEx` without altering keyboard state). With
`settings.layout = "auto"` the UI shows the detected legends (any layout, not only the three
families), re-querying when the window regains focus; ISO geometry is used unless the
detected layout is US English. Where a concrete `Layout` is needed (legacy migration) and
the setting is `auto`, use `family ?? "qwerty"`. A manual choice overrides detection.

Events emitted by the shell: `engine://status` (payload `EngineStatus`) whenever engine
state changes (including from the tray). The engine always applies the enabled bindings of
the active profile; `save_config` while running swaps the table atomically.

The UI must also run in a plain browser (no Tauri) with a mock backend behind the same
TypeScript interface, for UI tests and screenshots.
