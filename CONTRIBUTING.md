# Contributing

Read [docs/CONTRACT.md](docs/CONTRACT.md) first. Its product boundaries are not negotiable:
changes that add live-input group resolution or timing, randomized delays, concealment, drivers,
anti-cheat interaction, automation, telemetry, network access or auto-start will not be accepted.

No license has been chosen for this repository yet, so ask before investing in a large change.

## Before opening a pull request

Branch from `master`, keep the change focused, and run:

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
pnpm lint
pnpm typecheck
pnpm test
pnpm test:ui
pnpm build
```

On a fresh clone, run `pnpm build` before the Cargo commands: the Tauri crate needs the built
frontend. For UI tests, install the browser once with `pnpm exec playwright install chromium`.

- `snapkey-core` must stay free of OS dependencies, and `snapkey-platform` must still compile on
  Linux.
- Tests that install a real hook or change the system must be `#[ignore]`d.
- A change to the config format or IPC shapes needs an update to the contract and schema.
- For changes to native behaviour, go through the relevant parts of
  [docs/TESTING.md](docs/TESTING.md).
