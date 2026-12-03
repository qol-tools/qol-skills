---
name: qol-arch-code
description: Use when designing or refactoring Rust plugins/libs that need clean source ownership, cross-platform support, capability-specific backend splits, native GPUI placement, or headless-first CLI/plugin contracts. Defines plugin source-root hygiene, the src/ui/ presentation boundary, Rust module directory form, strategy-pattern compartmentalization (platform/ subfolders, trait + per-OS impls), capability-local backend boundaries, headless binary layering, mandatory help/doctor commands, what a plugin doctor command must report, and plugin doctor output contracts. Triggers on plugin directory structure, loose files under src/, module file-plus-folder hybrids, native GPUI placement, platform-specific code, multi-OS support, OS-named files, Linux X11/Wayland/compositor splits, headless CLI design, plugin runtime action design, doctor commands, output categories (log via `log::`, trace via `qol_runtime::probe!`, command output in `cli` modules; `println!`/`eprintln!`/`dbg!` outside them), or any time you see #[cfg(target_os)] sprawl. For symbol/import hygiene that prevents dead_code warnings under `-D warnings`, see `qol-arch-cross-platform`. For CI/release workflow contracts that enforce cross-platform builds, see `qol-arch-cicd`.
---

# qol-arch-code: Plugin and Cross-Platform Code Layout

For extracting confirmed components from a large module, follow the
[component extraction workflow](references/component-extraction.md). It provides
disjoint lane ownership, a deterministic scope/LOC checker, and preservation
review before the repository verification gate. Use it for structural extraction;
deduplication and behavior changes are separate objectives.

## Principle

**Don't sprinkle `#[cfg(target_os)]` through business code.** Compartmentalize platform differences behind a trait or struct facade, with one implementation per OS unless a specific feature capability has its own backend split. Business code calls the abstraction; cfg gates exist only at the wiring layer in `mod.rs`.

`target_os` is the first question, not automatically the final module boundary. Start from the feature capability. If it only needs OS primitives, keep one OS module form: `platform/linux.rs` inside an all-flat `platform/` directory, or `platform/linux/mod.rs` inside an all-directory `platform/` directory. If that capability must choose between runtime substrates with different contracts, model those as private backends behind the capability facade. The substrate split belongs next to the capability it implements, not as a global Linux taxonomy.

This makes the codebase:
- Compile on every host (no `compile_error!` blocking macOS devs)
- Easy to verify in CI on a matrix
- Clear about which behavior is genuinely platform-specific vs accidentally so

## Headless-first feature shape

Prefer applications and plugins that work as standalone headless tools first. The qol-tray integration should be an adapter over that tool, not where the feature's core behavior lives.

Layer Rust plugins like this:

```
plugin-name/
  src/
    main.rs              # tiny binary entrypoint
    lib.rs               # crate composition and public facade
    cli.rs               # optional argument parsing and command UX
    app/                 # long-running orchestration and daemon transport
    config/              # config model and config-specific actions
    ui/                  # native Rust/GPUI presentation
    <capability>/         # headless domain behavior owned by one capability
      mod.rs
      platform/          # OS strategy owned by that capability
    platform/            # only OS services shared across capabilities
```

The headless layer owns useful behavior: lifecycle, validation, state machines, file planning, domain errors, and testable pure helpers. Adapters own context: CLI args, plugin action ids, host-injected config, tray settings URLs, and user-facing presentation.

For plugins:

- Keep `plugin.toml` runtime actions mapped to CLI/API commands the binary also supports standalone.
- Load host-injected qol config only in the adapter layer; pass typed config into the headless API.
- Keep plugin action names out of domain modules unless they are genuine domain commands.
- Put system UI and OS APIs behind `platform/`; put qol UI URLs and manifest-specific behavior behind a `qol`, `plugin`, or `adapter` module when they are not generally useful CLI behavior.
- Do not force every command into one generic engine. Share primitives such as geometry, path planning, and state parsing; keep different lifecycles as explicit modules.

Good dependency direction:

```text
main.rs -> cli/plugin adapter -> headless feature API -> platform facade
```

Bad dependency direction:

```text
feature logic -> plugin action ids / tray settings / env contract
```

This keeps the tool useful from a terminal, script, test, or future host while still letting qol-tray consume the same API.

### Module layers

Every Rust module in a crate belongs to one layer, read from its path under `src/`.
This table is the one definition of the layers: the module layer rules in "Enforcement: module layers" read it from this file on every run, so a change here changes what they enforce.

<!-- module-layers:start -->
| Layer | Module names |
|---|---|
| adapter | `cli`, `app`, `daemon`, `runtime`, `doctor`, `qol`, `plugin`, `adapter` |
| presentation | `ui` |
| config | `config` |
| platform | `platform` |
<!-- module-layers:end -->

A module's layer is decided in this order:

1. `src/main.rs` and `src/lib.rs` are the crate root, which composes the crate.
2. A module whose top-level module (the first folder or file under `src/`) is an adapter name is in the adapter layer, at any depth, its own `platform/` included.
3. A module whose top-level module is a presentation name is in the presentation layer.
4. A module with a platform name anywhere in its path is in the platform layer.
5. A module whose top-level module is a config name is in the config layer.
6. Every other module is a capability.

Dependencies point down: the root composes the crate, the adapter and presentation layers call into capabilities and config, and platform code sits below the capability that owns it; a capability, config or platform module never reaches up into the adapter or presentation layer.
Adapters own context (arguments, action ids, host config and env, the daemon socket); capabilities hold behavior and take typed values.

## Rust module and directory hygiene

Every crate's `src/` root is a composition layer. Keep public facades and required entrypoints there; place implementation beneath the capability, adapter, or presentation boundary that owns it. The host has the strictest application root: `apps/tray/src/` contains only `main.rs` and `lib.rs`. Plugins allow only `main.rs`, `lib.rs`, and optional `cli.rs` at their source root. Ordinary libraries may keep stable public facade modules at the root, but implementation growth moves behind owned directories.

Rules for every Rust crate:

- A module with children uses `name/mod.rs`. Do not combine `name.rs` with a sibling `name/` directory.
- Within one `platform/` directory, use either flat OS modules or directory-backed OS modules uniformly. Never mix the two forms. When one OS adapter grows a second file, every sibling in that directory converts to the directory form in the same commit, even the ones that stay a single small file.
- Do not create catch-all `common/`, `helper(s)/`, or `util(s)/` source directories. Name the capability or architecture boundary that owns the code.
- Make ownership refactors path-only first. Repair module wiring and stable facade re-exports, verify behavior, and review semantic changes separately.
- Before moving code, derive the inventory from the source tree and module declarations. Do not copy a file list or count into a skill as maintained truth.

## Plugin-specific directory hygiene

The plugin `src/` root is a composition layer, not a dumping ground. Rust files directly under it are limited to `main.rs`, `lib.rs`, and optional `cli.rs`. Put implementation code under the capability, adapter, or presentation boundary that owns it.

Rules:

- `src/ui/` is compiled Rust presentation: GPUI windows, views, panels, toasts, and presentation state. There is no plugin-root web UI.
- Keep feature-specific OS code in `src/<capability>/platform/`. Use `src/platform/` only for an OS service genuinely shared by multiple capabilities.
- Keep dependency direction inward: entrypoint/adapter -> capability -> platform facade. Presentation may consume capability state; domain code must not depend on GPUI or qol-tray action ids.
- Preserve stable public paths with facade re-exports when callers depend on them.

Before changing a grown plugin, inventory direct `src/*.rs` files, native UI roots, platform directories, and every `name.rs` + `name/` hybrid. Classify each file by ownership before moving it. The canonical monorepo reference is `docs/plugin-layout.md`.

## Headless CLI contract

Every application/plugin binary is a standalone CLI first. `qol-tray` invokes that CLI; it does not own the feature.

Every binary must support:

```text
<binary> help
<binary> help <command-path>
<binary> <command-path> help
<binary> doctor
<binary> --json doctor
<binary> doctor --json
```

Rules:

- `help` is a real command, not only `--help`. `--help` may alias to `help`.
- `help` may appear as the first token for general/lookup help or as the final token for contextual help.
- `help <command-path>` and `<command-path> help` are equivalent.
- `help` in the middle of a command path is invalid. Reject it with guidance instead of guessing.
- Contextual help documents command intent, important flags, output behavior, and exit behavior.
- `doctor` is read-only, always. `qol-headless` treats the one token after `doctor` as a check id, so `doctor --fix` fails with ``Unknown doctor check `--fix` `` (`libs/headless/src/lib.rs`, `execute_doctor` and `selected_doctor_checks`). A repair is its own command (`apply_host_fix <fix-id>` is the shipped precedent), and the failing check carries that command in `.with_fix(...)` so the fix travels with the diagnosis.
- `--json` is a global output-mode flag, not a doctor-specific converter. It may appear before or after the command path.
- `--json` is valid only for commands that explicitly register a structured JSON interface.
- Reject `--json` before running a command that does not support structured output.
- `doctor` must support JSON because host doctor aggregation depends on it.
- A plugin that ships `doctor` declares it in its manifest capabilities; that declaration is what makes the host aggregate the plugin. Manifest validation rejects the declaration unless the plugin also declares a standalone `[runtime]` command to invoke.
- Normal human output goes to stdout; diagnostics, progress, and logs go to stderr.
- JSON mode prints parseable JSON to stdout and nothing else to stdout.
- Successful user cancellation (for example pressing Esc during selection) exits `0`; operational failures exit non-zero with an actionable message.

Examples:

```text
<binary> help doctor
<binary> doctor help
<binary> help config show
<binary> config show help
<binary> --json doctor
<binary> doctor --json
```

All are valid. `<binary> config help show` is invalid because `help` is in the middle.

Do not implement `--json` as "serialize whatever happened." A command supports JSON only when it declares a stable structured output contract:

```rust
Command::new("doctor")
    .run_human(run_doctor_human)
    .run_json(run_doctor_json)

Command::new("settings")
    .run_human(open_settings)
```

`qol-headless` owns the output-mode gate and should return a standard unsupported-output error for commands without a JSON handler.

Recommended universal commands:

```text
<binary> version
<binary> doctor
<binary> apply_host_fix <fix-id>
```

Command names should be explicit domain verbs. Host action ids map to CLI commands; they are not the domain model.

Good:

```toml
actions = { record = ["toggle"], settings = ["settings"] }
```

Avoid leaking tray semantics into the feature:

```text
recording.rs -> "tray record action fired"
```

Prefer:

```text
recording.rs -> toggle_recording(config)
```

Config precedence for standalone-capable plugins:

```text
1. explicit CLI flags
2. explicit --config path
3. host-injected qol config, when present
4. standalone user config
5. defaults
```

`doctor` should check at least:

```text
platform_supported
required_binaries
permissions
config_readable
runtime_dirs
external_services
```

`qol-headless` owns the serialized doctor contract - the report, per-check,
per-plugin, and aggregate types plus the status enum. Serialize those types
rather than hand-rolling the payload, and read that module for the
authoritative field set; the shape below only illustrates it:

```json
{
  "plugin_id": "qol-shot",
  "status": "ok|warn|fail",
  "checks": [
    {
      "id": "required_binaries",
      "status": "warn",
      "message": "ffmpeg is missing; non-MOV conversion is unavailable",
      "fix": "Install ffmpeg"
    }
  ]
}
```

`qol-tray doctor` invokes each installed plugin's `doctor --json` command and renders per-plugin results without hardcoding plugin-specific diagnostic logic in the host. The `qol` CLI's `doctor` command is a front door onto that same host aggregate, not a second implementation - keep new diagnostics in the host or the owning plugin so both entry points inherit them.

## Required structure

OS-specific code lives in a `platform/` subfolder. Two valid placements:

**Per-feature** (most common, when the platform surface is specific to one feature):

```
src/<feature>/
  mod.rs                 # feature API; calls platform::Platform
  platform/
    mod.rs               # cfg-aliased re-export of active impl
    linux.rs             # impl Trait for Platform
    macos.rs             # stub if unsupported
    windows.rs           # stub if unsupported
```

**Top-level** (when one platform surface is shared across the crate):

```
src/platform/
  mod.rs                 # cfg-aliased re-export of active impl
  linux.rs               # impl Trait for Platform
  macos.rs               # stub if unsupported
  windows.rs             # stub if unsupported
```

In both cases the OS-named files (`linux.rs`, `macos.rs`, `windows.rs`) sit inside a directory named `platform`. **Don't put OS files directly under a feature dir**: that's how cfg sprawl creeps back in over time. This is the default shape; only add deeper backend structure when a specific capability has genuinely different runtime contracts.

Use exactly one Rust module form per `platform/` directory:

```
platform/
  linux.rs              # flat form: no private OS child modules
  macos.rs
  windows.rs
```

or:

```
platform/
  linux/
    mod.rs              # directory form: OS impls may have private child modules
    x11_window_ops.rs
  macos/
    mod.rs
  windows/
    mod.rs
```

Never mix flat OS files and OS directories in the same `platform/` directory. `platform/linux.rs` next to `platform/linux/` is the worst case, but `linux/mod.rs` next to `macos.rs` is also forbidden. The mixed shape is legal Rust, but forbidden here because it hides ownership and makes future backend splits easy to misread. If the child module is a capability substrate rather than an OS-local helper, put it under the capability's `backends/` directory instead.

`platform/mod.rs`:

```rust
pub trait WindowOps {
    fn focus(&self, id: u64) -> anyhow::Result<()>;
    fn move_to_monitor(&self, id: u64, monitor: usize) -> anyhow::Result<()>;
}

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "windows")]
mod windows;

#[cfg(target_os = "linux")]
pub use linux::Platform;
#[cfg(target_os = "macos")]
pub use macos::Platform;
#[cfg(target_os = "windows")]
pub use windows::Platform;
```

