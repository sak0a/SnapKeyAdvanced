<div align="center">

<img src="appicon.png" alt="SnapKey Advanced" width="112" height="112">

# SnapKey Advanced

**Remap keys, resolve opposing-key presses, and see exactly what your keyboard sends.**
A Windows-first keyboard remapper and diagnostics bench — built on documented OS facilities, with nothing hidden.

[![CI](https://github.com/sak0a/SnapKeyAdvanced/actions/workflows/ci.yml/badge.svg)](https://github.com/sak0a/SnapKeyAdvanced/actions/workflows/ci.yml)
&nbsp;![Platform](https://img.shields.io/badge/platform-Windows-0a7bbb)
&nbsp;![Version](https://img.shields.io/badge/version-4.0.0--alpha.1-f5b301)
&nbsp;![Status](https://img.shields.io/badge/status-alpha-999)
&nbsp;![License](https://img.shields.io/badge/license-none%20yet-999)

</div>

> **v4 is alpha and under review.** Expect bugs and changes. The previous v3 app is preserved,
> unchanged, in [`legacy/`](legacy/README.md).

SnapKey Advanced maps one key to another, decides which key wins when opposing keys are held
(the "Snap Tap" / SOCD question), and shows the result on a live keyboard diagram and a test
bench. It is for people who want precise, honest control over their own keyboard — and who want
to understand, not guess, what their input does. Remapping is **off until you switch it on**, and
everything stays on your computer.

<div align="center">

| Remap keys | Test bench | App rules |
|:---:|:---:|:---:|
| [<img src="docs/screenshots/bindings-dark.png" width="260">](docs/screenshots/bindings-dark.png) | [<img src="docs/screenshots/test-bench-active-dark.png" width="260">](docs/screenshots/test-bench-active-dark.png) | [<img src="docs/screenshots/app-rules-dark.png" width="260">](docs/screenshots/app-rules-dark.png) |

</div>

## Features

- **Remap keys** — one key acts as another (A → B), each toggle-able on or off.
- **Key groups** — opposing keys resolved as *last pressed*, *first pressed*, or *neither*. They
  always run in the Test bench, and act on your real keyboard only in apps you allow.
- **App rules** — per-application behaviour, matched by the foreground program's file name:
  block SnapKey, or run a chosen profile, optionally with live key groups. Switches automatically
  as you change apps.
- **Test bench** — press keys and watch the inputs, outputs and conflicts as a trace or a list.
- **Layout aware** — the active Windows layout is detected and its legends shown; QWERTY, QWERTZ
  and AZERTY can also be chosen by hand.
- **Profiles** — up to 32, with one active; import and export, including migration from v3.
- **System tray**, single instance, light / dark / system themes, and a reduced-motion setting.

## Quick start

There is no published v4 release yet — build from source (CI also attaches an installer to its
runs for testing).

```sh
pnpm install
pnpm tauri dev      # run the app
pnpm tauri build    # build the NSIS installer into target/release/bundle/nsis/
```

On first run, a short guided tour explains remaps, key groups, app rules and privacy — you can
skip it, and reopen it any time from **About** or the command palette (`Ctrl`+`K`). Nothing is
live until you turn remapping on. See the **[User guide](docs/GUIDE.md)** to make your first remap.

## What it does and does not do

SnapKey uses only documented Windows facilities: a `WH_KEYBOARD_LL` hook with `SendInput` for the
session engine, and the documented `Scancode Map` registry value for an optional, consent-gated,
system-wide remap.

- Live input gets **one-to-one remapping only** by default. Key groups apply to live input **only**
  in apps you allow with an App rule.
- Resolution is immediate and deterministic: **no delays, timing changes, randomization or input
  "humanization".**
- **Nothing is concealed.** Injected events keep the OS `LLKHF_INJECTED` flag and the engine's
  private marker; the app does not hide itself, install drivers, touch anti-cheat, automate play,
  or start with Windows.
- **No claims of game compatibility or ban safety.** Many games prohibit remapping or
  input-assistance tools, and some publishers (for example Counter-Strike 2) say so explicitly —
  check each game's rules before using this app with it.
- **No telemetry and no network access.** Diagnostics are opt-in and kept in memory; typed text is
  never stored or logged.

## Documentation

| Doc | What's in it |
|---|---|
| [docs/README.md](docs/README.md) | Overview and index of all docs |
| [User guide](docs/GUIDE.md) | Remaps, key groups, app rules, profiles, privacy — for everyday use |
| [Architecture & contract](docs/CONTRACT.md) | Product boundaries, config schema and IPC |
| [Testing](docs/TESTING.md) | Test lanes and the manual Windows checklist |
| [Privacy](docs/PRIVACY.md) | Exactly what is and isn't handled or stored |
| [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) | How to help, and how to report issues |

## Install and uninstall

- **Install:** run the NSIS installer (`*-setup.exe`). Builds are unsigned unless a signing
  certificate is configured, so Windows SmartScreen may warn you; for released builds, check the
  file against `SHA256SUMS.txt`. The app needs the Microsoft WebView2 runtime, which the installer
  can download if it is missing.
- **Uninstall:** if you applied a system-wide remap, clear it in the app and restart Windows first.
  Quit from the tray, then remove it in **Settings → Apps → Installed apps**. Use **Open config
  folder** beforehand to find any configuration files and backups left behind.

## Project layout

```
crates/snapkey-core/      key table, config v4, validation, v3 migration, simulator (no OS deps)
crates/snapkey-platform/  remap engine: Windows implementation, "unsupported" stub elsewhere
src-tauri/                Tauri 2 shell: commands, tray, single instance, installer config
src/                      React + TypeScript + Vite interface
schema/                   JSON Schema for config v4
docs/                     guide, architecture/contract, testing, privacy, brand
legacy/                   the v3 C++ app, preserved
```

Build prerequisites: Windows, Rust stable (MSVC), Node 22.12+ (the test tooling does not support
Node 20), pnpm, and the WebView2 runtime. Architecture and boundaries are defined in
[docs/CONTRACT.md](docs/CONTRACT.md).

## License

No license has been chosen for this repository yet.
