# Privacy

This describes the behaviour v4 is required to have (see [CONTRACT.md](CONTRACT.md)). A deviation
is a bug; report it as described in [SECURITY.md](../SECURITY.md).

## Network and telemetry

The app has no telemetry, no analytics, no update check and makes no network requests.

Two things outside the app's own code can use the network: the installer may download the
Microsoft WebView2 runtime if it is missing, and Windows maintains WebView2 according to
Microsoft's own settings and privacy terms.

## Keyboard input

- **Session engine (off by default).** While it runs, Windows passes every key event to the hook
  so that the app can look the key up in the active profile's bindings. Events are handled and
  discarded. No key content is stored, logged or sent anywhere.
- **Test view.** Physical key codes are handled only while the test view is focused and you have
  started a test. They are not saved.
- **Typed text** is never stored or logged.

## Diagnostics

Diagnostics are off by default, opt-in, and held in memory only; they are gone when the app exits.
Engine statistics are counters (events seen, events remapped) and, when diagnostics are enabled,
hook timings. They never include which keys were pressed.

## What is stored on your computer

- The configuration file: settings, profiles, bindings and key groups.
- Timestamped backups of the configuration, made before it is overwritten.
- Files you export.
- If you apply a system-wide remap, the `Scancode Map` value under
  `HKLM\SYSTEM\CurrentControlSet\Control\Keyboard Layout`.

Use **Open config folder** in the app to find the files. Delete them to remove your data; clear
any system-wide remap in the app first.