Each `<os>.rs` exports a `pub struct Platform;` and `impl WindowOps for Platform`. (For trivial single-fn surfaces it's also fine to skip the trait + struct and just `pub(crate) use linux::install;`, see the simpler section below.)

Business code:

```rust
use crate::platform::{Platform, WindowOps};

let p = Platform;
p.focus(window_id)?;
```

**Zero cfg in business code.**

### Simpler shape: free functions + re-export

When the platform surface is a single static method, the trait + Platform struct is overhead. Free functions are an acceptable substitute:

```
src/<feature>/platform/
  mod.rs                 # cfg-aliased re-export of `install` (or whatever)
  linux.rs               # pub(crate) fn install(...) -> Result<()>
  macos.rs               # pub(crate) fn install(...) -> Result<()>  (stub)
  windows.rs             # pub(crate) fn install(...) -> Result<()>  (stub)
```

`mod.rs`:

```rust
#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "windows")]
mod windows;

#[cfg(target_os = "linux")]
pub(crate) use linux::install;
#[cfg(target_os = "macos")]
pub(crate) use macos::install;
#[cfg(target_os = "windows")]
pub(crate) use windows::install;
```

Same `platform/` subfolder rule applies. Use this shape when there's no shared mutable state to hang on a Platform struct.

## Capability-specific backends

Do not create a generic `platform/linux/{x11,wayland,...}` tree just because code runs on Linux. Split only inside the capability that owns the differing contract. Normal Linux-only code should stay in the OS module (`platform/linux.rs`, or `platform/linux/mod.rs` when that `platform/` directory uses directory form).

When one capability has multiple runtime substrates, keep the public feature API stable and put the backend split under that capability:

```
src/<feature>/
  mod.rs
  platform/
    mod.rs
    linux.rs          # selects/uses the capability backend when Linux-specific
    macos.rs
    windows.rs
  <capability>/
    mod.rs            # trait/facade, selection, fallback policy
    backends/
      <substrate_a>.rs
      <substrate_b>.rs
```

Examples:

```
src/preview/
  mod.rs
  provider.rs
  providers/
    x11_snapshot.rs
    wayland_portal.rs
    cinnamon_muffin.rs

src/service_control/
  mod.rs
  backends/
    systemd_user.rs
    dbus_session.rs
    process_probe.rs

src/light_bridge/
  mod.rs
  backends/
    zigbee2mqtt.rs
    http_daemon.rs
```

Backend names should describe the real boundary (`x11_snapshot`, `wayland_portal`, `systemd_user`, `mqtt_bridge`), not the OS by itself. Use this split only when contracts differ: lifecycle, permissions, dependencies, trace semantics, failure modes, or fallback behavior. Do not create sub-backends for trivial filename differences.

## Stubs for unsupported OSes

When a feature genuinely cannot work on an OS, **do not** use `compile_error!`: that breaks cross-compilation, blocks dev on other hosts, and breaks CI matrix builds.

Cover Linux, macOS, and Windows in the target-selection facade. Use either a
dedicated OS adapter or an explicitly selected `fallback` / `unsupported`
adapter. Every selected adapter exposes the same callable surface; adding a
callable to one adapter requires adding its real implementation or typed-error
stub to the others before adding the consumer.

Cover **every unlisted target** as well, with the complement cfg. The
linux/macos/windows-only facade compiles nowhere else: on FreeBSD, NetBSD, or
any other target the `Backend`/`Platform` re-export is undefined and the whole
crate fails to build. The house convention (qol-platform, qol-process, qol-fs,
qol-tray paths, window-actions, alt-tab capture) is a named `fallback` (or
`unsupported`) module re-exported under the complement cfg, returning the same
typed errors as the macOS and Windows stubs:

```rust
#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "windows")]
mod windows;
#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
mod fallback;

#[cfg(target_os = "linux")]
pub(crate) use linux::Platform;
#[cfg(target_os = "macos")]
pub(crate) use macos::Platform;
#[cfg(target_os = "windows")]
pub(crate) use windows::Platform;
#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
pub(crate) use fallback::Platform;
```

Verify the complement by checking the exotic target locally (`rustup target add
x86_64-unknown-freebsd`, then `cargo check`/`clippy --all-targets` for that
target): the exotic-target build also exercises the stub paths in dependency
crates, so it catches interface drift the three-OS matrix never sees.

Provide a stub impl that returns a typed error at runtime:

```rust
// platform/macos.rs (stub: feature genuinely unsupported on macOS)
use anyhow::{anyhow, Result};
use crate::platform::WindowOps;

pub struct Platform;

impl WindowOps for Platform {
    fn focus(&self, _id: u64) -> Result<()> {
        Err(anyhow!("plugin-foo: window focus is not implemented on macOS"))
    }
    fn move_to_monitor(&self, _id: u64, _monitor: usize) -> Result<()> {
        Err(anyhow!("plugin-foo: monitor movement is not implemented on macOS"))
    }
}
```

A question the platform could not answer is its own case, never a
success-shaped default. A listing may legitimately return empty, but "no
client installed", "the service did not answer", and "this OS cannot be
inspected" are not "everything is fine": model them as an explicit unknown
variant carrying the reason, and let the caller decide. `DoctorStatus` is
`Ok`, `Warn`, `Fail` only (`libs/headless/src/doctor/contract.rs`), so an
unknown maps to `Warn` naming what could not be read, never to `Ok`. A stub
that answers a health, capability, or readiness question with the healthy
value makes every unsupported host report success forever, which is the
silent failure the mission forbids.

When a fallback guard type (a `ProcessTreeGuard`, lock guard, or similar)
stands in for a real one, mirror the real guard's surface including a no-op
`impl Drop`. Shared code that calls `drop(guard)` to bound a lifetime window is
then a genuine `Drop` invocation on every target, and clippy's
`drop_non_drop` stays quiet under `-D warnings` on the exotic-target build;
otherwise the same `drop()` call that runs real cleanup on Linux is a lint
error on FreeBSD.

## Cross-platform capability libraries

`qol-shared-libs` decides whether a shared library should exist and where it
goes. This section is about its shape once it does, because a capability whose
real implementation exists on one OS will leak that OS into every consumer
unless the boundary is drawn deliberately.

- **Name the library and its modules for the question, not for one platform's
  vocabulary.** A module called `graph/` holding links and channels is PipeWire
  vocabulary in a crate macOS and Windows also compile, and every file above it
  starts reading as Linux code. `health/` asks "is this working"; `platform/`
  knows what a link is.
- **Answer and execute from the same boundary.** When the real operations exist
  only on one OS, expose "which operations does this system offer, in order"
  plus "run this one", and keep the operation opaque to the caller. A consumer
  that matches on operation variants to call them has taken the platform
  knowledge back, and the cfg it avoided returns as a match arm it cannot
  satisfy on another OS.
- **Keep the numbers with the caller.** Bookkeeping generalizes: counters,
  claims, ordering, retry state. Policy does not: cooldowns, caps, budgets,
  and timeouts are the consumer's product decision. A default value for one of
  those inside the library is policy wearing a library's clothes.
- **Put host facts behind probes on the library** (is this OS supported, is the
  client installed, does the service answer, with a typed reason each). That is
  what lets a plugin ship diagnostics with no `platform/` directory and no cfg
  of its own.
- **Put the discriminator in the shared type, filled in by `platform/`.** When
  consumers need to know what kind of thing something is, the kind is a field
  on the shared value, not a prefix a consumer parses out of a host identifier.
  String-matching a host id to learn what something is reconstructs the
  platform branch the facade exists to own.

## Platform-specific dependencies

Conditional dependencies belong in `Cargo.toml`, not the source tree:

```toml
[target.'cfg(target_os = "linux")'.dependencies]
x11rb = "0.13"

[target.'cfg(target_os = "macos")'.dependencies]
objc2 = "0.5"
core-foundation = "0.10"

[target.'cfg(target_os = "windows")'.dependencies]
windows = { version = "0.58", features = ["Win32_UI_WindowsAndMessaging"] }
```

The `<os>.rs` source files use these unconditionally; the cfg gate at the manifest level guarantees they're only compiled when relevant.

## Output: log, trace, command output

Every line a qol process writes belongs to exactly one of three categories. Each category has one way to write it and one place it lands.

| Category | Write it with | Lands in | In `qol dev` |
|---|---|---|---|
| **Log** | `log::error!`, `log::warn!`, `log::info!`, `log::debug!` | qol-tray: its tracing subscriber, which writes stderr and the log file in `qol_log::log_dir()`. Every other process: stderr through `qol_log::init_stderr()`, which the tray relays into its daemon log for plugins. | Logs view, filterable by level and target (the module path). |
| **Trace** | `qol_runtime::probe!` | In debug builds, the trace file (`qol_conventions::TRACE_LOG_PATH`), opened owner-only without following a symlink and left alone when another user owns it. In every build, the process's in-memory flight recorder (`qol_log::incident`, the last 4096 steps, repeats folded), which an incident file copies out. Key probes never name the key. A probe argument is evaluated in release too, so keep it cheap. See `qol-trace-discipline`. | Trace view, and `qol trace <target>`. In a prod build, `qol incidents`. |
| **Command output** | `println!`, `eprintln!`, or `qol_headless` `PlainTextOutput` | The terminal of the person who ran the command. | Nowhere. Commands do not run under `qol dev`. |

The `qol dev` Logs view is a raw capture of the tray's stdout and stderr, with every plugin's stdout and stderr relayed into it. Anything a daemon or plugin prints lands there whether it is a log or not. That is why a daemon never prints: a print carries no level and no target, so it cannot be filtered.

### Log levels

- `error`: an operation someone asked for failed, or state was lost.
- `warn`: something failed and the process recovered, retried or fell back.
- `info`: lifecycle only. Started, ready, listening, stopping.
- `debug`: everything else a developer wants while debugging. Release plugin builds and the tray's default filter hide it.

Do not prefix a message with `[module]`. The target already names the module.

### Where each category may appear

- Log and trace: anywhere.
- Command output, only in these places:
  - a `cli` module: `cli.rs`, `<name>_cli.rs`, or anything under `cli/`, whose first line is `#![allow(clippy::print_stdout, clippy::print_stderr)]` (only the lints it needs);
  - a `tools/` crate, with that allow at the crate root, because the whole crate is a terminal program;
  - a `build` module (`build.rs` or `build/`) that emits `cargo:` directives for build scripts;
  - the tray's `logging/` module and `libs/log/`, which are the log sink itself;
  - `libs/headless/`, which writes plugin CLI output;
  - `examples/` and tests. `clippy.toml` allows prints in tests.
- `dbg!`: nowhere outside tests.

### Rules

- Every process except qol-tray's host binary calls `qol_log::init_stderr()` as the first statement of `main`. Without it every `log::` call in that process is dropped, because `log` discards records until a logger is installed. Two kinds of bin cannot depend on qol-log and are exempt: a bin whose package is in qol-log's normal dependency closure (it would make a cycle), and a bin whose package `.config/hakari.toml` lists under `[final-excludes] workspace-members` (qol-log depends on workspace-hack).
- A library never prints. When library code produces something a person should read, it returns it (a `String`, a report, a `Result`) and the calling `cli` module prints it. `host_exec::run_exec` returns `Err(message)`: `qol-tray exec` prints it, and the launcher turns it into a launch error.
- Moving a print into a `cli` module means moving the code that decides what to print, not wrapping the print in a helper called from daemon code.
- `writeln!(std::io::stderr(), ...)` is still a print. The same location rules apply to raw `io::stdout()` and `io::stderr()` handles.

### Incidents: prod evidence and self-heal

The user runs prod builds, where the trace file does not exist, so prod evidence comes from `qol_log::incident`:

- **Flows.** Wrap a user-visible sequence that can hang in a flow: `start_with_heal(name, heal)`, then `flow.expect(step, budget)` where the wait starts and `reached(name, step)` where it ends. One watchdog thread per process reports a step that misses its budget once. A process suspend postpones every deadline. Arm a budget only around work that cannot be slow while healthy, such as a window that must draw, never a disk write or an encode.
- **Incident files.** A missed step, a panic (`init_stderr` installs the hook), or a plugin daemon that exits with a failure writes `<qol_log::log_dir()>/incidents/<process>--<flow>--<step>.log`. The file holds what happened, a count, first and last times, the build, and the flight recorder's steps (or the daemon's last 200 output lines). A repeat rewrites the same file, and each process keeps 20 files. `qol incidents list|show|clear` reads them.
- **Heal.** The heal callback runs at most once per 10 minutes per incident, and the cooldown lives in the incident file. A plugin heals by `qol_log::incident::restart_process()`, which exits with `HEAL_RESTART_EXIT_CODE` (75). The tray respawns the daemon and writes no death incident for that code. Before it restarts, a heal finishes or saves the user's work in flight.

### Enforcement

- **Compiler.** `[workspace.lints.clippy]` in the root `Cargo.toml` sets `print_stdout`, `print_stderr` and `dbg_macro` to `deny`, and every crate opts in with `[lints] workspace = true`. A crate with its own `[lints.clippy]` table (qol-tray, voice, watch, migrations, terminal-sessions) cannot inherit, so it repeats the three lints. CI runs clippy with `-D warnings` on Linux and macOS for every affected crate, so a stray print fails the PR. Windows-only files are not linted in CI; the hook covers them.
- **Edit time, the fastest check.** The `qol-logging` PreToolUse hook rejects an edit before it lands when it adds a print, a raw stdout or stderr handle, or a print allow outside the places above, or a `dbg!` anywhere outside tests. It answers in milliseconds, so an agent never waits for clippy to hear it. There is no bypass: the allowed places are the escape hatch.
- **Shell edits too.** An agent once added `eprintln!` debug probes to `libs/peers` through a `python3` heredoc in Bash, which the edit-time check never saw. The same hook now also runs on Bash. Before the command, it refuses one whose text carries a print into a qol `.rs` file through a write (heredoc, `sed -i`, `perl`, `python`, `node`, `tee`, `patch`, `git apply`, a `>` redirect). After the command, it compares every changed `.rs` file in the repo against its state before the command and tells the agent to remove any print the command added. Debug a runtime flow with `qol_runtime::probe!` or `log::debug!`, never a temporary print. Residual: the after-command check sees only the repo the command started in, and a print written into another repo slips past until clippy runs.

