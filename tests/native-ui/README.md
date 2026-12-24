# Tests in the real window

They drive the real app through WebView2's debugging port, after `pnpm tauri build --no-bundle`:

- `node tests/native-ui/stress.ts [exe] [rounds] [scale]` runs the click tour of
  `tests/ui/clicks.spec.ts`, for example
  `node tests/native-ui/stress.ts target/release/snapkey-advanced.exe 6 2.5`.
- `node tests/native-ui/window.ts [exe] [screenshot.png]` checks our own title bar: minimize,
  maximize, restore, close to tray, reopen, dragging, resizing by the edges and Alt+F4. It moves
  the real mouse for a few seconds, so leave it alone meanwhile. The screenshot is taken by
  Windows (`PrintWindow`), not by the page.

Not part of CI. They quit a running SnapKey Advanced, use a fresh configuration and put yours
back afterwards. They never turn remapping on.
