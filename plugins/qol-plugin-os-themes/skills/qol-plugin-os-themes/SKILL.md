---
name: qol-plugin-os-themes
description: Use when working on the qol-tray OS themes plugin. Covers cursor effects, native theme control, daemon lifecycle, target-specific adapters, config contracts, and settings integration.
---

# qol-plugin-os-themes

OS Themes owns reversible desktop appearance behavior and cursor effects. Feature and platform availability comes from the checked-out manifest, adapters, and tests; do not maintain a roadmap or support table in this skill.

## Contract sources

Contract files follow `qol-project:qol-shared-libs`, section "Plugin contract ownership". Update a referenced action name across the manifest, runtime contract, config contract, and dispatcher together, and run contract validation rather than copying those values here.

## Source ownership

| Path | Responsibility |
|---|---|
| `src/main.rs`, `src/cli.rs` | Thin entrypoint and the headless command surface with doctor registration. |
| `src/app/` | Action routing, daemon orchestration, and the socket lifecycle boundary. |
| `src/config/` | Config loading and typed values. |
| `src/cursor/control.rs` | Platform-neutral cursor capability contract. |
| `src/cursor/platform/` | Target-selected cursor implementations and typed-error fallbacks. |
| `src/theme/` | Platform-neutral theme actions. |
| `src/theme/platform/` | Target-selected desktop theme adapters and typed-error fallbacks. |
| `src/session/` | Restoring the host's pre-qol theme and cursor state on exit and recovering it after an abnormal exit. |
| `src/platform/` | OS services shared by several capabilities, such as the session store. |
| `src/doctor/` | Read-only checks with target-selected probes. |

Keep cfg selection in each capability's `platform/mod.rs`. Use directory-form modules for every OS implementation because supported adapters own private children. App/config code must call the capability boundary without target gates. The general layout rules are in `qol-project:qol-arch-code`, section "Rust module and directory hygiene".

## Common changes

**Add a cursor effect:** define platform-neutral behavior under `src/cursor/`, implement each supported adapter under `cursor/platform/`, expose settings through `qol-config.toml`, and keep unsupported targets as typed errors.

**Add a theme action:** add the action contract first, implement the capability in `src/theme/`, and preserve the host desktop state needed to reverse the change when the daemon exits.

**Change detection or animation tuning:** edit the config contract and typed config together. Defaults and ranges belong only in `qol-config.toml`; tests should consume or validate that source.

**Expand platform support:** add a real adapter, target-scoped dependencies, and platform verification before changing `plugin.toml`. A compiling stub is not user-facing support.

## Invariants

- Every host mutation is reversible and cleanup runs on normal exit and error paths; its lifetime follows `qol-project:qol-mission`, section "Architecture contract".
- Native implementations stay behind cursor/theme capability boundaries.
- Unsupported operations return typed errors (`qol-project:qol-arch-code`, section "Stubs for unsupported OSes").
- Platform availability is declared only after runtime behavior is verified on that platform.
- Missing permissions or desktop APIs surface as actionable errors.
- Settings are host-rendered from the contract (`qol-project:qol-plugin-gpui-surfaces`, section "Contract settings are host-owned"); no plugin-local native settings window.

## Verification

The checks in `qol-project:qol-arch-code`, section "Verification matrix", and `qol check` run in CI for every target `plugin.toml` declares (`qol-workflow:qol-monorepo-rules`, section "CI builds and tests"). Runtime appearance claims need evidence from the actual desktop adapter, including cleanup after exit, from the pull request's CI build or a guest (`qol-workflow:qol-monorepo-rules`, section "Runtime behavior verifies on a CI build").