## Hard rules

- ❌ **Never add implementation modules directly under a plugin's `src/` root.** New root Rust files are limited to `main.rs`, `lib.rs`, and optional `cli.rs`.
- ❌ **Never add implementation modules directly under qol-tray's `src/` root.** Only `main.rs` and `lib.rs` belong there.
- ❌ **Never represent one Rust module as both `name.rs` and `name/`.** Once it has children, use `name/mod.rs`.
- ❌ **Never create catch-all source directories** named `common`, `helper(s)`, or `util(s)`. Assign explicit ownership.
- ❌ **Never `compile_error!("only X is supported")`** at module top.
- ❌ **Never sprinkle `#[cfg(target_os = "...")]` in business logic.** If you see more than one cfg per file outside `platform/mod.rs`, refactor.
- ❌ **Never mix platform module forms** in one `platform/` directory. Choose all flat OS files or all OS directory modules.
- ❌ **Never branch on platform identity in business logic.** Runtime OS checks, OS-specific imports, OS command choices, and OS-keyed storage/path routing belong in a facade/resolver/scope store.
- ❌ **Never force distinct capability substrates into `linux.rs`** when they have different contracts. Create a capability-local backend split and have the OS adapter select or use it.
- ❌ **Never have a trait method that exists only on one OS via cfg.** Add it to the trait, stub it on others.
- ❌ **Never print outside a `cli`, `build` or `tools/` module.** Daemons, plugins and libraries write `log::` or `qol_runtime::probe!`; see "Output: log, trace, command output".
- ❌ **Never return `unimplemented!()` from a stub**: it panics. Return a typed `Err` so the caller can handle it.
- ❌ **Never keep load-bearing state only in a daemon's memory.** A plugin daemon is stopped and restarted at any moment: the host reloads it after a config save, an update replaces it, it crashes. Attempt counters and ownership of a host resource belong in a file under the runtime dir, so a restart does not silently reset them.
- ❌ **Never let two plugins mutate one host resource on intent alone.** There is no plugin-to-plugin channel (`qol-arch-channels`), so "only one of us touches this" is not enforceable by a sentence in a design. Put the neutral contract in `libs/` and give the resource a claim record with an owner and an expiry that the daemon and the standalone CLI both take, so a crashed owner frees it and a terminal command cannot race the daemon.
- ❌ **Never answer a question the platform could not answer with a success value.** See "Stubs for unsupported OSes".
- ✅ **Name the backend by capability/substrate** (`x11_snapshot`, `systemd_user`, `dbus_session`, `mqtt_bridge`) when that is the real boundary.
- ✅ **Always cover every OS and every unlisted target in the facade,** with a dedicated adapter or an explicitly selected fallback. Code must compile on Linux, macOS, and Windows, and on exotic targets via the complement-cfg `fallback`/`unsupported` module (see "Stubs for unsupported OSes").
- ✅ **Keep facade parity,** so each selected adapter exposes the same callable surface. Adapter-private helpers do not belong in the facade; follow `qol-arch-cross-platform` for consumer locality.

## Facade decision points

Platform-specific behavior is broader than `#[cfg(target_os)]`. Any code that chooses a path, backend, command, dependency, or contract branch because the machine is Linux/macOS/Windows is platform behavior.

This includes:

- `cfg!(..)` naming the OS: `cfg!(target_os = "...")`, `cfg!(windows)`, `cfg!(unix)`
- `#[cfg(..)]` or `#[cfg_attr(..)]` naming an OS family: `unix`, `windows`, `target_family`, `target_vendor`, `target_env`
- `std::env::consts::OS` and `std::env::consts::FAMILY`
- OS-specific imports: a `std::os` module other than `std::os::raw`, and a crate the package's `Cargo.toml` declares only under target tables that do not hold on Linux, macOS and Windows alike (`libc` under `cfg(unix)`, `core-graphics` under `cfg(target_os = "macos")`, `winreg` under `x86_64-pc-windows-msvc`)
- OS launcher commands such as `open`, `osascript`, `xdg-open`, `powershell`, or `cmd.exe`
- platform manifest logic such as `platforms.len() == 1`
- OS-keyed storage such as `profile.join("os").join(current_os)`

Those decisions live in a named architecture boundary: `platform/`, `*facade.rs`, `*strategy.rs`, `*resolver.rs`, `*scope.rs`, or `*scope_store.rs`. Callers use the boundary. They do not reconstruct the branch.

Concrete profile lesson: `core/`, `os/<os>/`, and `device/` are not special to the hook. They are one example of the general rule: OS-keyed storage routing is platform behavior, so it belongs in `ProfileScopeStore` or an equivalent resolver, not in sync/import/plugin-loader business code.

## When to use trait+impls vs simpler shapes

| Shape | Use when |
|---|---|
| `pub trait + Platform struct + impls` | Multi-method, stateful, testable. The default. |
| `pub use <os>::*;` (re-export) | Module-level free functions, all OSes implement same surface. Faster to write but no compile-time enforcement of API parity. Acceptable when stable. |
| `pub fn` per OS gated by cfg in `mod.rs` | Single function with no shared API. Last resort, usually means you should refactor to a trait. |

Re-export pattern (acceptable for simple cases):

```rust
// platform/mod.rs
#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "windows")]
mod windows;

#[cfg(target_os = "linux")]
pub use linux::*;
#[cfg(target_os = "macos")]
pub use macos::*;
#[cfg(target_os = "windows")]
pub use windows::*;
```

Each `<os>.rs` exports the same set of public symbols. If they drift, you'll get a compile error on the OS that's missing one, useful but less explicit than a trait.

## Refactoring an existing plugin

First repair ownership without changing behavior:

1. Inventory every direct `src/*.rs` file, both possible UI roots, every `platform/` directory, and every `name.rs` + `name/` hybrid.
2. Classify each implementation file as app orchestration, config, native UI, a named domain capability, or a genuinely shared platform service.
3. Move files into those ownership directories and repair module paths. Convert parent modules with children to `name/mod.rs`.
4. Preserve stable public imports with deliberate re-exports from `lib.rs`; update internal callers to the ownership path.
5. Format, compile, lint, and test the move-only patch before making behavior changes.

Then migrate cfg-sprawl to the strategy pattern:

1. **Identify the platform surface and capability boundary.** Grep for `#[cfg(target_os` and `compile_error!`. List every function/method that has platform-specific behavior, then ask whether the real boundary is OS, a feature capability, a display/windowing substrate, a service/session API, a hardware protocol, or a rendering/capture path.
2. **Group by feature first.** Cursor/input, window management, preview capture, theme detection, service control, protocol bridge, etc. Each feature gets a `src/<feature>/` module with `platform/` inside, OR a single top-level `src/platform/` if the surface is small. If one capability has multiple incompatible substrates, put backends under that capability and let the capability facade or OS adapter select the backend.
3. **Define the trait.** Look at the linux impl (usually the most complete) and write a trait that captures its public methods. Use `Result` for fallible operations.
4. **Move existing OS code into `<os>.rs` files.** Each implements the trait via `impl Trait for Platform`.
5. **Stub the missing OSes.** For a Linux-only capability, add `macos.rs` and `windows.rs` with stub `Platform` structs returning typed errors.
6. **Replace cfg gates in business code.** Import `Platform` from the platform module; call methods. Delete inline cfg blocks.
7. **Verify.** Run `cargo fmt --check`, `cargo clippy --all-targets --all-features --keep-going -- -D warnings`, `cargo build`, `cargo test` on the host you're on. The plugin must now compile on macOS, Linux, and Windows.
8. **Update `plugin.toml` if needed.** If the manifest declares `platforms = ["linux"]`, decide whether that's still correct (the binary now compiles cross-platform but may be runtime-stub on other OSes, keep `platforms = ["linux"]` so the host doesn't offer it where it's non-functional).

## Verification matrix

After refactor, the plugin must satisfy ALL of:

```bash
cargo fmt --check
cargo clippy --all-targets --all-features --keep-going -- -D warnings
cargo build
cargo test
```

On the host you're on. CI should run the same on Linux + macOS + Windows runners (qol-cicd is the place to set up the matrix). Capability backends that cannot all run on one CI host should still have unit tests or mocks for backend selection and fallback behavior.

If any step fails, the refactor isn't done. No "it compiles on linux so we're good": the whole point is cross-platform.

## Anti-pattern reference: what NOT to do

```rust
// ❌ src/whatever.rs
fn handle(&self) {
    #[cfg(target_os = "linux")]
    self.x11_thing();
    #[cfg(target_os = "macos")]
    self.cocoa_thing();
    #[cfg(target_os = "windows")]
    self.win32_thing();
}
```

```rust
// ❌ src/platform/mod.rs
#[cfg(not(target_os = "linux"))]
compile_error!("only Linux is supported");
```

```rust
// ❌ src/foo.rs
#[cfg(target_os = "linux")]
pub fn do_thing() { /* linux body */ }

#[cfg(target_os = "macos")]
pub fn do_thing() { /* macos body */ }
```

All three should be replaced with the trait+impls pattern above.

## Enforcement: PreToolUse hook

This skill ships with a Claude Code PreToolUse hook (`bin/check-qol-arch-code.cjs`) that blocks Edit/Write/MultiEdit/NotebookEdit operations introducing the violations listed above. Cross-platform checks are active on `*.rs` files in a qol-tools repository, recognized by a `qol` or `qol-*` folder in the path or by a git remote under `github.com/qol-tools/`, whatever the checkout or worktree folder is called; plugin-layout checks activate when the nearest crate root contains `plugin.toml`. Specifically blocks:

- Rust implementation modules directly under a plugin's `src/` root. Only `main.rs`, `lib.rs`, and optional `cli.rs` live there.
- `name.rs` + `name/` module hybrids in any Rust crate. Modules with children use `name/mod.rs`.
- Mixed flat and directory-backed OS module forms within one `platform/` directory.
- Files under catch-all Rust source directories named `common`, `helper(s)`, or `util(s)`.
- Rust implementation modules at the qol-tray source root; only `main.rs` and `lib.rs` are accepted.
- `compile_error!(...)` anywhere.
- A cfg predicate naming `target_os` outside the canonical mod.rs re-export pattern (`#[cfg(target_os = "X")] mod X;` or `#[cfg(target_os = "X")] pub use X::Platform;`), in `#[cfg]`, `#[cfg_attr]` and inner `#![cfg]` attributes, at any depth of `all`/`any`/`not` and across lines. It counts when it decides on the OS: its value differs between Linux, macOS and Windows for some setting of its other flags, so `#[cfg(all(debug_assertions, target_os = "linux"))]` and `#[cfg_attr(not(target_os = "macos"), allow(dead_code))]` count and `any(target_os = "linux", target_os = "macos", target_os = "windows")` does not. `bin/rust-cfg.cjs` reads every predicate: it is the one cfg parser the qol-project checkers share, the test filter included. The report names each attribute and its item by line.
- OS-named files (`linux.rs`, `macos.rs`, `windows.rs`) placed outside a `platform/` directory; these must always live under `platform/` (per-feature or top-level).
- New target-selection facades that omit Linux, macOS, or Windows without selecting an explicit fallback, and callable-surface drift between complete OS adapter sets.
- Platform decision signals outside an architecture boundary, each listed with its lines: the `cfg!` macros, OS family cfgs, runtime OS constants and OS-specific imports from "Facade decision points" above, OS command dispatch, platform-token branching, and platform-token storage/path routing. The OS-only crates come from the target tables of the nearest `Cargo.toml` with a `[package]` (`[build-dependencies]` for `build.rs`), so a new target-only dependency is covered the moment it is declared, with no list to maintain. Incident (2026-11): #498 and #536 grew `libs/runtime/src/probe.rs` with `#[cfg(all(debug_assertions, unix))]`, `std::os::unix` and `libc` calls that the old pattern list never matched.

The first five items, Rust code in a plugin-root `ui/` and browser assets in `src/ui/` are layout: they hold for every file, not only new ones, so an edit to a file in the wrong place is blocked until the file moves, and `qac lint` reports every such file with or without `--base`. `git mv name.rs name/mod.rs` moves a module without changing its path. Incident (2026-11): the layout checks judged only new paths, so 18 sites on main kept the old forms until #566 moved them.

Allowed without challenge:
- Vendored crates under `vendor/` and `third_party/` at the repository root, which keep their upstream layout.
- Rust/GPUI code under `src/ui/`.
- OS-named files inside any `platform/` directory; those *are* the OS impl, cfg inside is redundant but harmless.
- Test files, because cross-platform tests legitimately need cfg gates: files under a `tests/`, `test/`, `benches/` or `examples/` folder below the repository root, files named `test.rs`, `tests.rs`, `*_test.rs` or `*_tests.rs`, and a module file that every parent declares only for tests (`#[cfg(test)] mod fixtures;`, with or without `#[path = ..]`), directly or through a test-only parent.
- Test-only items anywhere: a module, item, field, variant or block whose attributes include a test marker (`#[test]`, `#[tokio::test]`, `#[rstest]`, `#[test_case]`, `#[bench]`, `#[proptest]`) or a `cfg` predicate that cannot hold in a build without `cfg(test)` (`cfg(test)`, `cfg(all(test, unix))`), and a whole file that starts with such a `#![cfg(..)]`. `cfg(any(windows, test))` still builds on Windows, so its item is production code. A platform cfg on a test states which OS the test can run on; that is correct, not OS branching in business logic. The hook evaluates the compiled non-test view of the file.
- One test filter serves every qol-project checker: this hook and the cross-platform, output, design, owner and plugin-contract guards all call `production` and `isTestFile` in `bin/rust-serde.cjs`. Before it, four filters disagreed: one stopped at the first `mod tests {`, one counted any cfg that names `test` as test-only, so `#[cfg(any(target_os = "macos", test))]` hid a platform cfg from the check above.
- Comments. Platform names, `cfg!(target_os = ...)`, and `platforms.len() == 1` written in prose or commented-out code are not platform decisions.
- Non-platform cfg predicates such as `cfg(debug_assertions)` and `cfg(feature = ...)`.
- Platform tokens that never meet a branch: carrying a `platforms` field, or passing `target_os` through to a facade, is not a decision. The composite platform-token signals require the token and the branch/routing to appear together, not merely somewhere in the same file.
- Platform decision signals and target_os placements that the edit did not introduce. The guard compares line texts with the file before the edit: a signal whose line, or a placement whose attribute and item lines, the file already had is not reported, so an unrelated edit is not blocked by pre-existing debt, while a new or changed line that carries one blocks, even in a file that already has the same kind. `qac lint` without a base lists the existing ones.
- cfg predicates that hold on Linux, macOS and Windows alike, such as `any(unix, windows)`.
- Residual: an import is matched by the dependency key with `-` read as `_`, so a crate whose `[lib] name` differs is not seen; a crate declared for every OS counts as portable even when its API differs per OS (the `qol-arch-cicd` manifest check owns that side); a local item named like an OS-only crate and reached without `crate::`, `self::` or `super::` is reported; `use std::os;` followed by `os::unix::..` and glob imports of `std::os` are not seen.
- Main-session and subagent edits are checked the same way.

