<div align="center">

<img src="brand/logo-mark-accent.svg" alt="SnapKey Advanced" width="72" height="72">

# SnapKey Advanced — documentation

</div>

Start at the [project README](../README.md) for the overview and quick start. These docs go deeper.

## For everyone

- **[User guide](GUIDE.md)** — make a remap, understand key groups (last / first / neither), set up
  App rules and foreground auto-switching, use profiles, turn remapping on, and what stays private.
- **[Privacy](PRIVACY.md)** — exactly what key input is handled, what is stored on your computer,
  and the app's no-network, no-telemetry stance.

## For building and contributing

- **[Architecture & contract](CONTRACT.md)** — the authoritative product boundaries, the config v4
  schema and validation rules, and the full IPC surface. Read this before changing behaviour.
- **[Testing](TESTING.md)** — the test lanes (offline Rust, frontend unit, UI with a mock backend,
  opt-in native) and the manual Windows checklist.
- **[Contributing](../CONTRIBUTING.md)** and **[Security](../SECURITY.md)** — how to help and how to
  report problems.

## Reference

- **[Screenshots](screenshots/)** — current UI in light and dark themes, used by the README and the
  guide.
- **[Brand](brand/)** — the logo mark, its accent variant and the horizontal lockup, as
  hand-authored SVG. See the mark's story in the [User guide](GUIDE.md#about-the-mark).

> The honest boundaries are the same everywhere: documented OS facilities only; one-to-one remapping
> by default; key groups live only where you allow them; injected input is not concealed; no
> ban-safety or game-compatibility claims; no telemetry or network access. If any doc and
> [CONTRACT.md](CONTRACT.md) disagree, the contract wins.
