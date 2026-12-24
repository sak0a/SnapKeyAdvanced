# SnapKey Advanced v4

<p align="center">
  <img src="appicon.png" alt="SnapKey Advanced" width="128">
</p>

SnapKey Advanced is a Windows-first desktop app for configuring keyboard remaps and testing how
key combinations behave. It is a Rust workspace with a Tauri 2 shell and a React/TypeScript
interface.

> **Status: v4 is alpha and under review.** Expect bugs and changes. The previous v3 application
> is preserved, unchanged, in [`legacy/`](legacy/README.md).

<!-- screenshots -->
<p align="center">
  <img src="docs/screenshots/bindings-dark.png" alt="Remap keys view, dark theme" width="720">
</p>
<p align="center">
  <img src="docs/screenshots/bindings-light.png" alt="Remap keys view, light theme" width="720">
</p>

## Features

- **Keyboard visualization** of a full-size 104/105-key board.
- **Remap keys:** one-to-one remaps (key A acts as key B), each of which can be enabled or
  disabled.
- **Key groups:** opposing keys resolved as last pressed, first pressed, or neither. They always
  run in the **Test bench**, and act on your real keyboard only in the apps you allow with an
  **App rule**.
- **App rules:** per-application rules matched by the foreground program's file name (e.g.
  `game.exe`). A rule can block SnapKey in that app, or run a chosen profile there — and optionally
  let that profile's key groups act on live input while the app is in front. Apps with no rule use
  your active profile's remaps only.
- **Layouts:** the active Windows keyboard layout is detected automatically and its legends are shown (any layout); QWERTY, QWERTZ and AZERTY can also be chosen manually.
- **Profiles:** up to 32, with one active.
- **Import and export** of configuration, including **migration from v3**.
- **System tray** control and **single instance**.
- Light, dark and system themes, and a reduced-motion setting.

## What it does and does not do

It does:

- Remap keys one to one while the session engine runs. The engine is **off by default** and starts
  only when you start it. It uses documented Windows facilities: a `WH_KEYBOARD_LL` hook and
  `SendInput`.
- Optionally, after you confirm, write a system-wide remap to the documented `Scancode Map`
  registry value. This needs administrator rights, takes effect after a restart, and **stays in
  place when the app is closed or uninstalled** until you clear it.
- Follow the foreground application by its executable file name and apply the matching **App rule**:
  block SnapKey there, or run a chosen profile — optionally resolving that profile's key groups on
  live input. Apps with no rule get your active profile's one-to-one remaps only.
- Simulate key groups on synthetic events in the test bench, always.

It does not:

- Apply key groups to live input anywhere you have not turned them on with an App rule. By default
  live input gets one-to-one remapping only.
- Add randomized delays, timing changes or "humanize" input.
- Hide itself or its input. Injected events keep the operating system's `LLKHF_INJECTED` flag and
  the engine's private marker; nothing conceals that the input is synthetic.
- Install drivers, interact with anti-cheat software, automate play, or start with Windows.

**There are no claims of compatibility or ban safety for online games, and nothing hides that the
input is injected.** Many games prohibit remapping or input-assistance tools, and some publishers
(for example Counter-Strike 2) say so explicitly. Check each game's rules before using this app
with it.

Limits of the Windows facilities: remapping may not work in windows that run as administrator, and
does not apply to the secure desktop (for example the sign-in and UAC screens).

## Privacy

No telemetry and no network access by the app. Diagnostics are opt-in and kept in memory only.
Typed text is never stored or logged. See [docs/PRIVACY.md](docs/PRIVACY.md).

## Install and uninstall

There is no published v4 release yet. Until there is, build from source. CI also attaches an
installer to its workflow runs for testing.

- **Install:** run the NSIS installer (`*-setup.exe`). Builds are unsigned unless a signing
  certificate has been configured, so Windows SmartScreen may warn you. For released builds, check
  the file against `SHA256SUMS.txt`. The app needs the Microsoft WebView2 runtime; if it is
  missing, the installer may download it.
- **Uninstall:** first, if you applied a system-wide remap, clear it in the app and restart
  Windows. Quit the app from the tray, then remove it in **Settings > Apps > Installed apps**.
  Configuration files and backups may remain; use **Open config folder** in the app beforehand to
  find them.

## Build from source

Prerequisites: Windows, Rust stable (with the MSVC build tools), Node 22.12 or newer (the test
tooling does not support Node 20), pnpm, and the WebView2 runtime.

```sh
pnpm install
pnpm tauri dev      # run the app in development
pnpm tauri build    # build the NSIS installer into target/release/bundle/nsis/
```

## Testing

| Lane | Command | Touches real input? |
|---|---|---|
| Offline tests, including the simulator | `cargo test --workspace` | No |
| Frontend unit tests | `pnpm test` | No |
| UI tests (browser, mock backend) | `pnpm test:ui` | No |
| Native tests, run only on purpose | `cargo test -p snapkey-platform --features native-tests --test native` | **Yes** |

Native tests install a real keyboard hook and are never run by CI. See
[docs/TESTING.md](docs/TESTING.md), which also has the manual Windows checklist.

## Migrating from v3

The v3 app, its README and its `config.json` are in [`legacy/`](legacy/README.md). Import your v3
`config.json` in v4 and pick the keyboard layout you used, because v3 stored virtual-key codes
whose physical key depends on the layout.

- Key groups become `lastInput` groups. In v4 they always run in the test bench, and apply to live
  input only in the apps you allow with an App rule.
- Delay settings and the Keyboard Mode switch (`use_keyboard`) are **intentionally dropped** and
  listed in the migration report. v4 does not delay or randomize input.
- Unknown key codes are dropped and reported.
- Migration does not modify or delete the source file.

## Project layout

```
crates/snapkey-core/      key table, config v4, validation, v3 migration, simulator (no OS deps)
crates/snapkey-platform/  remap engine: Windows implementation, "unsupported" stub elsewhere
src-tauri/                Tauri 2 shell: commands, tray, single instance, installer config
src/                      React + TypeScript + Vite interface
schema/                   JSON Schema for config v4
docs/                     contract, testing, privacy
legacy/                   the v3 C++ app
```

The architecture and product boundaries are defined in [docs/CONTRACT.md](docs/CONTRACT.md).
See also [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

No license has been chosen for this repository yet.