Bypass for one-off legitimate exceptions (and you should be very sure it's legitimate, usually it isn't):

```bash
# next 1 edit passes
touch .claude/bypass-qol-arch-code
# next N edits pass
echo 5 > .claude/bypass-qol-arch-code
```

The marker is auto-consumed per edit; no cleanup needed.

### Enforcement: design guard

The same hook blocks code that does not follow the Bone and Amber design every qol
surface shares (`qol-project:qol-gpui-theme` is the contract). It mirrors the guard
tests in `libs/theme/tests/theme.rs` at edit time instead of minutes later in CI,
and every block names what to use instead. The rules live in
`bin/qol-design-guard.cjs`.

Native gpui surfaces (`libs/gpui/src`, `apps/tray/src`, `plugins/*/src`):

- Motion is `qol_gpui::motion::animation(Motion::*)`, or `qol_gpui::motion::after_hold(Motion::*, hold)` when it holds before it moves; no `Animation::new`, `.with_easing`, hand easing.
- Hover is `kit.pointable`; no `.hover(` or `group_hover(` outside `kit.rs` and `settings_panel/components/`.
- Text is `.text(TextStyle::…)`; no `.text_size`, `.font_weight`, `.font_family`, `.line_height`. Headings are `kit.heading`, `kit.heading_title` or `SettingsGroupHeader`.
- Keys in hints are a `qol_gpui::Key`, never a string.
- Every non-ASCII character a window draws is in the shipped fonts (the hook reads their cmap tables); anything else is `qol_gpui::icon::icon`.
- Colour comes from the theme (`kit.grounds.*`, `kit.washes.*`, a kit recipe, a semantic hue); no `rgb(0x…)`, `rgba(…)` or `hsla(…)` literal outside `kit.rs`. `rgba(0)` is transparent and allowed.
- Heights of 28 px or more, radii and (in settings scope) spacing sit on the ladders read from `libs/theme/src/lib.rs`; settings scope also bans rem helpers such as `.gap_2()` and local spacing constants.
- Depth comes from the theme: no hand alpha, `BoxShadow`, line width or literal opacity. Chips are `kit.chip`, windows are `kit.window()` and square, every scrolling list ends in `kit.scroll_cue` and tracks a `SelectionScroll` handle, a full-height column of rows scrolls, a running phrase never ends in an ellipsis, and no surface draws a coloured side line.
- Settings scope composes recipes: no leaf `.bg`, `.text_color`, `.border`, `.rounded` outside the recipe owners, no raw `kit.palette.<field>` beyond the semantic hues, one focus owner, spinners only through the components.
- A row that opens shows it (rule `opening`, "Rows that open" in `qol-gpui-theme`): a settings file outside the components that names ↵ `open` (`Key::ENTER, "open"`, `.verb("open")`, `Some("open")`, `=> "open"`, `.enter(.., "open")`) or an opening action (`Action::Open…`, `Enter::Open…`, `RowAction::Open…`, whatever the row's verb reads) must call `.opens(` itself when it builds `SettingsRow`s, else a file beside it must; and only the components call `pictures::chevron`. Residual: it checks a file, not each row, so a second opening row in a file that already calls `.opens(` passes, and an action that opens a level without an `Open` name is not seen.
- A row that launches shows it (rule `launching`, "Rows that launch" in `qol-gpui-theme`): a settings file outside the components that names a `Launch…` or `Visit…` action (`Action::`, `Enter::`, `RowAction::`) must call `.launches(` itself when it builds `SettingsRow`s, else a file beside it must. The app name comes from `qol_apps::desktop_integration::default_app_name`, one backend per OS behind the platform strategy, never a `cfg` branch in the caller. Residual: it checks a file, not each row, and an action that opens another app without a `Launch` or `Visit` name is not seen.
- The arrow is the only mark a settings row ends in (rule `ending`, "Row endings" in `qol-gpui-theme`): no file in the settings scope, the components included, names `Icon::Enter`, `Icon::Copy`, `Icon::Reveal`, `pictures::open_outside`, `settings_action_mark` or `settings_copy_mark`. A row that acts right here ends in its action word, `settings_action_word(id, verb, busy, row, kit)`, with the spinner beside it while it runs; a core settings page that names a `RowAction::` or `Action::` variant and never calls it fails rule `settings-page`. Residual: it matches those names, so a new mark drawn under another name is not seen.
- One slider (rule `slider`): a slider is `NumberSlider::compact(SliderField { .. }, |field| field.child(compact_track(..)), row, kit)` from `qol_gpui::settings_panel::number_slider`, and a look it lacks becomes a `SliderField` option there. Outside `libs/gpui/src/settings_panel/number_slider/`, a function that turns a pointer into a fraction of a track fails: it subtracts a left edge (`.left()`, `origin.x`) and divides by a width, or reads `.x` alone from `canvas::to_normalized`; a function that also reads a second axis (`.top()`, `origin.y`, a height) is a canvas map and passes. A file that calls `compact_track`, `slider_track` or `slider_drag_track` and never names `SliderField` fails too, which is how the Displays brightness row and the list-card sliders kept the shared drag under a bar and percent of their own until qol-tools/qol#650. Dry run on 2026-11-30: on main it flagged those two and explorer's size slider and nothing else in 3251 files, and replayed over 1758 commits since August it flagged the three commits that added them. qol-tools/qol#650 moved all three onto the shared slider (explorer's size slider through `SliderField::stops`, which shows the stop name and its place, such as `roomy 3/5`), and since then the rule judges the whole file: any edit that leaves a hand slider in the file is denied, and `qac lint` reports every one with or without `--base`. Residual: a slider moved only by keys is not seen, and a function that maps a pointer to a column index is flagged.

The settings page shape, derived from the core tool pages (Hotkeys, Shortcuts and
Updates all have it; the pre-redesign Linked computers page had none of it). A file
under `apps/tray/src/settings_surface/` that implements `CustomSettingsBreadcrumbs`
must:

- lay its rows out in `settings_list()`, windowed by `visible_range` and closed by `kit.scroll_cue(id, ScrollSource::window(..), ground)`;
- size that window to the page, never a fixed row count: put `ListHeight::recorder(cx.weak_entity())` in the list and call `ScrollList::fit_to(&height, rows, SETTINGS_LIST_GAP, row_height)` in `render`, giving headers `SettingsGroupHeader::height_with_detail()` (theme guard `every_settings_page_list_fills_the_page_height`; a fixed 9-row Hotkeys page left a tall window empty);
- group rows under `SettingsGroupHeader::new(title, Some(colophon), kit)`;
- put values on the right in `settings_value_group()` (`settings_value_text`), and end each row in its action mark, never a button (`settings_action_affordance` is retired; see "Action marks" in `qol-gpui-theme`);
- name its keys in `settings_hints` with `SettingsHint::new(Key::…, label)`;
- route keys through `intent(..)` and `escape_step(..)` rather than raw key names;
- open every deeper level as a page card: once `settings_breadcrumbs` can name a crumb, the same file draws that level with `deck::render(kit, card, DeckFrame { .. })` over its page, as Shortcuts and Hotkeys do, and never swaps the page's own rows for the level's rows.

The rules above judge added code, except `slider`, which judges the whole file. A settings rule about the code as it stands, the row pointer, is a tree rule in "Enforcement: settings row pointer".
Only violations the edit introduces are reported, counted per rule, so an unrelated
edit to a file with existing debt passes and a second copy of that debt does not.
Test files (the shared test filter in "Enforcement: PreToolUse hook"), `*.test.js`,
`generated-*` files and `vendor/` are skipped, and the rules that read the whole file
read it without its test-only items. Test code never hides the code after it: the
guard once stopped at an out-of-line `#[cfg(test)] mod tests;` declaration, which
left the Linked devices row model unread.

To audit a tree, run the guard directly. It exits 1 if any file is flagged:

```bash
node plugins/qol-project/bin/qol-design-guard.cjs <qol-monorepo> apps/tray/src/settings_surface
```

Bypass one edit with `touch .claude/bypass-qol-design`, or N edits with
`echo N > .claude/bypass-qol-design`.

Implementation: Node.js (`bin/check-qol-arch-code.cjs`): Claude Code requires Node, so the dependency is free across Linux, macOS, and Windows. Wired through the shared hook launcher in `hooks/hooks.json`, which uses `CLAUDE_PLUGIN_ROOT` when Claude provides it and resolves the installed Codex plugin cache when Codex does not.

### Enforcement: settings row pointer

Every settings row answers the mouse the way it answers the keyboard.
On 2026-11-29 the Brightness row of the Display settings card took no click and its slider only on a 4 px line, and the card held changes behind an Apply row no other settings page has.
The row was drawn by `SettingsRow` with no `.on_click(..)`, and nothing at edit time looked for the missing call.

`bin/settings-rows.cjs` (rule `row-pointer`, run by `bin/check-qol-arch-code.cjs`) reads production code under `libs/gpui/src/settings_panel/` and `apps/tray/src/settings_surface/` through the shared test filter, and skips `libs/gpui/src/settings_panel/components/row.rs`, which defines the type.
Each `SettingsRow::<constructor>(` call must end up with `.on_click(..)`, or `.readout()` for a row the keyboard cannot select either.
The call counts when it is in the row's own method chain, or in a later statement of the same block on the variable the row was bound to (`line.on_click(..)`, `line = line.on_click(..)`, `let line = line.on_click(..)`).
A call inside an `if`, a `match` arm, a closure or a `.child(..)` argument does not count: the row must always take the click, and a click on another element is not the row's.
A function that returns `-> SettingsRow` hands the builder to its caller, so its row is not judged there.
The finding names the line and says: "a settings row takes the mouse: give it .on_click(..), or .readout() when the keyboard cannot select it either".

Where it lives: the design guard judges added code, comparing counts of each rule with the file's earlier content, so a row that is already bare would pass it forever.
A bare row is a fact about the code as it stands, so the rule sits beside module layers as a tree rule: any edit that leaves one in the file is denied, and `qac lint` reports every one with or without `--base`.
A rule is one kind, never both, so the design guard's settings-scope rules do not repeat it.
The hook runs it before the design rules, so an added design finding in the same file does not hide it.
Bypass one edit with `touch .claude/bypass-qol-arch-code`; `qac lint` in CI never consumes a bypass.

Residual: the rule follows one variable through its block, not across functions.
A row built in one function, returned as `SettingsRow` and clicked by the caller passes there and is not checked in the caller.
A row passed on as an argument, stored in a struct, or given its click through a helper that takes the row passes.
`.readout()` is trusted, so the rule does not check that the keyboard really cannot select the row.

### Enforcement: output guard

`bin/check-qol-logging.cjs` enforces "Output: log, trace, command output" at edit time. It counts each signal (`eprintln!`, `eprint!`, `println!`, `print!`, `io::stdout()`, `io::stderr()`, a `clippy::print_*` allow, `dbg!`, a `clippy::dbg_macro` allow) in the production view of the file, with comments and every test-only item stripped and test files skipped (the shared test filter in "Enforcement: PreToolUse hook"), and denies the edit when a count goes up outside the places that section allows. Clippy is the backstop for anything written without an Edit or Write tool.

#### File system results thrown away

The same hook keeps a failed write from vanishing.
Pid registries, restore state and Explorer's undo renames were lost with no log because the `Result` of a `std::fs` call was thrown away; the rename that undoes a move in qol-explorer's `src/ui/browse/ops_edit.rs` was one.
It denies a `.rs` edit in a qol repository, and `qac lint` reports a Rust file, with a call to one of these in any of these shapes:

- `let _ = CALL;` or `_ = CALL;`
- `CALL.ok();`, `CALL.unwrap_or_default();` or `CALL.unwrap_or(..);` written as a statement, or bound to `_` as in `let _ = CALL.ok();`: each adapter turns the error into a value nobody reads
- `match CALL { .. }` with an empty `Err` arm: `Err(_) => {}`, `Err(_name) => {}` or `Err(..) => {}`, or the same with `()` as the body, with or without the trailing comma
- `match CALL { .. }` with an empty top-level `_ => {}` or `_ => ()` arm and no other top-level arm whose pattern starts with `Err`. When an `Err(e) => ..` arm is present, the `_` arm covers only `Ok` and passes

`CALL` is `fs::NAME(..)` or `std::fs::NAME(..)`, with any whitespace around `::`, and the statement ends right after the call's closing parenthesis or right after its adapter.
The mutator set is closed: `write`, `create_dir`, `create_dir_all`, `rename`, `copy`, `set_permissions`, `hard_link`, `soft_link`.
`remove_file`, `remove_dir` and `remove_dir_all` stay allowed, because a failed removal is best-effort cleanup: nothing is lost, only a leftover stays behind.

The fix is to return the error with `?`, or to log it with `log::warn!` naming the path.
A `?`, or a chained `.map_err(..)`, `.inspect_err(..)`, `.unwrap_or_else(..)` or `.or_else(..)`, passes, because its closure can handle the error.

A thrown-away result is a fact about the code as it stands, so it is a rule about the code as it stands: an edit that leaves a site anywhere in the file is denied, and `qac lint` reports every site with or without `--base`.
Test code (test files and `#[cfg(test)]` items) is not checked, and text inside a string or a comment never matches.
There is no bypass: handle the error in the same edit.

The survey of 2026-11-17 found 31 sites; #563, #564 and #587 handled them before the rule landed.

Residual: the match is by shape, so a bare `write(` imported through `use std::fs::write`, `tokio::fs`, `File` and `OpenOptions` writes, a closure that ignores the error (`.unwrap_or_else(|_| ())`), and a result dropped through `drop()` or a named `_x` binding all pass.

#### Process entry points start the logger

The same hook holds the rule "Every process except qol-tray's host binary calls `qol_log::init_stderr()` as the first statement of `main`" (see "Rules" under "Output: log, trace, command output").
It denies a `.rs` edit in qol-monorepo, and `qac lint` reports a Rust file, whose `fn main` (async included) lacks the call, with one finding saying so, or calls it later than the first statement, with one finding naming the line of the call.
A package is in qol-monorepo when its Cargo workspace root has a `libs/log/Cargo.toml`, so a package in a workspace of its own, such as `docs/research/qol-memory/tier1`, is not checked.

A process entry point is a package's `src/main.rs`, `src/bin/*.rs`, `src/bin/*/main.rs` and every `[[bin]] path` in its `Cargo.toml`.
Examples, tests, benches, `build.rs` and a `fn main` inside a module or a `#[cfg(test)]` item are not entry points.
The call is `qol_log::init_stderr()`, or `init_stderr()` after `use qol_log::init_stderr`; text in a string or a comment never counts.

Three kinds of bin are exempt, and the lint derives two of them from the repository when it runs, so no crate name is listed in the hook except the host:

- qol-tray's host binary: the bin named `qol-tray` of the package named `qol-tray`, which installs its own tracing subscriber. The package's other bins (install, doctor, migrate, resident-policy) are checked.
- A bin whose package is in the normal dependency closure of `libs/log`. The closure follows `[dependencies]` and `[target.*.dependencies]` paths from `libs/log/Cargo.toml` onward, resolving `workspace = true` through the root `[workspace.dependencies]`. Dev and build dependencies are not followed. Such a bin cannot depend on qol-log without a cycle; qol-config's bin is one.
- A bin whose package `.config/hakari.toml` lists under `[final-excludes] workspace-members`. qol-log depends on workspace-hack, so a package kept off it cannot depend on qol-log; qol-build-identity and qol-plugin-registry are two.

The finding does not say why a bin is exempt, so a bin that is not exempt gets the same finding as any other.
Like the thrown-away rule it is a rule about the code as it stands: an edit to a main that still lacks the call is denied, and `qac lint` reports every site with or without `--base`.
Residual: a `fn main` produced by a macro, and a call written through a differently named import or a wrapper function, are not seen as the call or as a main.

### Enforcement: settings guard

A plugin declares every setting in its `qol-config.toml` and reads its config only through `qol_config::load_plugin_config_from_env_with_contract` (or `load_plugin_config_with_contract`). It never locates, reads or writes its config file itself.

The host owns that file: stored values beat contract defaults, and saves go through the tray. The contract is the one source for the settings panel, validation and defaults, so a hand-rolled read skips contract defaults and drifts from what the panel shows.

`bin/check-qol-arch-code.cjs` enforces this at edit time for production code under a plugin's `src/` (a directory with a `plugin.toml`). It denies an edit that adds any of:

- a contract-less loader: `load_plugin_config`, `load_plugin_config_or`, `load_plugin_config_from_env`
- a raw config file path: `plugin_config_paths`, `plugin_config_paths_from_env`
- the host config tree: `qol_config::config_dir`

Counts are compared before and after the edit, so existing uses (the shot doctor, the monitor legacy path, the memory doctor) only block when they grow. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: a path built by hand from `HOME` or `XDG_CONFIG_HOME`, or a settings window drawn outside the contract, passes this guard. The per-plugin `validate_contract_defaults_match_type` test catches a config type that drifts from the contract.

### Enforcement: active-monitor guard

Every gpui window is placed from the runtime's monitor signal. qol-tray picks the active monitor once (`pick_active_monitor`, the newer of cursor and focus), windows open through the `qol-gpui` kit with a monitor from `MonitorTracker` (`snapshot_monitor()` or `resolve_active_monitor()`; toasts take `snapshot_cursor` corners), and only `qol_gpui::monitor` builds an `ActiveMonitor`. Saved window placement, a cursor read outside the tracker, a window's own display and gpui's primary display are not the signal.

PR #96 (fe96b1504) built an `ActiveMonitor` from saved window placement (`from_gpui_bounds` in `surface/mod.rs`, now `from_bounds` in `surface/memory/mod.rs`) and ranked it above the signal, so settings opened from the launcher on the secondary monitor reopened on the monitor it was saved on.

`bin/check-qol-arch-code.cjs` enforces this at edit time for production Rust under a crate's `src/`, outside `vendor/` and `third_party/`. It denies an edit that adds any of:

- a gpui window opened outside the kit: `.open_window(` in any crate but `qol-gpui`
- an `ActiveMonitor` built outside `qol_gpui::monitor`: any `ActiveMonitor::from_*(` constructor but the signal decoders `from_event` and `from_key`, anywhere but `qol-gpui`'s `src/monitor.rs`
- a window centered on the primary display: `Bounds::centered(None, ..)`
- saved window placement picked as the monitor: a new `.remembered_monitor(` call

PR #166's first draft reopened settings after an update with `settings_surface().remembered_monitor(cx)` ranked above the tracker, the PR #96 shape without building an `ActiveMonitor`, and this guard passed it. The bug was in the signal: a fresh tray stamped the cursor before focus, so focus won.

Counts are compared before and after the edit, so existing uses (the launcher and alt-tab ghosts, the shot windows, the kit fallbacks and keepalive) only block when they grow. `qac lint` without `--base` lists them all. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: the guard sees tokens, not data flow. It misses a kit opener that ranks another value above the signal without building an `ActiveMonitor` or calling `remembered_monitor`, a cross-process open that carries no monitor (the settings POST), and the tray's own focus and cursor stamping. Placement tests in `libs/gpui/tests/placement.rs` and guest runs cover those.

### Enforcement: tool-match guard

Per-tool behavior lives in the strategy for that tool. A `match` on the tool in shared code is a second registry that drifts from the facade, so every new harness would have to be added in two places and the second one is the one that gets forgotten.

`bin/check-qol-arch-code.cjs` enforces this at edit time for Rust under `/libs/terminal-sessions/src/cli/` and `/plugins/cli-sessions/src/`. The shape is `match tool {` or `match <name>.tool {` (the regex `\bmatch\s+(?:[a-zA-Z_]\w*\.)?tool\s*\{`), so `match s.tool {`, `match session.tool {` and `match tool{` are denied, while `match status {`, `match toolbox {`, `match tool_name {` and `if tool == Tool::Pi {` pass. Exempt paths are `/builtins/` (the strategies themselves), `/tests/`, `/test/` and `/session/tool.rs` (the one tool-keyed completion policy table).

It denies an edit that raises the count of such matches in a file above the count in the file's baseline, with the message "tool match violation". Move the variant behavior into `builtins/<tool>/`, a registered strategy or a `platform/<variant>/` module and consume the facade. Existing matches only block when they grow, and `qac lint` lists them all. Bypass one edit with `touch .claude/bypass-qol-arch-code`. The cli-sessions law that this guard serves is "Naming and per-tool backends" in `qol-plugin-cli-sessions`.

Residual: the guard sees the token shape only. A chain of `if tool == ..` comparisons, a `matches!(tool, ..)`, a `match` on a binding that was copied out of the tool (`let kind = session.tool; match kind {`), a table keyed by tool outside `session/tool.rs`, and code outside the two scoped roots pass. Review catches those.

### Enforcement: enum match guard

A `match` over an enum the workspace declares names every variant. A `_ =>` arm turns the compile error a new variant would raise into a silent default, and the same fix was made by hand three times (2b470e290 in qol-config, 54c50e060 in the CLI, 5bf356ffb in bluetooth). Write the variants the arm stands for joined with `|` instead.

`bin/check-qol-arch-code.cjs` enforces this at edit time through `bin/qol-enum-match-guard.cjs`. In production code it finds each `match` that has an unguarded `_ =>` arm and whose other arms name `Enum::Variant` paths of one enum (through a module path, `&`, a `name @` binding or `|` alternatives; `Self::Variant` resolves to the type of the enclosing `impl` block). It then reads that enum's declarations from the workspace: one `git grep` over the `.rs` files of the repository, tracked and untracked but not ignored, outside `vendor/` and `third_party/`, plus enums the edited file itself declares. The match is a violation when a declaration holds every variant the arms name and has variants they do not name; the message "enum match violation" lists them as `line N: \`_ =>\` stands for Enum::A, Enum::B`. An enum marked `#[non_exhaustive]` is skipped, because other crates must keep a wildcard for it.

Allowed: matches on `Option`, `Result`, strings, numbers and tuples, enums declared outside the workspace (`std::io::ErrorKind`, `serde_json::Value`), an outside enum whose name a workspace enum shares but whose variants it lacks, a guarded `_ if .. =>` arm, a binding catch-all such as `other => other`, which hands the value on, and test code. The guard only reports wildcards the edit adds: per enum, a file may not hold more such matches than its baseline, so an edit to the arms of a match that already had its wildcard passes. `qac lint` without `--base` lists all of them (169 in 91 files when the guard landed), and with `--base` only the ones the change added. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: the guard reads syntax, not types. A match whose arms name variants through a `use Enum::*` import, a binding catch-all that falls back instead of handing the value on, and an `if let` with an `else` pass. For the case rustc can see, a `_` that stands for exactly one variant, clippy's `match_wildcard_for_single_variants` is the type-aware check.

### Enforcement: quoted line guard

A file a Rust test reads through `include_str!` and checks with `CONST.contains("...")` changes together with those quotes: edit the quotes in the test first, then the file. The tests only run in CI, so a quote left behind fails minutes later instead of at the edit.

PR #522 (2026-11-09, run 42692615267) rewrote lines of `libs/sessions-engine/src/switchboard/plugin/register.tsx` that three tests in its `mod.rs` quote verbatim, and all three failed on every OS.

`bin/check-qol-arch-code.cjs` enforces this at edit time through `bin/qol-quote-guard.cjs`. For an edited file that is not `.rs`, it reads every `.rs` file of the nearest package crate (not nested crates, `target/` or `vendor/`), finds each `const` or `static` `&str` set by `include_str!("<path>")` that resolves to the edited file, and collects its quotes: a string literal (plain, escaped or raw) passed straight to `NAME.contains(..)`, and each literal of a `for needle in [..]` array whose loop body calls `NAME.contains(needle)`. It denies an edit after which the file lacks a quote it held before, with the message "quoted line violation" naming each quote as `file:line NAME.contains("...")`. A negated `!NAME.contains(..)` is a retired text, not a quote. An edit whose old text is not in the file fails open. `qac lint` without `--base` reports every quote the file lacks; with `--base` only the ones the change removed. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: a quote built at run time (`format!`, `concat!`, a constant, a needle array that holds anything but literals), an include path through `concat!(env!(..))`, an included `.rs` file, and a test that adds a quote the file never had all pass; the CI test run catches them.

### Enforcement: owner guard

A concept with one owner is named only through that owner. The repo declares its owners in `.qac/owners.json` at its root; each entry names the owner folder, what to use instead, and the exceptions. A test in the owning crate fails when the entry disagrees with the owner's own definition, so the rule is derived from the code it protects, not from a list typed into this hook. With no `.qac/owners.json`, the guard does nothing.

The `os` entry makes `qol_platform::Os` (owner `libs/platform/src/os/`) the only place Rust names or detects the operating system. Outside the owner the guard denies an edit that adds any of:

- a string literal that is exactly an OS name or label from the entry (`"linux"`, `"Windows"`), including inside macros, raw strings and byte strings
- the standard library's OS constant: `consts::OS` or `consts::FAMILY`, a brace or glob import of either, or `std::env::consts` imported under another name
- a runtime OS test: `cfg!(.. target_os ..)`
- the build-script target variable `CARGO_CFG_TARGET_OS`, in code or in a string

Allowed: `#[cfg(target_os = ..)]` attributes and `cfg_if!` arms that pick code at compile time (the cross-platform rules own those), `windows_subsystem = "windows"`, comments, OS names inside a longer string (a target triple, a TOML test fixture in a raw string, the `Contents/MacOS` folder), `consts::ARCH` and `consts::EXE_SUFFIX`. An exception the entry lists by path and text, such as the `"windows"` JSON key for terminal windows in cli-sessions, passes.

PR #174 (2026-10-17) added a fourth OS name list and a third "runs on this OS" check to qol-config. The platform decision rule caught the check in CI, and the fix moved the copy into `libs/config/src/platform/`, which that rule exempts as an architecture boundary. Main already held three OS lists, three OS enums and two checks, one list added by #172 the day before. The owner guard has no folder exemption: only the owner's folder may name the OS.

An entry with `calls` and `entry_points` owns a set of calls instead of a set of names: outside the listed functions in the owner folders, the guard denies an edit that adds a call to any of them. The function is the innermost `fn` around the call, so a closure counts as the function it sits in, and an exception names a file and a function. A function definition, an import, a comment, a string and a longer identifier (`window_is_override_redirect`) are not calls.

The `window chrome` entry makes the window chrome entry points in `libs/gpui/src/popup_window/platform/` and `libs/gpui/src/platform/` the only places that set a native window's shadow, style mask, collection or animation behavior, opacity, title bar, hide-on-deactivate, DWM attribute, extended style or X11 override-redirect. The Surface layer picks the chrome for each `SurfaceKind` and calls those entry points while the window is still hidden; `show_*` and `hide_*` only change visibility. Level, alpha, background color and mouse passthrough are how macOS shows and hides a window, so they stay out of the list. PR #210 (2026-10-19) put `setHasShadow(false)` inside the macOS show function for toasts while `disable_window_shadow` already existed, which left the toast's chrome invisible from the Surface code that owns it. Its lock test lives in `libs/gpui/tests/owners.rs`.

An entry with `texts` owns a set of exact string literals, and an entry with `paths` owns a set of qualified paths such as `dirs::cache_dir`. Outside the owner folders, the guard denies an edit that adds one of the texts as a whole string literal, or one of the paths in code: a call, the path passed as a value (`or_else(dirs::data_dir)`) or a brace import (`use dirs::{cache_dir}`). A text inside a longer string, a comment and a longer identifier (`dirs::cache_dir_v2`) pass, and an exception names a file and the text or path. A path of one name, such as `is_pid_alive`, owns the name itself: it matches however the code reaches it, through any module, an import, a re-export or a wrapper of the same name.

Three entries use them. `qol folders` makes `qol_config` (owner `libs/config/src/`) the only code that picks qol's folders from `dirs::config_dir`, `dirs::data_dir`, `dirs::data_local_dir` and `dirs::cache_dir`: the launcher kept its ranking in `~/.cache` and the dev CLI kept `dev-envs.toml` in `~/.config/qol`, outside the `qol-tray` folders the rest of qol uses. `display server` makes `qol_platform::linux_display_backend()` the only reader of `XDG_SESSION_TYPE` and `WAYLAND_DISPLAY`: os-themes read only the session type, so it took a Wayland session that does not set it for X11. `desktop settings` makes `qol_desktop_settings::gsettings` the only code that runs `gsettings`, which eight copies ran and parsed their own way. Their lock tests (`libs/config/tests/owners.rs`, `libs/platform/tests/owners.rs`, `libs/desktop-settings/tests/owners.rs`) check that the owner folder still uses each text or path and that each exception's file still has its text.

Two more entries use paths, both scoped to production because tests probe pids and make temp files on purpose. `process liveness` makes `qol_process::is_pid_gone` (owner `libs/process/src/`) the only liveness answer outside the process crate: its paths are the one-name paths `is_pid_alive` and `is_pid_zombie`, the checks `is_pid_gone` combines. In #465 `is_pid_alive` counted a zombie as running, so every update left one zombie per plugin daemon. `temp folder` keeps `env::temp_dir` inside `qol_config` (owner `libs/config/src/`): qol's own files go under `qol_config::runtime_dir()` or `qol_config::data_subdir()`, because another local account can plant or read a fixed name in the shared temp folder, which #508 (the recording state of qol-shot) and #536 (the probe log) each moved out by hand. Their lock tests (`libs/process/tests/owners.rs`, `libs/config/tests/owners.rs`) check that the liveness paths are exactly the checks `is_pid_gone` combines, that the config crate still uses `env::temp_dir`, and that every owner function the `use` text names is still public.

An entry with `prefixes` also owns every whole string literal that starts with one of them, and one with `"const_texts": true` owns the value of every `pub const NAME: &str` that its owner folders declare outside tests.
One with `"const_numbers": true` owns the value of every `pub const NAME: <integer type> = <decimal literal>;` there, read without its `_` separators, type suffix and leading zeros (`42_700u16` is `42700`).
The guard reads those values from the owner's files on every run, so a new constant joins the rule with no edit to the entry, and the entry's `skip` list names the values it leaves out, each with a `why`; a skipped number is written as that plain decimal, so `{"text": "1"}` drops a constant whose value is 1.
Outside the owner folders, an owned number is refused as an integer literal in code (`42700`, `42_700u16`, either end of a range) and inside a string literal that holds it as a whole number (`"127.0.0.1:42700"`), and an `allow` item names the file and the plain decimal.
A string that is itself an owned text, or starts with a prefix, is reported once.
The `conventions values` entry, scoped to production, uses all three: outside `libs/conventions/src/`, a whole literal equal to a `qol_conventions` text, one starting with `/api/`, or the tray port `DEFAULT_PORT` (42700), typed or held in an address, is refused, and the fix is the constant or route builder that holds it, or a new one there.
Its skip list holds the Cargo feature names `dev` and `sandbox`, which `#[cfg(feature = ..)]` attributes must spell out, plain words and flags that other code uses with its own meaning (`core`, `check`, `--json`), the loopback address, the launcher's plugin id, which its plugin.toml owns, and `1`, the artifact `SCHEMA_VERSION`, which other code uses as a count, index or version.
Its lock test (`libs/conventions/tests/owners.rs`) checks that the entry sets `const_texts` and `const_numbers`, that every skipped text is still the value of a text or integer constant and has a why, and that the prefix is where every `api_routes` constant starts.
On 2026-11-17 the tree held 105 production copies of its values in 58 files, 67 of them `"qol-tray"`, and 51 more `/api/` literals in 15 files; the tray and the CLI each defined `"/api/core/queries/updates"`.
Residual for numbers: a number built at run time (`40_000 + 2_700`, a `format!` of parts) or written in hex, octal or binary, one inside a comment, and one with a letter or a fraction attached (`port42700`, `42700.5`) are not seen, and a constant declared by an expression, a `pub(crate)` or private constant, or a test-only constant is not owned.

The `daemon launch env` entry, scoped to production, uses paths for the variables qol-tray hands a daemon it spawns: `ENV_DAEMON_SOCKET`, `ENV_DAEMON_INSTANCE`, `ENV_DAEMON_REPLACE_EXISTING`, `ENV_DAEMON_LISTENER_FD` and `ENV_DAEMON_PORT_FD`. Its owners are `libs/plugin-daemon/src/`, which reads them, `libs/conventions/src/`, which declares them, and the tray's `apps/tray/src/plugins/daemon_lifecycle/`, which sets them. A plugin asks `qol_plugin_daemon::daemon::launched_as_daemon(&args)` before it runs its daemon, and `handed_socket` and `asked_to_replace_existing` answer the rest. The exceptions are the tray's action runner, which hands an action the socket of its plugin's daemon, the settings host spawn, which strips the variables, and the pointz doctor, which names the socket variable in its report. Before the entry, 12 plugins read the variables themselves at 21 sites, qol-shot decided it was the daemon from another variable than the other eleven, and the two listener fd leaks of 2026-08-26 (f502edfa0, ea29c31bd) were fixed reader by reader. Its lock test (`libs/plugin-daemon/tests/owners.rs`) checks that the paths are exactly the `ENV_DAEMON_` constants `qol_conventions` declares, so a new variable joins the rule, and that `qol_plugin_daemon::daemon` exports every function the `use` text names.

The `action marks` entry makes the shared kit (owner `libs/gpui/`, its tests included) the only code that draws the mark at the end of a row, card or menu ("Action marks" in `qol-gpui-theme`). Its `paths` are the drawing calls of every mark (`Icon::Close`, `Icon::Tick`, `Icon::More`, `Icon::Enter`, `Icon::Add`, `Icon::Reveal`, `pictures::chevron`, `pictures::open_outside`, `pictures::tick`, `Busy::ring`, `Busy::new`), and its `calls` with no `entry_points` retire `settings_action_affordance`, the row button, in every file including the owner. Its lock test in `libs/gpui/tests/owners.rs` checks that the paths are exactly the union of `ActionMark::drawn_by()` over `ActionMark::ALL`, so a new mark cannot ship without its drawing call joining the rule, and that each retired call is still defined, so the entry drops it once the last caller is gone. The round 203 survey (2026-11-08) found 47 button rows, five spinner styles, × drawn three ways and the tick meaning four things.

The `scroll geometry` entry, scoped to production, makes the shared scroll code (owners `libs/gpui/src/scrollbar.rs` and `libs/gpui/src/scroll_list.rs`) the only code that reads gpui's scroll geometry.
Its `paths` are the one-name paths `max_offset` and `bounds_for_item`, which `ScrollSource::Handle` reads to size the thumb and find the faded edges, and `ListState`'s scrollbar methods `max_offset_for_scrollbar`, `scroll_px_offset_for_scrollbar`, `set_offset_from_scrollbar`, `scrollbar_drag_started` and `scrollbar_drag_ended`.
A window draws its bar with `kit.scroll_cue(id, ScrollSource, ground)` and moves a scrolled view with `qol_gpui::scroll_list` (`SelectionScroll`, `ScrollList`, `scroll_handle_by`), and a scroll helper another window needs goes into `scroll_list.rs`.
#572 (2026-11-20) turned Explorer's growing scroll bar into `kit.scroll_cue` for every window, the entry keeps a new window from hand-rolling another, and #595 moved the one reader outside the owners, the launcher's flow detail pane, onto `scroll_handle_by`.
Its lock test in `libs/gpui/tests/owners.rs` checks that the owners are exactly `scrollbar.rs` and `scroll_list.rs`, that every path is still a public method in vendor gpui's `div.rs` or `list.rs`, that the kit still defines each item the `use` text names, and that every exception has a why.
Residual: a bar drawn from a windowed list's own first, shown and total counts reads no owned path and is not seen, a local variable named `max_offset` outside the owners is refused like the method, and `offset` and `set_offset` stay unowned because every scrolled view resets or restores its position with them.

The `refresh rate` entry, scoped to production, keeps the display's refresh rate with gpui and display code (owners `vendor/gpui/`, `libs/windowing/src/display/`, the monitor plugin's folder and `libs/frame-pacing/`). Its `paths` are the one-name paths `mode_refresh_rate`, `mode_frame_period`, `dmDisplayFrequency`, `CGDisplayModeGetRefreshRate` and `vrefresh`, the calls and fields that read a refresh rate from the X server, Windows, macOS and the kernel. Anything else that needs a rate asks `qol_frame_pacing`, which paces a window at its monitor's refresh rate, or reads the display data that `libs/windowing/src/display` exposes; `refresh_hz` is that data and stays off the list. #643 (2026-11) moved X11 windows onto their monitor's refresh rate and the 30 fps activity timer and shot's 16 ms drag timer onto the frame loop, and the entry keeps a window from reading the rate itself and pacing on a number of its own. On 2026-11-29 every read on main was inside an owner.

