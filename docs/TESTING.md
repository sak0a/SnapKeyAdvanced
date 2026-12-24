# Testing

## Lanes

| Lane | Command | Runs in CI | Real input or system changes |
|---|---|---|---|
| Core: validation, migration, simulator | `cargo test -p snapkey-core` | Windows and Linux | No |
| All offline Rust tests | `cargo test --workspace` | Windows | No |
| Frontend unit tests | `pnpm test` | Windows | No |
| UI tests with the mock backend | `pnpm test:ui` | Windows | No |
| Native tests | `cargo test -p snapkey-platform --features native-tests --test native` | **Never** | **Yes** |
| Manual checklist (below) | installed build | Never | Yes |

The simulator tests check group resolution on synthetic events. UI tests run in a plain browser
against the mock backend, so they say nothing about the hook, tray, dialogs or installer. Key
groups always run in the test bench and simulator; on live input they apply only in the apps a
user allows with an App rule.

Before the first UI test run: `pnpm exec playwright install chromium`.

Run native tests only on purpose, on your own interactive Windows desktop. Close other remapping
tools and games first, and do not type while the tests run.

## Manual Windows checklist

Record the commit, Windows version, display scaling and physical keyboard layout.

### Window and resizing

- [ ] At the minimum window size, nothing is clipped or unreachable.
- [ ] Maximize, snap to half and quarter screen, and restore.
- [ ] Display scaling 100%, 150% and 200%; move between monitors with different scaling.
- [ ] The keyboard view stays legible and the page scrolls where needed.

### Layouts

- [ ] QWERTY, QWERTZ and AZERTY change the legends only; saved bindings keep their physical keys.
- [ ] With the matching Windows input language, a binding made by clicking a key affects that
      physical key.
- [ ] Extended keys are distinct: right Ctrl and Alt, arrows versus numpad, numpad Enter.
- [ ] `IntlBackslash` works on an ISO keyboard.

### Session engine

- [ ] A fresh start shows the engine stopped.
- [ ] Start requires an explicit action; a simple remap and a two-key swap work in Notepad.
- [ ] Saving while running applies the new bindings; no key stays stuck.
- [ ] Stop and Quit restore normal input, also when a remapped key is held at that moment.
- [ ] With no app rule in front, live input gets one-to-one remaps only; key groups do not resolve.

### App rules and foreground switching

- [ ] Adding a rule by exe (e.g. `notepad.exe`) with action Block stops all remapping while that
      app is in front; other apps are unaffected.
- [ ] A rule with action Run profile applies that profile's remaps in the named app.
- [ ] With "Apply key groups live" on, opposing-key resolution works in that app and nowhere else;
      with it off, only one-to-one remaps apply there.
- [ ] Switching between apps updates the "Front app" line (App rules and Remapping views) and the
      active-remap count, releasing held mapped keys on each switch.
- [ ] A disabled rule has no effect; deleting a profile removes or disables rules that referenced it.
- [ ] The advisory note for a listed exe (e.g. `cs2.exe`) is informational only, does not block
      creating or enabling the rule, and can be dismissed.
- [ ] Nothing claims the tool is undetectable or ban-safe; injected input keeps its injected flag.

### System-wide remap

Use a virtual machine or a test PC. Export the `Keyboard Layout` registry key first.

- [ ] Apply asks for consent and reports a pending restart; after restart the remap is active.
- [ ] Clear removes it after another restart.
- [ ] Entries written by another tool are reported and not silently overwritten.
- [ ] Declining or lacking administrator rights gives a clear error and changes nothing.

### Accessibility

Keyboard only (no mouse):

- [ ] Every control is reachable with Tab, Shift+Tab, arrows, Enter and Space.
- [ ] Focus is always visible and follows a logical order.
- [ ] Dialogs take focus, close with Escape and return focus.
- [ ] The test view does not trap focus.

Narrator (Win+Ctrl+Enter):

- [ ] Controls and keys on the keyboard view have meaningful names and states.
- [ ] Errors, engine state changes and test results are announced.
- [ ] No information is conveyed by colour alone, including group colours.
- [ ] Reduced motion (app setting and Windows setting) and high contrast remain usable.

### Configuration and migration

Back up your config folder first.

- [ ] First run creates the default profile with the two example groups, no bindings and no app rules.
- [ ] Import `legacy/config.json` with QWERTY, then an AZERTY example with AZERTY (VK 81 `Q`
      becomes physical `KeyA`).
- [ ] The report lists the dropped delay settings and `use_keyboard`; the source file is unchanged.
- [ ] Unknown key codes are reported, not fatal.
- [ ] Invalid JSON, unknown fields and duplicate ids are rejected with a readable error, and the
      current configuration is kept.
- [ ] Saving, resetting and importing leave a timestamped backup.
- [ ] Export, reset, then import restores the same configuration.

### Tray and single instance

- [ ] With close to tray on, closing hides the window and the tray restores it.
- [ ] With it off, closing quits and removes the tray icon.
- [ ] Starting and stopping the engine from the tray updates the window.
- [ ] Start minimized works.
- [ ] Launching a second time focuses the first instance and adds no second tray icon.
- [ ] After signing out and in, the app has not started by itself.

### Idle CPU and memory

Use an installed release build. Include the WebView2 child processes: the main process alone
understates memory. Measure three states, each after 2 minutes idle without input: window open,
hidden in the tray with the engine stopped, and hidden with the engine running.

In PowerShell, set `$name` to the app's process name as shown in Task Manager's Details tab:

```powershell
$name = 'snapkey-advanced.exe'
function Get-Tree {
  $all = Get-CimInstance Win32_Process
  $ids = @($all | Where-Object Name -eq $name | ForEach-Object ProcessId)
  for ($i = 0; $i -lt $ids.Count; $i++) {
    $ids += @($all | Where-Object { $_.ParentProcessId -eq $ids[$i] -and $ids -notcontains $_.ProcessId } |
      ForEach-Object ProcessId)
  }
  Get-Process -Id $ids
}
$before = (Get-Tree | ForEach-Object { $_.TotalProcessorTime.TotalSeconds } | Measure-Object -Sum).Sum
Start-Sleep -Seconds 60
$tree = Get-Tree
$after = ($tree | ForEach-Object { $_.TotalProcessorTime.TotalSeconds } | Measure-Object -Sum).Sum
'CPU % of all cores: {0:N2}' -f (($after - $before) / 60 / [Environment]::ProcessorCount * 100)
'Private memory MB : {0:N0}' -f (($tree | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB)
'Working set MB    : {0:N0} (counts shared pages more than once)' -f (($tree | Measure-Object WorkingSet64 -Sum).Sum / 1MB)
```

- [ ] Record the numbers for all three states and compare with the previous build. Idle CPU should
      be close to zero.

### Installer and uninstaller

- [ ] Install on a clean Windows VM, including one without WebView2 if available.
- [ ] Verify the SHA-256 checksum of a released installer.
- [ ] Start menu entry, icon and version are correct.
- [ ] Installing over an older v4 build keeps the configuration.
- [ ] Uninstall while the app runs is handled cleanly.
- [ ] Uninstall removes program files and shortcuts; note which user data remains.
- [ ] A cleared system-wide remap leaves nothing behind in the registry.
