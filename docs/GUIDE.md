# SnapKey Advanced — user guide

A practical walk through everyday use. For the precise rules behind all of this, see
[CONTRACT.md](CONTRACT.md); for what stays private, see [PRIVACY.md](PRIVACY.md).

SnapKey is **off until you switch it on**, and everything stays on your computer. The first time you
run it, a short guided tour covers the essentials — you can skip it and reopen it any time from
**About** or the command palette (`Ctrl`+`K` → "How SnapKey works").

## Make a remap

A remap makes one key act as another — press A, the system sees B.

1. Open **Remap keys**.
2. Click the key you want to change (it lights up as the *from* key).
3. Click the key it should act as (the *to* key), then **Add remap**.
4. The remap appears in the list on the right, where you can switch it off, edit or delete it.

You can also drag one key onto another on the diagram. Each remap has an on/off switch; a swap
(A → B and B → A) is a valid single pass — keys are not chained.

![Remap keys](screenshots/bindings-dark.png)

Remaps apply to your **real keyboard only while remapping is on** (see
[Turn remapping on](#turn-remapping-on)). Until then they do nothing — they are a plan.

## Key groups (opposing keys)

A key group decides which key wins when opposing keys are held together — the "Snap Tap" / SOCD
question. In **Key groups**, add two or more keys and choose a rule:

| Rule | When two opposing keys are held | Example: A then D held |
|---|---|---|
| **Last pressed** | the most recently pressed key wins | sends **D**; release D and **A** takes over again |
| **First pressed** | the earliest held key keeps control | sends **A**; D is ignored until A is released |
| **Neither** | no key is sent while both are held | sends **nothing** until one is released |

A tiny A/D example for a *last pressed* group: hold **A** → A. Add **D** (both held) → **D**. Let go
of **D** → back to **A**. Let go of **A** → nothing.

![Key groups](screenshots/groups-dark.png)

Key groups **always run in the Test bench**. On your **real keyboard** they act **only in the apps
you allow** with an App rule — everywhere else, live input gets one-to-one remaps only.

## Try it in the Test bench

The **Test bench** shows what your setup does without touching your real keyboard. Press **Start
test**, then press keys (or click them on the diagram) and watch the inputs, the outputs and any
conflicts, as a trace or a list. It reads keys **only while the test is focused and running**, and
never stores what you type; the history clears when you leave.

![Test bench](screenshots/test-bench-active-dark.png)

## App rules and foreground switching

**App rules** choose what SnapKey does in specific apps. While remapping is on, SnapKey looks at the
program in the foreground by its file name and applies the matching rule automatically.

1. Open **App rules** and add an app by its program file name, like `game.exe`.
2. Choose **Block** SnapKey there, or **Run a profile**.
3. For a profile, optionally let its **key groups act live** in that app.

| In front | Remaps | Key groups |
|---|---|---|
| no rule | your active profile | off |
| Run profile | that profile | that profile's, if "Apply key groups live" is on |
| Block | off — every key passes untouched | off |

The list is entirely yours; nothing is locked. Some executables show a short advisory (for example,
a note that a publisher prohibits input assistance) — it is informational only and never blocks a
rule. When the engine is running, the **Front app** line shows which rule is active right now.

![App rules](screenshots/app-rules-dark.png)

## Profiles, import and export

**Profiles** hold a set of remaps and key groups; keep up to 32, with one active. Duplicate, rename
and switch between them, and **export** or **import** your whole configuration as JSON.

**Migrating from v3?** Import your v3 `config.json` and pick the keyboard layout you used — v3 stored
virtual-key codes, whose physical key depends on the layout. Groups become *last pressed* groups;
delay settings and the old Keyboard Mode switch are intentionally dropped and listed in the report.
Migration never changes your original file.

## Turn remapping on

Remapping is off by default. In **Remapping**, press **Turn on** and confirm the one-time consent
note. The session engine then runs using a documented low-level keyboard hook, applying your active
profile's remaps (and any app rules) until you turn it off or quit.

There is also an optional **system-wide remap** that writes the documented `Scancode Map` registry
value. It needs administrator rights, takes effect after a restart, and **stays in place until you
clear it** — even if the app is closed or uninstalled. Clear it before uninstalling.

## Privacy, in short

- No network access, no telemetry, no account.
- Typed text is never stored or logged; only physical key codes are handled.
- The Test bench reads keys only after you start a test, in its own window.
- Diagnostics are opt-in and kept in memory; they hold counters and timings, never key content.
- Nothing is concealed: injected input keeps its `LLKHF_INJECTED` flag, and the app makes **no
  claim** that it works with online games or is safe from bans. Many games prohibit such tools —
  check each game's rules.

Full detail is in [PRIVACY.md](PRIVACY.md).

## About the mark

The SnapKey mark is a rounded key frame holding a stepped signal — the shape reads as an **"S"** and
as a **rising key edge**, a nod to the instant, no-delay resolution the app is built on. In the app,
the frame takes the ink colour and the step the output-channel accent, so the mark follows the
theme. The source SVGs live in [brand/](brand/).