Unlike most guards it includes tests, because a test that types `"linux"` instead of `Os::Linux` is where a copy hides. An entry with `"scope": "production"` leaves test files and test-only items out (the shared test filter in "Enforcement: PreToolUse hook"), for a call that tests make on purpose, such as a fixture that probes a pid. Counts are compared before and after the edit, so existing uses block only when they grow; `qac lint` without `--base` lists them all. Bypass one edit with `touch .claude/bypass-qol-arch-code`; `qac lint` in CI never consumes a bypass.

Residual: the guard reads tokens. It misses a name or text built on purpose (`concat!("li", "nux")`, a char array), a path reached through a glob import or a renamed module (`use dirs::*`, `use dirs as d`), an OS read from outside the program (`uname`, `/etc/os-release`), chrome set through a call the entry does not list (an X11 property such as `_MOTIF_WM_HINTS`, `msg_send!` with a selector), and any concept that has no owner entry yet. Each new owner is closed by adding its entry and its lock test.

### Enforcement: heal guard

A heal repairs host state that drifted (an autostart entry, a stuck key, an icon, an audio transport), and each one is written by hand with its own trigger, its own retry and its own sleep. The Heal contract (`qol_host_fixes::heal::Heal`, in `libs/host-fixes`) gives them one shape that starts from an event and one conformance suite.

