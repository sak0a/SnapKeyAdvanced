# Click stress test in the real window

Runs the click tour of `tests/ui/clicks.spec.ts` against the real app through WebView2's
debugging port: `pnpm tauri build --no-bundle`, then
`node tests/native-ui/stress.ts [exe] [rounds] [scale] [screenshot.png]`
(for example `node tests/native-ui/stress.ts target/release/snapkey-advanced.exe 6 2.5`).

Not part of CI. It quits a running SnapKey Advanced, uses a fresh configuration and puts yours
back afterwards. It never turns remapping on.
