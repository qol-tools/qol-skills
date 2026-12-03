---
name: rust-conventions
description: "Use when writing Rust in this workspace: how Rust code should be written here. Workspace-specific style and gotchas (error handling, filesystem, process management, cross-platform code layout), NOT a generic Rust reference. For canonical Rust/library docs, use context7 instead. Plugin-specific and qol-tray-specific Rust gotchas live in their own skills (`qol-plugin-*`, `qol-tray-core`, `qol-tray-rust`, `qol-arch-code`, `qol-arch-cross-platform`)."
---

# Rust Guidelines

## Cross-Platform Support

Platform-specific code lives behind a `platform/` facade, never as `#[cfg(target_os)]` in business code. The rules are owned elsewhere:
- code layout and the strategy pattern: `qol-project:qol-arch-code`
- symbol and import hygiene that prevents `dead_code`/`unused_imports` errors on other OSes: `qol-project:qol-arch-cross-platform`
- the CI/release workflow contract and target-scoped dependencies: `qol-project:qol-arch-cicd`

## Type Safety

- **Newtypes for domain concepts** - `struct PluginId(String)`, not raw `String`.
- **Make invalid states unrepresentable** - model state machines with enums, not
  a bool flag plus an optional field that only means something when the flag is set.
- **Parse, don't validate** - parse into validated types at the boundary and use
  those types internally, instead of re-checking a raw value at every call site.
- **Exhaustive matching** - match all enum variants explicitly. No `_ =>` arm, so
  the compiler catches every new variant.
  - A wildcard is not a style preference: it converts a compile error into a
    silent runtime default. Enumerating the remaining variants by name
    (`View::Logs | View::Trace | ... => ...`) costs one line and keeps the guard.
  - This applies to helper functions extracted out of a match just as much as to
    the match itself. Refactoring a `match` into a function is the most common
    way a wildcard sneaks in and a guard is lost.
  - qac denies a new `_ =>` arm in a match over an enum the workspace declares;
    "Enforcement: enum match guard" in `qol-project:qol-arch-code` has the shape.

## Probes run in release

A probe runs in every build ("Output: log, trace, command output" in
`qol-project:qol-arch-code`), so keep its arguments cheap: no clones of large
state, no I/O, no per-frame allocations. Do not `cfg`-gate a probe-only local
or helper unless the probe call itself is gated too, or the release build
fails on an unresolved name. A gated probe records nothing in prod, so leave a
probe ungated when its step should show up in an incident file.

## Error Handling

- `.expect()` is acceptable for compile-time invariants (embedded assets)
- `.expect()` is NOT acceptable for runtime operations (file paths, config dirs)
- Return `Option` or `Result` and let callers decide how to handle
- Log errors at the point of failure, not just at the top level

## Process Management

1. Stop a child gracefully before force: SIGTERM first (Unix), a grace period,
   then SIGKILL only if it does not respond. `qol-process` does this
   (`terminate_owned`, `terminate_pid`, `terminate_group` with a grace).
2. Use `qol-process` for detached spawning, PID liveness, termination
   escalation, waiting, and child reaping; do not duplicate process-group,
   `kill`, `waitpid`, or Windows process-handle plumbing in apps and plugins
3. Keep raw platform signaling capability-local only when a non-standard signal
   such as SIGINT is part of the external program's protocol
4. Find an external tool with `qol_process::locate` (PATH, then the OS system
   dirs), `locate_with` (adds known install paths last) or `locate_privileged`
   (known absolute paths only, for pkexec, apt-get, brew). Never write a local
   PATH scan or a wrapper around them. Spawn with `qol_process::command(tool)`
   so the spawn reaches the same binary a presence check found; a bare
   `Command::new(tool)` searches PATH only and misses system-dir hits

## Filesystem

- Use `std::path::PathBuf` and `Path` for all file operations
- Never hardcode `/tmp`. qol's own files go under `qol_config::runtime_dir()` or `qol_config::data_subdir()`; `env::temp_dir` is owned by `qol_config` (the `temp folder` entry of the owner guard, "Enforcement: owner guard" in `qol-project:qol-arch-code`)
- `Path::exists()` returns `false` for broken symlinks - use `symlink_metadata().is_ok()` to detect symlink existence
- Use `qol-fs::{atomic_write, atomic_write_durable}` for regular file-content
  replacement; never hand-roll sibling temp writes and renames. Binary swaps,
  directory promotion, and no-clobber creation stay capability-local.
- Move a file with `qol_fs::move_file`: it renames, and across filesystems
  copies into a temporary sibling and renames that into place, so a failed
  copy never leaves a truncated target. Never hand-roll a rename with an
  `fs::copy` fallback.

## Performance

- Use appropriate data structures (HashMap for lookups, Vec for iteration)
- Avoid cloning large data structures unnecessarily
- Profile before optimizing
- Batch operations when possible; a redraw follows the frame loop (`qol_frame_pacing`), never a typed frame period ("Enforcement: frame period guard" in `qol-project:qol-arch-code`)

### Idle cost is a feature

Background threads, supervisors, watchers, listeners (anything always-on) MUST be free-when-idle, not just cheap. Wakeups themselves cost the user.

- **Event-driven by default.** Block on the source: `crossbeam_channel::select!`, `tokio::select!`, `Receiver::recv()`, `inotify`, `signalfd`. Never `try_recv` + `thread::sleep`.
- **No `try_recv + sleep_ms` loops.** That is not polling, that is busy-waiting with rest periods. Replace with a blocking `select!` over every channel the loop cares about.
- **No `tokio::time::interval` in always-on paths** unless you need genuinely periodic side effects (heartbeat, render tick) AND the work is gated to "needed right now". An interval that fires while the UI is closed is a bug.
- **Sub-50ms `Duration::from_millis(...)` in always-on background code is a code smell.** Justify it or remove it. Render-rate work runs *only* while the surface is visible, and asks for the next frame instead of a timer ("Enforcement: timer loop guard" in `qol-project:qol-arch-code`).
- **One blocking primitive per loop.** If you have N event sources, use `select!` over all N. Do not poll one and block on another.

## Code Layout & Style

Early returns, shallow scopes and delegation to well-named functions are language-neutral: "Code Style" and "Single Responsibility" in `qol-workflow:coding-general`.