`bin/check-qol-arch-code.cjs` enforces this at edit time through `bin/qol-heal-guard.cjs`. It reads production Rust by text, since the trait lives in another crate and the guard sees only the file. It denies an edit that leaves in the file:

- a `fn heal_*` or `fn repair_*` (any visibility, `async`, a method) in a file that has no `impl Heal for` (`impl heal::Heal for` and `impl<T> qol_host_fixes::heal::Heal for` count)
- an `impl Heal for X` in a file with no `heal::conformance(` call inside test code (a `#[cfg(test)]` module or a `#[test]` fn of the same file)
- a sleep or timer call in a file that has an `impl Heal for`: `sleep(`, `sleep_until(`, `interval(` and `interval_at(` under any path, `Timer::after(`, `Timer::interval(`, `Timer::at(` and a `.timer(` method call. A heal starts from an event, never from a clock; one that must wait for the host waits for the event that says the host is ready.

Allowed: the file that declares `trait Heal`, test code and test files, comments and strings, a call to a heal (`heal_icons()`), a name that only contains the word (`reheal_icons`, `healthy`, a bare `heal` or `repair`), a `fn sleep` definition and a `.sleep()` method. `vendor/` and `third_party/` are not judged. There is no blanket retry-loop rule: a loop is judged only through the sleep or timer it holds.

The guard judges the whole file, not only what an edit adds: any edit that leaves a hand-rolled heal in the file is denied, and `qac lint` reports every one, also with `--base`. qol-tools/qol#658 moved or renamed all 20 on main (most `repair_*` were migrations of qol's own data and became `migrate_*` or `reconcile_*`), and a scan of main on 2026-12-01 finds none. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: a heal named otherwise (`fix_`, `restore_`, `reconcile_`), a heal in a closure, a conformance call in a sibling test file (`tests.rs`, `tests/`) of the implementing file, a delay called through a re-exported wrapper and a generated impl pass. A `fn repair_*` that repairs qol's own data or a pure string is not a host fix and matches the text all the same.

### Enforcement: timer loop guard

A loop that waits a fixed 16 ms and then notifies redraws on its own clock. On a display that does not run at 60 Hz it wastes frames or drops them, and on X11 it never lines up with the compositor. Motion asks for the next frame instead.

