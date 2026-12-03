---
name: qol-tray-rust
description: Use when working on qol-tray's Rust backend - plugin system, daemon supervision, hosted settings surfaces, IPC/runtime endpoints, feature modules, shared qol-* crate placement, cross-platform strategy pattern, tokio concurrency and thiserror/anyhow error handling. Use when modifying files under src/plugins/, src/settings_surface/, src/daemon/, src/runtime/, src/features/, src/sync/, src/menu/, src/tray/, src/app/, src/updates/, or src/profile/, or when adding socket/HTTP endpoints, wiring a new feature module, touching Cargo.toml dependencies, deciding whether logic belongs in qol-tray or a shared qol-* crate, or reviewing Rust concurrency and error-handling patterns in qol-tray.
---

# qol-tray Rust Backend Reference

Pairs with `qol-tray:qol-tray-core` for the app model and plugin contracts. This skill holds the tray-specific Rust rules: plugin isolation, boot phases, IPC roles, concurrency and error-handling idioms, and the review order.

## Layout

Derive the module inventory from `src/lib.rs`, the binary declarations in `Cargo.toml`, and the source tree; this skill is not a snapshot of which feature directories exist. The layout rules (only `main.rs` and `lib.rs` at the tray's source root, `name/mod.rs` never beside `name.rs`, one OS module form per `platform/` directory, no catch-all directories, stable re-exports when moving a public module) are owned by `qol-project:qol-arch-code`, "Rust module and directory hygiene". Platform-specific behavior lives behind feature-owned strategies in a `platform/` sub-module, never as `#[cfg(target_os)]` scattered through feature code: `qol-project:qol-arch-code` owns that pattern, and `qol-project:qol-arch-cross-platform` the symbol hygiene that keeps every OS building.

`build.rs` is compile-time only (asset embedding, version stamping); runtime behavior belongs under its owning source capability.

## Plugin system

Plugins are separate binaries, not dynamic libraries:
- Each plugin is its own Cargo package under `plugins/` with its own daemon process.
- It talks to the tray over local sockets and HTTP (see "IPC roles" below).
- It declares its contract in `plugin.toml`, `qol-config.toml` and `qol-runtime.toml`, whose schemas live in `qol-plugin-api` and `qol-config` (`qol-tray:qol-tray-core`).
- In dev mode, linked plugins rebuild and restart their daemon on change.

Invariants to preserve when touching plugin-system code:
- **Isolation** - a panic in a plugin must never take down the tray.
- **Hot-reload** - linked plugins detect rebuilds and restart cleanly.
- **Contract versioning** - `qol-plugin-api` is a public surface; keep it backwards-compatible.

## Shared qol-* crates

Before adding functionality directly into qol-tray, check whether a shared crate under `libs/` owns it: `qol-project:qol-shared-libs` owns the discovery steps and the placement decision. If code belongs in a shared lib, put it there. qol-tray should not become a dumping ground for logic other consumers need.

## Error handling

- `thiserror` for library-style errors with named variants.
- `anyhow` only at the application boundary (main, CLI parse, top-level request handlers).
- No `.unwrap()` / `.expect()` in production paths. Reserve for tests and genuinely-infallible contexts (literal constants, post-validation state).
- `?` propagation; avoid `match err { ... }` ladders when the pattern is just propagation.
- Map internal errors to friendly messages at the IPC/UI boundary; internal errors stay rich.

Workspace-wide error rules (where to log, `.expect()` on runtime operations) are in `qol-langs:rust-conventions`, "Error Handling".

## Concurrency

- Tokio for I/O-bound work; `std::thread` for CPU-bound.
- Shared state: prefer `tokio::sync::{mpsc, oneshot, watch}` over `Arc<qol_sync::Mutex<T>>`.
- When a lock is unavoidable, take it from `qol_sync` (`Mutex`, `RwLock`, `Condvar`), whose lock calls return the guard and recover a poisoned lock, because `qac lint` refuses the std locks outside tests.
- Keep lock scope narrow and **never** hold a guard across `.await`; the tray's `clippy.toml` names `qol_sync::MutexGuard`, so clippy still flags it.
- Cancellation: explicit via `CancellationToken` or dropped senders, never ad-hoc `AtomicBool` flags.
- Track every `tokio::spawn` `JoinHandle`. Detached unbounded tasks are how leaks and zombie daemons happen.

## Background loops: event-driven, not polled

qol-tray runs as an always-on tray daemon. Its background loops (hotkey listener, daemon supervisors, watchdogs, file watchers, sync pollers) share the user's machine with whatever they are doing right now: a game, a build, a render, a meeting. On a fullscreen 3D game with input exclusivity, idle wakeups serialize against the game's input loop and produce visible lag, even when `top` shows nothing.

The general rule (idle cost is zero, block on events, no `try_recv` + sleep loops, render-rate ticks only while a surface is visible) is owned by `qol-langs:rust-conventions`, "Idle cost is a feature". In the tray, additionally:

- **If polling is genuinely required** (no event API exists, or plumbing one is unjustified), sleep at least 1 second AND gate the polled work behind "is this needed right now" (only while a relevant UI surface is open, or only while a daemon socket is known-down).
- **Doctor / heal loops** wake on event triggers (`mark_needed`), not on a clock. If you reach for `tokio::time::interval` in a doctor path, ask whether the trigger should fire on demand instead.

When reviewing background code, the question is not "is this fast?" but "does this run *at all* when the user is not doing anything?". If yes, redesign.

## Boot path: phases and ordering

Boot runs in three ordered phases, and `src/app/mod.rs` owns the order; read it, not a list:

1. **Pre-tokio (synchronous, main thread)** - flag and subcommand handling, logging, the already-running probe, and the migration **pre-flight** (`qol_migrations::run_pre_flight`), which runs *before* housekeeping: housekeeping is cleanup, not "the migrations".
2. **Tokio multi-thread (`block_on` async init)** - everything async: plugin load, the servers, the feature registry, hotkey capture, the daemon supervisor, and the post-auth migration pass (`run_post_auth_if_authed`), spawned so it never blocks.
3. **Main thread (after init returns)** - `TrayManager::new` then the native OS event loop.

New startup work goes in the phase that matches its dependency, not wherever is convenient. Data migrations are pre-flight (phase 1) or post-auth (phase 2) - never folded into housekeeping (`qol-tray:qol-tray-data-migrations`).

## Boot path: never block on networked I/O

The tray daemon, plugin loading, and `TrayManager::new` must never `await`
on anything that can hang on a remote service. Forbidden on the boot path:

- Cloud profile pulls (GitHub roundtrips, etc.)
- Update checks beyond their existing short connect timeout
- Plugin marketplace metadata fetches
- Any HTTP/socket call without a hard short timeout

Wrap remote work in `tokio::spawn` so the daemon comes up immediately and
the network call completes in the background. Verify the current launch-sync
dispatch under `src/app/` before changing this boundary.

A launch blocked for seconds behind a single failing remote call is unacceptable.
If a feature truly cannot proceed without a network result, surface that
as a non-blocking status the user sees, not as a startup stall.

## IPC / runtime endpoints

UI ↔ backend communication lives in `src/runtime/`. When adding an endpoint:
- Define request/response shapes as serde-friendly structs with explicit `#[serde(rename_all = ...)]` if the UI expects a specific casing.
- Keep the handler thin. Business logic belongs in a feature module or shared crate - the runtime layer is transport only.
- Match existing URL/path conventions (`/api/<area>/<resource>`).
- Return structured errors, not stringly-typed ones. Let the serializer render them.

## IPC roles

The channel inventory (direction, transport and source of truth for each) is `docs/plugin-contract.md`, "Channel inventory", and picking a channel for new communication is `qol-project:qol-arch-channels`. The roles that are easy to conflate:

1. **axum HTTP** (`127.0.0.1` on `qol_conventions::DEFAULT_PORT`) - the `qol dev` dashboard, the `qol-tray exec` CLI, and the plugin-store API. The CLI does *not* speak a plugin's socket directly; it POSTs to axum, which dispatches onward.
2. **desktop-state socket** (`QOL_TRAY_STATE_SOCKET`) - plugin daemons read monitor, cursor and focus state there and push notifications, status and focus requests to the host. It is never the path a host action reaches a plugin.
3. **per-plugin daemon socket** (each `plugin.toml` `daemon.socket`) - the plugin RPC; tray and axum dispatch actions here.

The native settings host's singleton socket is internal process control, not another host/plugin channel: `qol-project:qol-arch-channels` and `qol-project:qol-plugin-gpui-surfaces` own that rule.

**EventBus is broadcast, not a dispatch path.** `EventBus` is a `tokio::sync::broadcast` of `DaemonEvent`s - *outbound* state-change notifications from the daemon to subscribers (tray menu, dashboard SSE). Tray clicks never publish to it. A click flows on the request side (native menu callback → menu router → action executor → one-shot subprocess or plugin socket); the bus only appears on the response side, e.g. the tray re-subscribes to rebuild its menu on `PluginsChanged`. When wiring a feature, ask "is this an outbound state change (bus) or a request dispatch (router/socket)?" - they are never the same edge.

## Feature modules

Each cross-cutting feature under `src/features/` is self-contained:
- Public surface is a small facade.
- Internals are private - don't leak internal state types into the facade.
- If a feature grows beyond a single file, extract a sub-module with its own error type and tests.

## Build and release

- A plugin's `Cargo.toml` and `plugin.toml` versions stay in lockstep; the tests workflow's "Plugin manifest versions agree" step fails on drift.
- The versioner bumps versions; release units, the bump commit and tagging are `qol-tray:qol-tray-release-flow`.
- Feature flags live in `apps/tray/Cargo.toml` `[features]`; `default` is empty and `dev` gates dev-only code (dev-link resolution, the `/api/dev/*` routes).

## Verification

Builds, tests and clippy run in CI on the pull request, never on the user's machine: `qol-workflow:qol-monorepo-rules`, "CI builds and tests". Locally run only what compiles nothing, such as `cargo fmt`. Do not report Rust work complete until CI passes.

## Review checklist

When reviewing Rust PRs in qol-tray, evaluate in order:
1. **Idiomatic Rust** - `?` over match ladders, iterators over hand-rolled loops, correct borrowing, no stray clones.
2. **Cross-platform** - new platform-specific code behind a trait, no scattered `#[cfg]`.
3. **Error handling** - `thiserror` for libs, `anyhow` at the boundary, no `.unwrap()` in production.
4. **Concurrency safety** - no locks across `.await`, no detached unbounded tasks, no data races.
5. **Deep modules** - hidden complexity behind clean APIs; no shallow wrappers that just forward.
6. **Shared-lib placement** - is this in the right crate? Would another plugin reuse it?
7. **Testability** - pure logic extractable and testable without tokio/platform deps.