`bin/check-qol-arch-code.cjs` enforces this at edit time through `bin/qol-motion-guard.cjs`, which reads production Rust through the shared lexer (`lexRust`), so comments and strings are blank. It denies an edit that leaves in the file a `.timer(<duration>)` call when the duration is 50 ms or less and the call sits in a `loop`, `while` or `for` whose body reaches a notify, a refresh or a wake send. The message names the fix: `request_animation_frame` for continuous motion, or a timer to the next step boundary for a stepped animation. A chain of `on_next_frame` alone is no fix, since Wayland sends no frame callback to a window that draws nothing.

- The duration is read from `Duration::from_millis`, `from_micros`, `from_nanos`, `from_secs`, `from_secs_f32` and `from_secs_f64` with an integer or decimal literal, a sum, difference, product or quotient of literals (`1_000_000_000 / 60`, `1.0 / 60.0`), or a `const` or `static` of the same file (a `Duration` constant, or an integer constant inside `from_millis(NAME)`, also as `Self::NAME`). A duration it cannot read (a constant of another crate, `Motion::SETTLE.duration`, a variable) is not judged.
- A loop reaches a notify when its body calls a name that starts with `notify` (`cx.notify()`, `notify_all(`), one that starts with `refresh` (`window.refresh()`, `cx.refresh_windows()`) or one that starts with `wake`, sends on something named `wake*`, or sends a `Wake*` event. It also reaches one through a function of the same file whose body does, however many calls deep.
- `for` in an `impl Trait for Type` header or a `for<'a>` bound is not a loop. A timer outside every loop (a one-shot delay) is not judged, and neither is a loop that never reaches a notify.
- The notify must be reached on every pass. A notify inside an `if`, `else` or `match` body, or after a `continue` (also a `let ... else { continue }`), notifies only when the data changed, so that loop is a sampler, not motion. alt-tab's live preview loop waits 50 ms, captures, and notifies only when the pixels changed; it was the false positive that taught this.

Allowed: 51 ms and longer, every duration the guard cannot read, a notify outside the loop that holds the timer, test code, comments and strings. `vendor/` and `third_party/` are not judged. The whole file is judged, as in "Enforcement: heal guard"; #658 moved every timer loop on main onto the frame loop or a timer to the next step. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: a loop that reaches a notify through another file, a timer whose duration is a constant of another file, a loop written as recursion (a task that spawns itself), and a `thread::sleep` or `Timer::after` loop are not seen. An animation that skips its notify with a branch or a `continue` (while hidden, say) passes as a sampler. A helper of the file counts as notifying when any line of it notifies, so a sampler that calls an always-notifying helper on every pass still matches, and so does a debounce that waits for an event first.

### Enforcement: frame period guard

A frame period typed into code is right on one display. #643 found a 30 fps activity timer and a 16 ms drag timer that no monitor's refresh rate could move. The period comes from `qol_frame_pacing`, which reads the monitor's rate.

`bin/check-qol-arch-code.cjs` enforces this at edit time through `bin/qol-frame-period-guard.cjs`. In production Rust under `libs/gpui/`, under any `src/ui/` folder and in picker code (a folder or file with `picker` in its name), it denies an edit that leaves in the file:

- `Duration::from_millis(16)`, `(17)` or `(33)`, with a path in front, a type suffix (`16u64`, `33_u64`) or spaces
- `Duration::from_nanos(1_000_000_000 / N)` or `Duration::from_micros(1_000_000 / N)` where N is a literal (`60`, `1_000_000_000u64 / 60u64`)
- a `const` or `static` named `FRAME_*` whose type is a `Duration`, an `Instant`, an integer or an atomic, or whose name ends in a time unit (`_MS`, `_US`, `_NS`, `_MILLIS`, `_MICROS`, `_NANOS`, `_SECS`, `_HZ`, `_FPS`)

A period that only waits in loops that never draw is not a frame period and passes: a literal or a `const`/`static` whose every use sits inside a `loop`, `while` or `for` (its header counts) that reaches no notify, refresh or wake, by the timer loop guard's reach test. The compositor unmap poll in `libs/gpui/src/popup_window` (16 ms samples) and the macOS front retry schedule (16, 50, 100 ms ...) were the two false positives that taught this. A period used outside a loop, or one no code uses, still counts. `vendor/gpui/` and `libs/frame-pacing/` are exempt because they own the numbers; `vendor/` and `third_party/` are not judged at all. Other folders, test code and test files, comments and strings pass, and so do a divisor that is a variable (`1_000_000_000 / hz`), 15, 18, 32 and 34 ms, `from_micros(16_666)` and float seconds. The message names the fix: take the period from `qol_frame_pacing`. The whole file is judged, as in "Enforcement: heal guard", and main has none since #658. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: the guard reads names and numbers. A period held as a bare integer (`const POLL_MS: u64 = 16;` then `from_millis(POLL_MS)`), written as `from_millis(1000 / 60)` or float seconds, or built in another crate is not seen, a float `FRAME_*` period with no unit in its name passes, and a `FRAME_*` integer that counts frames or pixels matches the type. A `FRAME_*` constant typed `f32` or `Pixels` is geometry and passes: the launcher's `FRAME_TOP` and `FRAME_HEIGHT` were the first two hits on main and both were layout.

### Enforcement: ignored result guard

A loop that awaits a call per item counts only the calls that succeeded. When it drops each result and returns the length of the collection it looped over, a call that failed by returning `undefined`, `false` or an error value is reported as done, and the user reads a count of work that never happened.

PR #668 (2026-12-03) added `closeRecordedUnder` to `libs/sessions-engine/src/switchboard/plugin/register.tsx`: `for (const key of found) await recordRun($, 'done', ..)` and then `return found.length`, while `recordRun` returns `undefined` on a failed write. The close message said "Closed X and its N sub-forks" with those records still open. The PR's own claude review passed it; a local review caught it.

`bin/check-qol-arch-code.cjs` enforces this at edit time through `bin/qol-ignored-result-guard.cjs`, for `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, `.cjs`, `.mts` and `.cts` files with comments, strings, templates and regex literals blanked. It denies an edit that adds a `for (const|let|var x of <iterable>)` loop (also `for await`) whose body holds an `await <callee>(..)` statement that drops its value, followed in the same block by `return <iterable>.length` or `.size`, when the same file reads the value of `<callee>` somewhere else (`= await callee(`, `(await callee(..)) !==`, `return callee(`, `=> callee(` and the like). That last condition separates a call that answers with a value, such as `recordRun`, from one that throws on failure, such as `fs.promises.writeFile`, whose loop may count by length. The message "ignored result violation" names the loop line, the callee and the count, and the fix is to keep each result and count only the calls that succeeded, or report the ones that failed.

Allowed: a callee whose value the file never reads, a result kept, assigned, pushed or compared, a count of another collection, a length returned after the enclosing block ends or in another function, an iterable that is a call (`of pick(items)`), `for..in`, a call that is not awaited, test files (`*.test.*`, `*.spec.*`, `tests/`, `__tests__/`, `examples/`), `.d.ts`, and `vendor/`, `third_party/` and `node_modules/`. Only what the edit adds is judged: a file may not hold more such loops per callee and iterable than its baseline, and `qac lint` with `--base` reports only the ones the change added. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: the guard reads one shape. A count kept in a variable that grows on every pass whatever the call returned (`await f(x); n += 1`), a `Promise.all(items.map(..))` followed by `items.length`, a callee whose value only another file reads, a loop over a copy of the collection (`of [...found]`), and Rust (`let _ = f(x)` in a loop, then `.len()`) pass; review catches those.

### Enforcement: plugin data guard

A plugin ships, in its `plugin.toml`, the entries that let a user reach it. The tray builds launcher entries only from manifest data: `[[shortcuts]]` with `export_to_launcher` (the default) become launcher apps, a `[launcher]` table becomes a launcher flow, and an action with `kind = "settings"` becomes "Settings > <name>". A plugin that leaves them out still installs and runs, so nothing else notices.

The explorer plugin shipped `[action.open]` with no shortcut and no flow, so its Open row in qol settings was the only way to start it.

`bin/check-qol-plugin-data.cjs` enforces this at edit time on a `plugin.toml` in a qol repository. It denies an edit that adds either gap:

- an `[action.open]` run action that no exported `[[shortcuts]]` entry with `action = "open"` and no `[launcher]` table reaches. `qol-launcher` (it would open itself) and `qol-alt-tab` (a hotkey picker) are exempt in the hook.
- a `qol-config.toml` beside the manifest with no `kind = "settings"` action. The tray hosts that page itself.
- a `[daemon] port` that another `plugin.toml` in a sibling plugin folder already declares. Whichever daemon starts second cannot bind it; before this rule only the runtime doctor check saw the collision.

A plugin with nothing to set (session, removeapp, explorer) ships no `qol-config.toml` and no settings action, and shows as a row on the core Plugins page instead of a settings page. The guard accepts that; never add a placeholder `qol-config.toml` to satisfy it.

A gap is a fact about the manifest as it stands, so it is a rule about the code as it stands: any edit that leaves a gap is denied, and `qac lint` reports every gap with or without `--base`, so CI fails while any plugin on main has one. It was first written as a rule about added code, and the explorer manifest that prompted it kept its gap on main because every later lint compared it with a base that already had it. There is no bypass: ship the entry in the same edit, or add a plugin that must not have one to the hook's exempt set with its reason.

Residual: the tray renders no plugin `[menu]` items (only its own Settings and mode toggle), so a tray menu entry is not plugin data and this guard does not ask for one. An open action under another id, or a window opened only by a runtime action, passes.

#### Plugin identity typed by hand

The same hook keeps a plugin's identity in its `plugin.toml`.
It denies a `.rs` edit in a qol repository, and `qac lint` reports a Rust file, that types one of these outside the plugin's own folder:

- a string literal equal to a manifest's `[plugin].id` or `uid`
- a string literal equal to the file name of its `[daemon].socket`, or a path ending in that name
- an integer literal equal to its `[daemon].port`, or a string literal holding that port

The values come from every `plugins/*/plugin.toml` on each run, so a new plugin is covered without a list.
The fix is the generated crate: `qol_plugin_ids::<folder, with - as _>::{ID, UID, SOCKET_NAME, PORT}`, which `libs/plugin-ids` builds from the same manifests.
A copy typed by hand keeps the old value when a plugin changes its id, socket or port, and nothing fails until the tray cannot find the plugin; qol-monorepo #568 moved every such copy to the crate.
A plugin may type its own values in its own folder, and test code (test files and `#[cfg(test)]` items) is not checked.
Three folders keep their copies: `libs/migrations` (frozen history: each migration names the ids as they were then), `libs/conventions` (every plugin builds against it, so it keeps the launcher window title and the reserved template id instead of depending on a crate that changes with every manifest) and `libs/plugin-ids` (the generated crate itself).
Like a manifest gap, a typed identity is a fact about the code as it stands: an edit that leaves one in the file is denied, and `qac lint` reports every one with or without `--base`.

Residual: only Rust is checked, since only Rust can use the crate, so JavaScript, Python and shell files pass. An id inside a longer string (`plugins/qol-memory`) and a value built with `concat!` or escapes pass too.

### Enforcement: setting text

Every qol setting takes effect when it is chosen, so no setting asks the user to restart something or press apply.
The Memory plugin shipped two descriptions that ended in "Restart Memory to apply.", and the Display settings card held changes behind an Apply row (see "Enforcement: settings row pointer").

`bin/check-qol-plugin-contract.cjs` (rule `applyStep`) reads the user-facing text of a plugin's `qol-config.toml`: the keys `label`, `title`, `description`, `placeholder`, `subtitle`, `detail`, `hint`, `tooltip`, `message`, `summary`, `note`, `button` and `name`, any key ending in `_label`, `_labels`, `_title`, `_description`, `_subtitle`, `_detail`, `_hint`, `_tooltip`, `_message`, `_text` or `_note` (so `card_description`, `row_subtitle`, `item_label` and `empty_message` are read), and every value of a `label_map`.
It denies text that:

- starts a sentence, or follows `please`, `then`, `first`, `and`, `or`, `must` or `you need to`, with `restart`, `relaunch`, `reopen`, `reload`, `reboot`, `quit and reopen` or `log out and back in` and, in the same sentence, says it `applies`, `takes effect`, `goes into effect` or is picked up: "Restart Memory to apply."
- says a setting `needs` or `requires` a restart, relaunch or reboot, or that a restart is `needed` or `required`;
- says something happens `after` or `until` a restart, relaunch or reboot;
- says a setting takes effect or applies after, on or at a restart, reload or launch;
- tells the user to press, click, tap, hit or choose Apply, to wait `until you apply`, or names an `apply button`.

An ordinary sentence with the same words passes: "Apply a theme to the whole window.", "Restart the daemon when it crashes.", "Reload devices from the bridge.", "Pick the preset to apply.", "What updates wait on this computer, and when it restarts."
The fix is in the code, not the text: make the setting take effect when it is chosen, then delete the sentence.

A restart sentence is a fact about the file as it stands, so the rule is about the code as it stands: any edit that leaves one in a `qol-config.toml` is denied, and `qac lint` reports every one with or without `--base`, so CI fails while any plugin on main has one.
An edit to a plugin's source is not blamed for its config text.

Residual: only `qol-config.toml` is read, so the same words in `plugin.toml`, in `qol-runtime.toml`, in Rust that draws text or in another language pass.
A reload or reopen that is not tied to taking effect passes, and so does a restart sentence worded outside the patterns above, such as "Changes show up next time Memory starts."
A key that is not text (`config_key`, `action`, `query`, `hide_values`) is never read.

### Enforcement: module layers

The layers in "Module layers" hold in code: `bin/check-qol-arch-code.cjs` denies a `.rs` edit, and `qac lint` reports a Rust file, that breaks one of the rules below.
`bin/module-layers.cjs` decides each module's layer from the table between the `module-layers` markers in this file, read on every run; when the table is missing or a row has no names, every rule passes.
It reads the rest from the code: a crate is the nearest `Cargo.toml` with a `[package]` table and a `src/` folder (`src/bin/` is left out), a plugin crate has a `plugin.toml` beside that `Cargo.toml`, and an app crate sits under `apps/`.
Each rule is about the code as it stands, so an edit that leaves a finding in the file is denied and `qac lint` reports it with or without `--base`.
Test files and `#[cfg(test)]` items are not checked.
Each message names the line and ends with `[qol-arch-code] fix it in this edit`.
Bypass one edit with `touch .claude/bypass-qol-arch-code`; `qac lint` in CI never consumes a bypass.

- **Upward import.** In a plugin crate, a platform, capability or config module may not name an adapter or presentation module: `crate::cli`, a `crate::{ui, ..}` group, or a `super::` chain that climbs to the crate root and names one. A `pub(in crate::..)` path is visibility, not a reference. The fix moves what both need into a capability or config module, or has the adapter pass it in.
- **Platform visibility.** In any crate, a module below the root declares its platform module private: `pub mod platform`, `pub(crate) mod platform` and `pub(super) mod platform` are refused, `mod platform;` and `pub(self)` pass. Callers use what the capability's facade re-exports.
- **Crate root.** In a plugin or app crate, `src/main.rs` holds only `fn main`, `mod`, `use` and `const`, and `src/lib.rs` only `mod`, `use`, `pub use` and `const`. A free `fn`, `struct`, `enum`, `trait`, `impl`, `static` or `union` there moves into the module that owns it.
- **Host call.** In a plugin crate, a platform or capability module does not read host config or host env and does not call qol-tray. The hook refuses three shapes:
  - a `qol_conventions` `ENV_*` constant;
  - a path through a `qol_conventions` route module;
  - a call to a host function.
  The `ENV_*` constants are the `pub const ENV_*` items in `libs/conventions/src/`. A route module is a module there that holds an `/api/` string. A host function is a free function of a lib crate (not `qol_conventions`) whose body names one of those, or calls another host function by a qualified path or an imported name. It is also a free function of the plugin's own root, adapter, config or presentation modules that does either. A presentation module may still load config for its own window. The adapter reads or calls the host and passes the value in.
- **Action table.** In a plugin crate, a module outside the root and the adapter layer may not `match` on two or more of the plugin's own action or query ids as string patterns. The ids are the keys of `[action]` in `plugin.toml` and of `[action]` and `[query]` in `qol-runtime.toml`. The adapter turns an id into a typed command once.
- **Daemon transport.** In a plugin crate, a module outside the root and the adapter layer may not name a lib module that reads an `ENV_DAEMON_*` constant, such as `qol_plugin_daemon::daemon`. Only the adapter runs or calls the daemon.
- **Manifest values read once.** `env!` or `option_env!` of a variable that the conventions build script sets with `cargo:rustc-env`, such as `QOL_PLUGIN_ID` or `QOL_DAEMON_PORT`, appears only in the crate root, once per variable, as `pub(crate) const PLUGIN_ID: &str = env!("QOL_PLUGIN_ID");`; other modules use the const.

When the rules landed (2026-11-20), qol-monorepo #556 and #601 had cleared every finding in the tree; qol-tray, the lib and tool crates and the vendored crates still held 113 upward imports and 543 crate root items, which is why those two rules cover only the crates named above.

Residual: the rules read syntax, not types or resolved names.
An import through a glob, a re-export, or a renamed module passes. So does a host function reached through a trait method, a closure or function pointer, or a method call.
A host call whose route is built from parts passes, such as `qol_plugin_api::host_exec::post_to_daemon` with a route the caller assembles.
An action id compared in an `if` chain, held in a map or matched one at a time passes.
A manifest value read through `std::env::var` at run time passes.

### Lint: `qac`

The edit-time hooks only see new violations, so existing debt stays invisible until someone touches the file. `qac lint [path ...]` runs the qol-arch-code, cross-platform, cicd, logging, plugin data and plugin-contract hooks over whole tracked and untracked files (the whole repo when no path is given), counting every violation already there. It never consumes a bypass marker, and it skips `vendor/` and `third_party/`. Each hook exposes `lintFile(path, content, baseline)` through `bin/hook-lint-mode.cjs`, so a new filter in any of them is linted too.

The rules come in two kinds, and lint treats them differently.
Rules about the code as it stands (a target_os cfg on a `use`, facade coverage, source layout, module layers, settings row pointer, setting text, adapter-exclusive helpers, allow attributes, plugin data, plugin identity, file system results thrown away, a process entry point's logger, crate dependency direction, runtime event names) hold or fail on a file alone, so lint checks them on every file.
Rules about added code (target_os placement, platform decision signals, settings, active monitor, design, test deadlines, logging, runtime event payload shape) compare a file with its earlier content, which a static file does not have.
Without a base, lint counts every line as added, which turns "do not add X" into "X must never exist".
`qac lint --base=<rev>` compares those rules with each file at `<rev>` instead: an unchanged file finds nothing, a changed file finds only what it added, a file git sees as moved since `<rev>` compares with its content at the old path, and a file new since `<rev>` counts in full.
CI runs `qac lint --base=<merge base>` over the whole repo, so rules about the code as it stands hold everywhere and rules about added code judge only the pull request.
A rule goes in one kind or the other, never both: a new rule reads `readBaseline` only when it is about added code. A missing entry, file or link is a fact about the code as it stands, never added code: comparing it with a base keeps every instance already on main.
`#[cfg(target_os)]` on a `use` outside `platform/` is owned by qol-arch-cross-platform; qol-arch-code leaves those lines to it so one line is never two findings.

Type `qac lint` as a bare prompt (the `hooks/qac-intercept.mjs` typed-verb hook answers with no model turn), run `/qac [path ...]`, or call `node scripts/qac.mjs lint --pretty`. Without `--pretty` it prints JSON; exit 0 is clean, 1 has findings, 2 is a bad verb, 3 is outside a git repository, 4 is a slip whose lane could not be forked, 5 is a gate that could not judge, 6 is a gate where only flaky judges failed.

While it runs, it writes `$XDG_RUNTIME_DIR/agent-progress/qac.json` (the spool softwords uses), so the claude-statusline bar shows files done out of total and then the finding count for ten seconds. Every run writes a self-contained HTML report to `$XDG_RUNTIME_DIR/qac/<repo>.html`: a filterable list of flagged files beside a code view that highlights each violating line with its note inline, located from the hook's `line N` references or its exported `LOCATORS` patterns (`src/locate.mjs`). `--open` is opt-in everywhere, including the prompt hook and `/qac`, and opens it in the default web browser rather than the `text/html` handler, so the console only gets one summary line.

`qac fix [path ...]` is the fix path. Most findings need a design move (a facade, a moved symbol, a contract field), so no rewrite runs blind: the typed-verb hook lints the paths (by default a batch of the files with the most findings, `FIX_FILE_LIMIT` in `src/qac.mjs`) and passes the findings, their line numbers and each hook's guidance, bypass hints removed, to the current session as context, with the rule to fix in place, never bypass or silence, and re-run `qac lint` on those files. When nothing is found it answers with no model turn. Each file in the report has a Copy fix command button.

### Slip ledger: `qac slip`

A qol pattern violation that qac did not catch is a missing rule, not a one-off.
When one turns up in a pull request review, a merge-gate failure, or from the user or an agent, record it with `qac slip <pattern> --from <url>`.
The ledger is `$XDG_DATA_HOME/qac-ledger/slips.jsonl` (default `~/.local/share/qac-ledger/`, beside the mistake ledger's data; `QAC_LEDGER_DATA` moves it), one entry per pattern keyed by its wording, append only like the mistake ledger.
A pattern's first sight forks a claude lane with `qol sessions fork` (the `opus` alias, effort high) in the qol-skills clone, briefed to add the rule with fixtures and tests in this plugin, and the entry records the lane key.
Later sightings only count, so one pattern never gets two lanes; a fork that failed is retried on the next sighting.
The ledger lock is held only to read, decide and append (the entry carries `lane: "forking"` meanwhile) and again to record the lane key; `qol sessions fork` runs outside it, so a concurrent recorder is never blocked on a slow fork.
The lane ends with `qac slip <pattern> --added`, or with `--infeasible <reason>` when no deterministic rule can see the pattern, and an infeasible pattern is never forked for again.
A fingerprint entry's brief settles it with `qac slip --fingerprint <fp> --entry <id> --added`: the entry id names the repository, because two repositories can share a fingerprint.
`qac slips` lists every pattern with its status. Help and exit codes: `qac help`.

### Gate: `qac gate`

`qac gate` is the verdict a feature loop waits for.
It runs the repo's judges over the working tree, compares the findings with a baseline, checks that nobody weakened the checks, and writes `gate.json` plus per-judge logs to `--out` (default `<git-common-dir>/qac/last-gate`).
The judges come from `.qac/judges.json` as committed at `--base` (default `HEAD`), never from the working tree, so an agent cannot edit its own judges; without one in the repo, the per-user file `$XDG_CONFIG_HOME/qac/judges/<repo_id>.json` is used, and without either the verdict is `could_not_judge` with `no judges: run qac init`.
Run `qac init` once per repo to write a starter config, and `qac init --exclude` to keep it out of the repository.

Trust comes before execution: a judge, setup or `--accept` command runs only after a person ran `qac trust approve`, which records the config's hash in `$XDG_STATE_HOME/qac/trust.json` (default `~/.local/state`).
`--accept` commands that start with one of the config's `accept_prefixes` need no approval, but only once the repo's config was approved: a repo with no approval entry, or an entry for an older config, honours no prefix.
An agent never runs `qac trust approve` for itself; `qac trust` alone reports what is still untrusted and exits 1.
A PreToolUse hook (`hooks/qac-trust-guard.mjs`) denies an agent-run `qac trust approve` in the spellings it can parse: bare `qac`, a `bin/qac` path, `node .../qac.mjs`, behind `VAR=x`, `sudo`, `&&`, `;`, `|` and `sh -c`. The typed prompt `qac trust approve` goes through the prompt hook, not Bash, and stays the user's path.
Residual: the hook reads the command text, it is not a sandbox. An agent that writes `trust.json` itself, builds the command from a variable, or runs it through another interpreter is not stopped; same-uid code can always approve.

Read the verdict, not the exit code alone:
- `findings`: a judge failed on something that was not already in the `--baseline`, or a tamper entry exists (a suppression added, a test deleted or moved out of the test globs, a file named in an `--accept` command that existed at the base and changed (`accept-edit`), a file hidden by a local exclude or by a `.gitignore` the lane added or changed (`untracked`), a protected file or file outside `--owned` changed, a file changed while the judges ran outside the judges' declared `report` paths (`mutated`; keep a `report` under an ignored path, because gate.json records the tree before the judges ran and a loop refuses a green whose worktree no longer matches it), a spec whose hash moved). Suppressions cover `#[allow(`, `#![allow(`, `#[ignore`, `{ skip: true }` and `{ todo: true }` besides the lint and test-skip markers; the scan reads every added line as text, so a `-diff` attribute or a NUL byte hides nothing. Protected by default: `.qac/**`, `**/rustfmt.toml`, `**/.rustfmt.toml`, `**/clippy.toml`, `**/.clippy.toml`, `**/.cargo/**`, `**/.claude/**`, `**/.gitattributes`. Fix the code; never the check.
- `flaky_only`: a test judge failed and then passed on a rerun, so it proves nothing either way. Treat it as infrastructure, not as green.
- `could_not_judge`: setup failed, a command is untrusted, a judge could not start, there is no config, or no judge runs locally (an empty `judges` list, or only `where: "ci"` judges). The code was not judged at all.
- `clean`: every judge that ran passed. Judges marked `where: "ci"` are listed in `omitted` and did not run.

Findings carry a `fingerprint` that stays the same across line moves and renamed values.
`--exclude-finding <fingerprint>=<file>` drops the findings with that fingerprint in that repo-relative file when the judge, not the code, is wrong; the same fingerprint in another file still counts.
`--baseline` works the same way: each baseline entry absorbs one finding of the same judge and fingerprint (a finding from an exit-code judge also needs the same exit code), so one old warning never hides a new one of the same rule.
When the same fingerprint is caught on the first attempt in several separate loops, `qac traps` lists it: the agents keep walking into it, so `qac slip --fingerprint <fp> --from <source>` records it and a rule lane is forked once it was seen in two loops.
Findings from judges that only report an exit code are not promotable to a rule.
`qac gate` run from a subfolder judges the whole worktree.
The typed `qac gate` prompt gives up after 110 seconds, but judges it already started keep running to their own timeout; run long judge sets from a terminal.
A throw inside qac exits 5 with a JSON error, never Node's exit 1 (findings). Flags, defaults and exit codes: `qac help --pretty`.

## Sibling skills

This skill covers code *layout*. Two sibling skills ship in the same plugin and cover orthogonal aspects of the same overall infrastructure-health story:

- **`qol-arch-cross-platform`**: symbol/import hygiene that catches dead_code-on-other-platform errors under `-D warnings`. The ones that compile on Linux, fail on macOS, and waste a roundtrip in CI to learn about. Hook bans `#[allow(dead_code)]`/`#[allow(unused_mut)]` outside `platform/` (forces honest cfg-gating instead of hiding the symptom) and `#[cfg(target_os)]` on `use` statements (almost always a refactor leftover that becomes `unused_imports`).
- **`qol-arch-cicd`**: the CI/release workflow contract. `RUSTFLAGS=-D warnings` everywhere, plugin CI matrix derived from `plugin.toml` `platforms`, strictness parity between CI and release builds (both `-D warnings` and `--locked`), conditional deps belong in `[target.'cfg(target_os = ...)'.dependencies]`. Hook lints workflow YAML and Cargo.toml at edit time.

Together, this skill prevents layout drift, `qol-arch-cross-platform` catches symbol-hygiene cracks, and `qol-arch-cicd` catches platform failures in CI.
