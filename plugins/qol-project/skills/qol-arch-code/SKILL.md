---
name: qol-arch-code
description: Use when designing or refactoring Rust plugins/libs that need clean source ownership, cross-platform support, capability-specific backend splits, native GPUI placement, headless-first CLI/plugin contracts, output categories or incidents. Defines plugin source-root hygiene, the src/ui/ presentation boundary, Rust module directory form and module layers, strategy-pattern compartmentalization (platform/ subfolders, trait + per-OS impls), capability-local backend boundaries, mandatory help/doctor commands and the doctor output contract, log/trace/command output, incident files and heals, and the qac guards. Triggers on plugin directory structure, loose files under src/, module file-plus-folder hybrids, platform-specific code, multi-OS support, OS-named files, Linux X11/Wayland/compositor splits, headless CLI design, plugin runtime actions, doctor commands, `log::`, `qol_runtime::probe!`, `println!`/`eprintln!`/`dbg!`, `qol incidents`, `qac lint`, or #[cfg(target_os)] sprawl.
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
- Within one `platform/` directory, use either flat OS modules or directory-backed OS modules uniformly. Never mix the two forms. The `fallback` or `unsupported` adapter counts as an OS module. When one OS adapter grows a second file, every sibling in that directory converts to the directory form in the same commit, even the ones that stay a single small file.
- A module that some but not all OS adapters of one `platform/` directory share, gated `#[cfg(any(...))]` on those OSes, sits in that `platform/` directory beside them under a name that says what it does. Code that every OS uses belongs in the capability, outside `platform/`.
- Do not create catch-all `common/`, `helper(s)/`, or `util(s)/` source directories. Name the capability or architecture boundary that owns the code.
- Make ownership refactors path-only first. Repair module wiring and stable facade re-exports, verify behavior, and review semantic changes separately.
- Before moving code, derive the inventory from the source tree and module declarations. Do not copy a file list or count into a skill as maintained truth.

## Plugin-specific directory hygiene

The plugin source root rule is in "Rust module and directory hygiene" above. On top of it:

- `src/ui/` is compiled Rust presentation: GPUI windows, views, panels, toasts, and presentation state. There is no plugin-root web UI.
- Keep feature-specific OS code in `src/<capability>/platform/`. Use `src/platform/` only for an OS service genuinely shared by multiple capabilities.
- Keep dependency direction inward: entrypoint/adapter -> capability -> platform facade. Presentation may consume capability state; domain code must not depend on GPUI or qol-tray action ids.
- Preserve stable public paths with facade re-exports when callers depend on them.

Before changing a grown plugin, follow "Refactoring an existing plugin" below. The canonical monorepo reference is `docs/plugin-layout.md`.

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
crate fails to build. The house convention is a named `fallback` (or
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

CI does not build an exotic target. A check of one (`rustup target add
x86_64-unknown-freebsd`, then `cargo check`/`clippy --all-targets` for that
target) also exercises the stub paths in dependency crates, so it catches
interface drift the three-OS matrix never sees; it is a local build, so run it
only once the user approved it ("CI builds and tests" in
`qol-workflow:qol-monorepo-rules`).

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

Conditional dependencies belong in `[target.'cfg(target_os = ...)'.dependencies]` tables of `Cargo.toml`, not in the source tree; `qol-arch-cicd`, rule 3, owns that rule and its hook. The `<os>.rs` source files then use those crates unconditionally.

## Output: log, trace, command output

Every line a qol process writes belongs to exactly one of three categories. Each category has one way to write it and one place it lands.

| Category | Write it with | Lands in | In `qol dev` |
|---|---|---|---|
| **Log** | `log::error!`, `log::warn!`, `log::info!`, `log::debug!` | qol-tray: its tracing subscriber, which writes stderr and the log file in `qol_log::log_dir()`. Every other process: stderr through `qol_log::init_stderr()`, which the tray relays into its daemon log for plugins. | Logs view, filterable by level and target (the module path). |
| **Trace** | `qol_runtime::probe!` | In debug builds, the trace file (`qol_config::trace_log_path()`), opened owner-only without following a symlink and left alone when another user owns it. In every build, the process's in-memory flight recorder (`qol_log::incident`, a ring of the most recent steps sized by `CAPACITY` in `libs/log/src/incident/recorder.rs`, repeats folded), which an incident file copies out. Key probes never name the key. A probe argument is evaluated in release too, so keep it cheap. See `qol-trace-discipline`. | Trace view, and `qol trace <target>`. In a prod build, `qol incidents`. |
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

- Every process except qol-tray's host binary calls `qol_log::init_stderr()` as the first statement of `main`. Without it every `log::` call in that process is dropped, because `log` discards records until a logger is installed. The bins that cannot depend on qol-log are exempt; "Process entry points start the logger" below lists them.
- A library never prints. When library code produces something a person should read, it returns it (a `String`, a report, a `Result`) and the calling `cli` module prints it. `host_exec::run_exec` returns `Err(message)`: `qol-tray exec` prints it, and the launcher turns it into a launch error.
- Moving a print into a `cli` module means moving the code that decides what to print, not wrapping the print in a helper called from daemon code.
- `writeln!(std::io::stderr(), ...)` is still a print. The same location rules apply to raw `io::stdout()` and `io::stderr()` handles.

### Incidents: prod evidence and self-heal

The user runs prod builds, where the trace file does not exist, so prod evidence comes from `qol_log::incident`:

- **Flows.** Wrap a user-visible sequence that can hang in a flow: `start_with_heal(name, heal)`, then `flow.expect(step, budget)` where the wait starts and `reached(name, step)` where it ends. One watchdog thread per process reports a step that misses its budget once. A process suspend postpones every deadline. Arm a budget only around work that cannot be slow while healthy, such as a window that must draw, never a disk write or an encode.
- **Incident files.** A missed step, a raised failure, a panic (`init_stderr` installs the hook), or a plugin daemon that exits with a failure writes `<qol_log::log_dir()>/incidents/<process>--<flow>--<step>.log`. The file holds what happened, a count, first and last times, the build, and the flight recorder's steps (or the daemon's last output lines). A repeat rewrites the same file, and each process keeps at most `KEEP_PER_PROCESS` files (`libs/log/src/incident/report.rs`). `qol incidents` reads them; `qol incidents help` has the verbs.
- **Raise.** `qol_log::incident::raise(flow, step, what, heal)` writes an incident at once, for a failure the code finds itself instead of by a missed budget, such as a counter that should stay at zero. Every call rewrites the file on the calling thread, so the caller limits how often it raises (qol-shot's `UnpresentedFrames`, in its capture flow).
- **Log steps.** In a process that called `init_stderr`, a warning or error logged through `log::` is also a flight recorder step, tagged `LOG_WARN <target>` or `LOG_ERROR <target>`, so an incident shows what a dependency complained about before it. Lower levels are not recorded, and neither is anything the tray's own logger writes.
- **Live trace.** Every `qol-plugin-daemon` listener answers the `trace` action with its newest flight recorder steps, from the listener thread and before the readiness gate, so a daemon that is starting or whose window thread hangs answers too. `qol incidents live <plugin>` prints them. Read a daemon this way before restarting it or building a traced copy: a restart throws the steps away. The tray process has no such read.
- **Heal.** The heal callback runs at most once per `HEAL_COOLDOWN_MS` per incident, and the cooldown lives in the incident file. A plugin heals by `qol_log::incident::restart_process()`, which exits with `HEAL_RESTART_EXIT_CODE`. The tray respawns the daemon and writes no death incident for that code. Before it restarts, a heal finishes or saves the user's work in flight.

### Enforcement

- **Compiler.** `[workspace.lints.clippy]` in the root `Cargo.toml` sets `print_stdout`, `print_stderr` and `dbg_macro` to `deny`, and every crate opts in with `[lints] workspace = true`. A crate with its own `[lints.clippy]` table cannot inherit, so it repeats the three lints. CI runs clippy with `-D warnings` for every affected crate on each OS it builds for, so a stray print fails the PR.
- **Edit time, the fastest check.** The `qol-logging` PreToolUse hook rejects an edit before it lands when it adds a print, a raw stdout or stderr handle, or a print allow outside the places above, or a `dbg!` anywhere outside tests. It answers in milliseconds, so an agent never waits for clippy to hear it. There is no bypass: the allowed places are the escape hatch.
- **Shell edits too.** The same hook also runs on Bash, because an agent once added `eprintln!` debug probes to `libs/peers` through a `python3` heredoc the edit-time check never saw. Before the command, it refuses one whose text carries a print into a qol `.rs` file through a write (heredoc, `sed -i`, `perl`, `python`, `node`, `tee`, `patch`, `git apply`, a `>` redirect). After the command, it compares every changed `.rs` file in the repo against its state before the command and tells the agent to remove any print the command added. Debug a runtime flow with `qol_runtime::probe!` or `log::debug!`, never a temporary print. Residual: the after-command check sees only the repo the command started in, and a print written into another repo slips past until clippy runs.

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
5. Get the move-only patch formatted, compiled, linted and tested (see "Verification matrix") before making behavior changes.

Then migrate cfg-sprawl to the strategy pattern:

1. **Identify the platform surface and capability boundary.** Grep for `#[cfg(target_os` and `compile_error!`. List every function/method that has platform-specific behavior, then ask whether the real boundary is OS, a feature capability, a display/windowing substrate, a service/session API, a hardware protocol, or a rendering/capture path.
2. **Group by feature first.** Cursor/input, window management, preview capture, theme detection, service control, protocol bridge, etc. Each feature gets a `src/<feature>/` module with `platform/` inside, OR a single top-level `src/platform/` if the surface is small. If one capability has multiple incompatible substrates, put backends under that capability and let the capability facade or OS adapter select the backend.
3. **Define the trait.** Look at the linux impl (usually the most complete) and write a trait that captures its public methods. Use `Result` for fallible operations.
4. **Move existing OS code into `<os>.rs` files.** Each implements the trait via `impl Trait for Platform`.
5. **Stub the missing OSes.** For a Linux-only capability, add `macos.rs` and `windows.rs` with stub `Platform` structs returning typed errors.
6. **Replace cfg gates in business code.** Import `Platform` from the platform module; call methods. Delete inline cfg blocks.
7. **Verify.** See "Verification matrix". The plugin must now compile on macOS, Linux, and Windows.
8. **Update `plugin.toml` if needed.** If the manifest declares `platforms = ["linux"]`, decide whether that's still correct (the binary now compiles cross-platform but may be runtime-stub on other OSes, keep `platforms = ["linux"]` so the host doesn't offer it where it's non-functional).

## Verification matrix

After refactor, the plugin must pass formatting, clippy with `-D warnings` over all targets, the build and the tests on every OS it builds for. In qol-monorepo CI runs those on the pull request; locally run only what compiles nothing, such as `cargo fmt --check` and `qac lint` ("CI builds and tests" in `qol-workflow:qol-monorepo-rules`). The OS matrix itself is `qol-arch-cicd`'s. Capability backends that cannot all run on one CI host should still have unit tests or mocks for backend selection and fallback behavior.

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
- Mixed flat and directory-backed OS module forms within one `platform/` directory, `fallback` and `unsupported` included.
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
- One test filter serves every qol-project checker: this hook and the cross-platform, output, design, owner and plugin-contract guards all call `production` and `isTestFile` in `bin/rust-serde.cjs`. Separate filters once disagreed, so `#[cfg(any(target_os = "macos", test))]` hid a platform cfg from the check above.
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
- Hover is `kit.pointable(element)` or `kit.lit(element)`, which light the words and icons inside and never touch a box (rule `hover`, `bin/hover-words.cjs`, "Hover lights the words" in `qol-gpui-theme`). `.hover(`, `group_hover(` and `.relight(` are refused everywhere outside `libs/gpui/src/kit.rs`; the kit itself is refused a hover that changes a fill, a border, a shadow or a corner. `WAKES` lists the files whose picture and arrow wake with a row, and `WATCHES` the files that follow the pointer with `.on_hover(..)` for something else than looks, each with its reason. Residual: a look driven by a pointer position that a view keeps itself through `.on_mouse_move(..)` is not seen.
- Text is `.text(TextStyle::…)`; no `.text_size`, `.font_weight`, `.font_family`, `.line_height`. Headings are `kit.heading`, `kit.heading_title` or `SettingsGroupHeader`.
- Keys in hints are a `qol_gpui::Key`, never a string.
- Every non-ASCII character a window draws is in the shipped fonts (the hook reads their cmap tables); anything else is `qol_gpui::icon::icon`.
- Every window looks the same because it cannot look otherwise (`bin/one-look.cjs`, tree rules over the whole file, every file that uses gpui):
  - `hidden-colour`: a colour is read from the theme (`kit.grounds.*`, `kit.washes.*`, a semantic hue, a named `qol_theme` shade, hue or mix). No hex colour in any spelling, no number inside `rgb`, `rgba`, `hsla`, `Rgba { .. }` or `Hsla { .. }`, no `gpui::white()`, no `mix_rgb`, `scale_rgb` or `rgba_from_rgb`, the kit included. `rgba(0)` is transparent and allowed.
  - `text-field`: only `libs/gpui/src/text_edit/` draws a text cursor; a window uses `TextFieldElement::on(ground)`.
  - `kit-part`: only the kit casts `SHADOW_FLOAT` and `SHADOW_RAISED` or draws the focus ring, and only `kit.rs` names `FOCUS_RING_EDGE` or `FOCUS_RING_HALO`; a window calls `kit.menu`, `kit.floating`, `kit.lifted`, `kit.raised`, `kit.focus_ring` or `kit.ringed`.
  - `space-name`: a gap, padding or margin is `px(SPACE_*)`: no bare number, no rem helper such as `.gap_2()`, no `rems(..)`, no local constant that repeats a rung of the ladder.
  - Residual: a colour computed by arithmetic on channels, a number bound to a name without a spacing word before it reaches `.gap(..)`, and a cursor or menu drawn from plain divs under neutral names are not seen. Hex in a `platform/` folder is left alone, because OS masks look the same.
- A key hint takes its word from the one list (rule `hint-word`, `bin/hint-word.cjs`, "Hint words" in `qol-gpui-theme`): outside `libs/gpui/src/word.rs`, no text literal stands beside a key (`kit.hint`, `hint_keys`, `hint_button`, `SettingsHint::new`, `HintDescriptor`, the keymap's `Hint`, `SettingsAnswer`, `settings_action_word`, `HintLabel::from_plugin`, or any call or tuple that starts with a `Key::…` or a `…KEY` constant), and a hint on `Key::ESC` or an `escape` binding names `Word::BACK`, `Word::CLOSE` or `Word::CANCEL` right there. The rule is off in a repository without that file. Residual: a literal bound to a variable first is not seen (the parts take a `Word`, so it does not compile there), and neither is escape reached through a key constant or variable.
- A key hint is drawn only from the table that runs the key (rule `live-hint`, `bin/live-hint.cjs`, "Hints that are true" in `qol-gpui-theme`). Outside the drawing parts (`libs/gpui/src/keymap/`, `hint_bar.rs`, `kit.rs`, `word.rs` and the settings `hint_bar.rs`), no code calls `kit.hint`, `hint_keys`, `hint_button` or `hint_labelled`, builds a `SettingsHint` or `HintDescriptor`, or puts a `Word` beside a key in a call or tuple. In a `Binding` table, every hinted row has a command unless it shows typing, dragging, the wheel or a held modifier, some handler in the window's folder asks `.action(&…keystroke, ..)`, and every hinted command has a match arm there that does something. The rule is off in a repository without `libs/gpui/src/keymap/legend.rs`. Residual: the lint cannot prove that `enabled` and `when` repeat the guards inside a handler, so a hint can still lie when they differ; read the handler to its end and test each state. A bare key chip (`Chip::Key`) without a word is not seen.
- Everything that takes a click lights up under the pointer (rule `click-lift`, `bin/click-lift.cjs`, "Hover lights the words" in `qol-gpui-theme`). Each `.on_click(..)` in a gpui file must sit on an element that goes through `kit.pointable`, `kit.lit`, `kit.highlight`, `kit.highlight_pick` or a kit part that lights. The rule follows the element's own chain, the variable it is bound to, `when` and `map` closures, helpers in the same crate or in `libs/gpui/src`, and the one child that fills it. A row the pointer selects, a text field, a click that only stops the event and the empty areas listed in `UNLIT` with their reason pass. The rule is off in a repository without `libs/gpui/src/kit.rs`. Residual: an element pressed through `.on_mouse_down` is not seen, because drags use it too; a component's own `.on_click` builder is judged where the component draws it, not at the call; and a light given in only one branch passes, so look at both branches of an `if`.
- What one click opens or does shows the hand, and what one click only selects keeps the arrow (rule `click-hand`, `bin/click-hand.cjs`, "The hand means one click acts" in `qol-gpui-theme`). Only `libs/gpui/src/kit.rs` names `.cursor_pointer()` or `PointingHand`. Each `.on_click(..)` must sit on an element that goes through `kit.pointable`, `kit.pressable`, `kit.highlight` or a kit button, followed the same way as `click-lift` (both use `bin/click-walk.cjs`). An element that one click only selects is listed in `SELECTS` with its reason, and a listed element that shows the hand is refused too. Text fields, clicks that only stop the event and the areas in `UNLIT` pass. Residual: a `SettingsRow` that misses `.only_selects(..)` is not seen, and a hand given in only one branch passes.
- Text you can type in shows the text pointer (rule `type-pointer`, `bin/type-pointer.cjs`, "Text you can type in" in `qol-gpui-theme`). Only `libs/gpui/src/kit.rs` names `.cursor_text()` or `IBeam`. `TextFieldElement::render` puts `kit.typable(..)` on the box itself. A function that draws the bare `caret_bar()` must call it, or every function in the same file that calls it must, and no text ends in `_` or a bar letter as a cursor (`"{}_"`). `DRAGS` lists the slider number, which shows the sideways arrows, with its reason. Residual: the rule sees that the function calls `kit.typable`, not which element it wraps, and a cursor drawn from a plain div is seen only when it borrows the focus ring's width (`kit-part`).
- A click in typed text puts the typing cursor at the clicked letter (rule `type-caret`, `bin/type-caret.cjs`, "The mouse in typed text" in `qol-gpui-theme`). Only `libs/gpui/src/text_edit/` finds a letter from a position: no other code calls `index_for_position`, `position_for_index`, `closest_index..` or `caret_at`, and no press handler reads the mouse position and places a typing cursor, itself or through a method of the same file. Every function that takes a press handler (`OnTextPress` or `impl Fn(&TextPress, &mut Window, &mut App)`) is read from the crate and from `libs/gpui/src`, and a handler given to one must use the press. Residual: a press that finds the letter in another file under another name is not seen.
- The mouse selects typed text the same way in every field (rule `type-select`, `bin/type-select.cjs`, "The mouse in typed text" in `qol-gpui-theme`). A handler given to a field passes its `TextPress` on whole, as an argument of its own, so `TextField::press_text` decides what a drag, a double or triple click and shift do. A file that uses `text_edit` has no handler that hears only a letter index (`Fn(&usize, &mut Window, &mut App)`), and no mouse handler that reads the click count, the modifiers, the position or the drag and selects in a text field, itself or through a method of the same file. Residual: a handler that hands the press to a function that ignores it passes, and so does a selection by hand through a method of another file.
- The same keys edit typed text in every field (rule `type-keys`, `bin/type-keys.cjs`, "The keys in typed text" in `qol-gpui-theme`). Outside `libs/gpui/src/text_edit/` no code calls an editing method of a text field (`backspace`, `delete_forward`, `insert_char`, `insert_str`, `paste`, `move_left` and its siblings, `cut_selection`, `selection_text`, `undo`, `redo`), no function that hears a key pushes to or pops from a `String` of its own, and no function that types gives backspace or delete a meaning of its own, unless it also calls `text_edit::apply_edit_key`. Residual: a home-made copy split over files passes, such as a key turned into an intent in one file and applied to a string in another.
- The same keys move through every list (rule `list-keys`, `bin/list-keys.cjs`, "The keys in a list" in `qol-gpui-theme`). Outside `libs/gpui/src/list_keys.rs` no `Binding` table names `Up`, `Down`, `PageUp` or `PageDown`, no match arm, comparison or `matches!` hears `"up"`, `"down"`, `"pageup"` or `"pagedown"`, no code asks `Key::UP.matches(..)` or its siblings, and none names a `ListStep` variant. A key held with the secondary modifier passes. `ELSEWHERE` lists the files whose arrows move no list and `ELSEWHERE_IDS` the single table rows, such as a scroll key, each file with its reason. Residual: arithmetic on `step.direction()` that wraps around is not seen, and neither are `Home` and `End` alone.
- Escape takes one step back and keeps nothing (rule `escape-back`, `bin/escape-back.cjs`, "Escape takes one step back" in `qol-gpui-theme`). No match arm, `matches!` or `Binding` gives Escape and Enter one meaning, no Escape arm, comparison or `Binding` leads to a name that keeps a change (`commit`, `save`, `keep`, `apply`, `accept`, `confirm`, `submit`, `choose`, `pick`, `finish`, `persist`), and a struct field `query`, `filter`, `search` or `needle` of type `TextField` needs `.step_back()` in its crate, or `.take()` when it is an `Option`. An arm that only answers `false`, `None` or returns passes, and so does `finish(None, ..)`. Residual: a save behind a neutral name such as `close()` is not seen, and neither is a `step_back()` that Escape never reaches.
- Sizes, ages and time spans come from one part (rule `plain-units`, `bin/plain-units.cjs`, "Sizes and ages read one way" in `qol-gpui-theme`). Outside `libs/config/src/text.rs` no window text puts a time unit (`s`, `min`, `h`, `days` and their other spellings), `ago` or a byte unit after a placeholder, says `just now` as a whole text, gives `plural` a time unit, glues a unit on, sets one beside a division, or lists byte units. A plugin's `cli.rs`, a log line, an error and a text that says `within`, `timed out`, `expects` or `larger than` pass. Residual: a unit held in a variable, and the libraries and tools outside the window folders, are not seen.
- A search that finds nothing says so in one form (rule `no-match`, `bin/no-match.cjs`, "A search that finds nothing says so" in `qol-gpui-theme`). In a file that draws with gpui, no text outside `libs/gpui/src/kit.rs` words it by hand (`No … match`, `Nothing matches`, `No results`, `0 hits`, `Nothing … about this`), and a file that draws a search field (a placeholder that starts with `Search`, `Filter` or `Find`) needs a call of `kit.nothing_matches(..)` in its plugin's `src`, or in its folder under `libs/gpui/src` or `apps/tray/src`. Log lines and errors pass. Residual: where one window has two searched lists, one call satisfies the rule for both, and a search field whose placeholder comes from a plugin's own file is not seen.
- A failure says "Could not" plus what failed (rule `could-not`, `bin/could-not.cjs`, "A failure says "Could not"" in `qol-gpui-theme`). In a file that draws with gpui or sends a notification, no text outside `libs/runtime/src/could_not.rs` words a failure another way (`… failed`, `… could not …`, `Couldn't`, `Failed to`, `Unable to`, `Error: …`), and none hands `error.to_string()` or `{error}` to a notice, a pop-up, `.because(..)`, `Refusal::new(..)` or a kept error or message. Log lines, returned errors, a plugin's `cli.rs` and its doctor pass, and so does a typed text that already starts with `Could not`. Residual: a raw error under another name, or returned as a `String` and shown in another file, is not seen.
- No text sends the user to another switch first (rule `switch-first`, `bin/switch-first.cjs`, "A switch opens its options" in `qol-plugin-gpui-surfaces`). In plugin, tray and kit source, no shown text says an option needs a switch turned on (`Turn on … first`, `Needs … turned on`, `Only works while … is on`). The option goes on that switch's page. Log lines, returned errors, a plugin's `cli.rs` and its doctor pass, and so does a text that names the system's own settings. Residual: a text worded another way, or one built from parts, is not seen.
- A key press that fails says so (rule `press-fails`, `bin/press-fails.cjs`, "A failure says "Could not"" in `qol-gpui-theme`). Three places are held to it. In `apps/tray/src/hotkeys/` no code calls `execute_action(..)` or its `try_` and `_with_input` forms; it calls `action_executor::press(..)`, which runs the action and shows one pop-up when it fails. In `apps/tray/src/plugins/action_executor/` no `let _ = child.wait()` drops how a started program ended. In a plugin's `src`, an `if let Err(..)` or an `Err(..) =>` arm that only logs is denied when a `Command`, `Action` or `Request` variant leads to it, through up to three functions of the same file, and everywhere when it opens the settings. The same goes for a failure that only the trace knows (`outcome=failed` or `outcome=error` in a string, outside a `trace_…` or `probe_…` helper) and for a call asked with `.is_err()` whose block says nothing; a closed window or channel (`.update(..)`, `.send(..)`) passes. Incident (2026-12-30): on a PC without a Bluetooth adapter, the keys that search, turn Bluetooth on and reconnect did nothing, because that failure went only to the trace. `send_failure`, `could_not`, `ReadResult::Error`, a returned `Err`, a kept error, notice or status, and an arm that ends in `None` pass, and so do the ending commands (`Kill`, `Stop`, `Tick`, `Reload`), saving state, a plugin's `cli.rs` and its doctor. Residual: a result dropped with `let _ =` or `.ok()`, a failure logged in another file, an `.is_err()` on a kept result, and an arm that hands on `None` to a caller that says nothing are not seen.
- Everything picked has its own picture (rule `tile-letters`, `bin/tile-letters.cjs`, "Everything you pick has its own picture" in `qol-gpui-theme`). Only `settings_panel/components/tile.rs` turns a name into letters: no other window, tray or plugin file calls `letters_for(..)` or holds a string that starts with `letters:`. The drawings in `libs/gpui/src/pictures/`, the spec grammar in `libs/config`, Key Remap and tests pass. The contract lint holds the declarations: rule `ownPicture` denies a `plugin.toml` action a key can run, and a fixed `select` or `string_array` choice, whose picture is missing, is letters or is the same as another on that card (the On and Off sides of a switch are one card with their Toggle and need none), and rule `lookupPicture` denies a field that finds its choices with a `query`, or a list with a `lead`, without `lookup_picture`. A made-up picture name fails `every_action_picture_is_one_the_library_draws` and `every_shipped_contract_parses_and_validates` in `libs/config/tests/contract_cards.rs`. Residual: a spec put together from parts, two names for one drawing on a card, and a daemon that sends the same wrong picture for everything are not seen.
- An action is offered only on the systems that can do it (rules `elsewhere` and `rawRefusal` of the contract lint, `bin/works-here.cjs`). Code in a `platform/` folder that can only refuse says so through a `qol_runtime::NotHere` constant, which names the actions it takes away and the reason. Each named action, and every shortcut and settings row that leads to it, then has `platforms = [..]` in the plugin's own files without that system, and an action left out of a system needs a `NotHere` there that says why. A capability that only some systems have is a default of the trait instead of a stub per system. A `fallback`, `other` or `unsupported` file speaks for the listed systems without a file of their own. Doctor, cli and test code, adapters of one session type (`x11`, `wayland`), Key Remap, and a repository whose actions take no `platforms` pass. Residual: a function that checks something first and then always refuses is not seen, and neither is a refusal outside a `platform/` folder.
- An empty list says "No" plus what is missing (rule `empty-list`, `bin/empty-list.cjs`, "An empty list says "No" plus what is missing" in `qol-gpui-theme`). No text outside `libs/runtime/src/absent.rs` words it another way (`Nothing here`, `Nothing found`, `Nothing to choose`, `None yet`, `No … yet`, `No … is open`, `This … is empty`), no `Row::new(..)` starts with a typed `No …`, and `no(..)` takes no `yet` and no full stop. A count of zero (`0 =>`), a missing `empty_message` and a `settings_tag(..)` never read `Empty` or `None`, and a settings file counts a list only through `count_label(..)`. A plugin's `empty_message` is held to the same form by the contract lint rule `emptyList`. Log lines, returned errors, a plugin's `cli.rs` and its doctor pass. Residual: a text of another form, or a typed `No …` that is not the first text of a `Row::new(..)`, is not seen.
- Heights of 28 px or more, radii and added spacing constants (rule `spacing`) sit on the ladders read from `libs/theme/src/lib.rs`.
- Depth comes from the theme: no hand alpha, `BoxShadow`, line width or literal opacity. Chips are `kit.chip`, windows are `kit.window()` and square, every scrolling list ends in `kit.scroll_cue` and tracks a `SelectionScroll` handle, a full-height column of rows scrolls, a running phrase never ends in an ellipsis, and no surface draws a coloured side line.
- Settings scope composes recipes: no leaf `.bg`, `.text_color`, `.border`, `.rounded` outside the recipe owners, no raw `kit.palette.<field>` beyond the semantic hues, one focus owner, spinners only through the components.
- A row that opens shows it (rule `opening`, "Rows that open" in `qol-gpui-theme`): a settings file outside the components that names ↵ `open` (`Word::OPEN` or `"open"` after a comma, in `Some(..)`, in `.verb(..)` or after `=>`) or an opening action (`Action::Open…`, `Enter::Open…`, `RowAction::Open…`, whatever the row's verb reads) must call `.opens(` itself when it builds `SettingsRow`s, else a file beside it must; and only the components call `pictures::chevron`. Residual: it checks a file, not each row, so a second opening row in a file that already calls `.opens(` passes, and an action that opens a level without an `Open` name is not seen.
- A row that launches shows it (rule `launching`, "Rows that launch" in `qol-gpui-theme`): a settings file outside the components that names a `Launch…` or `Visit…` action (`Action::`, `Enter::`, `RowAction::`) must call `.launches(` itself when it builds `SettingsRow`s, else a file beside it must. The app name comes from `qol_apps::desktop_integration::default_app_name`, one backend per OS behind the platform strategy, never a `cfg` branch in the caller. Residual: it checks a file, not each row, and an action that opens another app without a `Launch` or `Visit` name is not seen.
- The arrow is the only mark a settings row ends in (rule `ending`, "Row endings" in `qol-gpui-theme`): no file in the settings scope, the components included, names `Icon::Enter`, `Icon::Copy`, `Icon::Reveal`, `pictures::open_outside`, `settings_action_mark` or `settings_copy_mark`. A row that acts right here ends in its action word, `settings_action_word(id, verb, busy, row, kit)`, with the spinner beside it while it runs; a core settings page that names a `RowAction::` or `Action::` variant and never calls it fails rule `settings-page`. Residual: it matches those names, so a new mark drawn under another name is not seen.
- One slider (rule `slider`): a slider is `CompactSlider::render(CompactField::new(id, at, number), slider, change, cx)` from `qol_gpui::settings_panel::number_slider`, which owns the drag, the typed entry and the key glow and reports only previews and commits; typing is on unless `CompactField::typing(false)`, and a look it lacks becomes a `CompactField` option there. The parts under it (`NumberSlider`, `SliderField`, `compact_track`, `NumberEdit`) are crate-private to qol-gpui. Outside `libs/gpui/src/settings_panel/number_slider/`, a function that turns a pointer into a fraction of a track fails: it subtracts a left edge (`.left()`, `origin.x`) and divides by a width, or reads `.x` alone from `canvas::to_normalized`; a function that also reads a second axis (`.top()`, `origin.y`, a height) is a canvas map and passes. A file that calls `compact_track`, `slider_track` or `slider_drag_track` and never names `SliderField` fails too: that is how two sliders once kept the shared drag under a bar and percent of their own. A slider with named stops uses `CompactField::stops`. The rule judges the whole file: any edit that leaves a hand slider in the file is denied, and `qac lint` reports every one with or without `--base`. Residual: a slider moved only by keys is not seen, and a function that maps a pointer to a column index is flagged.

The settings page shape, derived from the core tool pages. A file
under `apps/tray/src/settings_surface/` that implements `CustomSettingsBreadcrumbs`
must:

- lay every row out through `SelectionScroll::scroller(id, settings_list(), settings_rows(), rows, ground)`, which fills the page height and scrolls by the pixel; arrow keys move the selection and call `SelectionScroll::reveal(index)`, and the wheel never moves it (rule `wheel-steps`, "Lists, focus and resizing" in `qol-langs:gpui-conventions`; theme guard `every_settings_page_list_scrolls_natively_in_the_page_height` refuses a `visible_range` window);
- group rows under `SettingsGroupHeader::new(title, Some(colophon), kit)`;
- put values on the right in `settings_value_group()` (`settings_value_text`), and end each row the way "Row endings" in `qol-gpui-theme` says, never in a button (`settings_action_affordance` is retired);
- name its keys in `settings_hints` with `SettingsHint::new(Key::…, Word::…)`;
- route the keys that move through `ListStep` (rule `list-keys`), the rest through `intent(..)` and `escape_step(..)`, never raw key names;
- open every deeper level as a page card: once `settings_breadcrumbs` can name a crumb, the same file draws that level with `deck::render(kit, card, DeckFrame { .. })` over its page, as Shortcuts and Hotkeys do, and never swaps the page's own rows for the level's rows.

The rules above judge added code, except `slider`, `hint-word`, `live-hint`, `click-lift`, `hover`, `click-hand`, `type-pointer`, `type-caret`, `type-select`, `type-keys`, `list-keys`, `escape-back`, `plain-units`, `no-match`, `could-not`, `press-fails`, `empty-list`, `tile-letters`, `switch-first`, `hidden-colour`, `text-field`, `kit-part` and `space-name`, which judge the whole file: an edit that leaves one in the file is denied, and `qac lint` reports every one with or without `--base`. The settings rules about the code as it stands are tree rules in "Enforcement: settings row pointer" and "Enforcement: settings page list".
Only violations the edit introduces are reported, counted per rule, so an unrelated
edit to a file with existing debt passes and a second copy of that debt does not.
Test files (the shared test filter in "Enforcement: PreToolUse hook"), `*.test.js`,
`generated-*` files and `vendor/` are skipped, and the rules that read the whole file
read it without its test-only items. Test code never hides the code after it,
such as an out-of-line `#[cfg(test)] mod tests;` declaration.

To audit a tree, run the guard directly. It exits 1 if any file is flagged:

```bash
node plugins/qol-project/bin/qol-design-guard.cjs <qol-monorepo> apps/tray/src/settings_surface
```

Bypass one edit with `touch .claude/bypass-qol-design`, or N edits with
`echo N > .claude/bypass-qol-design`.

Implementation: Node.js (`bin/check-qol-arch-code.cjs`): Claude Code requires Node, so the dependency is free across Linux, macOS, and Windows. Wired through the shared hook launcher in `hooks/hooks.json`, which uses `CLAUDE_PLUGIN_ROOT` when Claude provides it and resolves the installed Codex plugin cache when Codex does not.

### Enforcement: settings row pointer

Every settings row answers the mouse the way it answers the keyboard.
Incident (2026-11-29): the Brightness row of the Display settings card was a `SettingsRow` with no `.on_click(..)`, so it took no click, and nothing at edit time looked for the missing call.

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

### Enforcement: settings page list

"One list per page" in `qol-project:qol-gpui-theme` owns the rule: a settings page walks at most one collection known only at run time, and beside it stand only commands and passing notices.
It is a fact about the code as it stands, so `qac lint` reports every page with or without `--base`.
It runs in lint only, never at edit time: a page is put together across functions and files, and one edit holds one of them.

`bin/settings-lists.cjs` (rule `page-list`, run by `bin/check-qol-arch-code.cjs`) judges the pages built in Rust.
It reads each crate that draws settings pages once, test code left out and the panel kit in `libs/gpui/src/` skipped.
It follows every function that builds rows through its branches, loops, iterator chains and the helpers it calls, and keeps per page the collections walked and the rows that show state.
`bin/rust-origins.cjs` names a collection by where its data comes from: it traces the walked expression back through `let`, `for`, closures, parameters and helper returns to a field or an argument.
Arrays, constants and ranges written in the code have no such origin and are not lists.
No page, plugin or field is named in the rule.
The finding stands on the line of the row or list that does not belong, in the function that puts the page together.

`pageList` in `bin/check-qol-plugin-contract.cjs` judges every page of a `qol-config.toml` and of the tray's own `*-config.toml` files.

Residual: a command that has nothing to do with the list passes beside it, and so does a fact written as the detail text of a command.
A row behind an `if` with no `else` counts as a passing notice unless it shows a value or a switch.
A collection reached through a trait method, a function pointer or a type from another crate has no known origin, so it is not counted.
A function that stacks whole pages with `deck::render(` is not judged itself; the pages it stacks are.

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
- A bin whose package is in the normal dependency closure of `libs/log`. The closure follows `[dependencies]` and `[target.*.dependencies]` paths from `libs/log/Cargo.toml` onward, resolving `workspace = true` through the root `[workspace.dependencies]`. Dev and build dependencies are not followed. Such a bin cannot depend on qol-log without a cycle.
- A bin whose package `.config/hakari.toml` lists under `[final-excludes] workspace-members`. qol-log depends on workspace-hack, so a package kept off it cannot depend on qol-log.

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

Counts are compared before and after the edit, so existing uses only block when they grow; `qac lint` without `--base` lists them. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: a path built by hand from `HOME` or `XDG_CONFIG_HOME`, or a settings window drawn outside the contract, passes this guard. The per-plugin `validate_contract_defaults_match_type` test catches a config type that drifts from the contract.

### Enforcement: active-monitor guard

Every gpui window is placed from the runtime's monitor signal. qol-tray picks the active monitor once (`pick_active_monitor`, the newer of cursor and focus), windows open through the `qol-gpui` kit with a monitor from `MonitorTracker` (`snapshot_monitor()` or `resolve_active_monitor()`; toasts take `snapshot_cursor` corners), and only `qol_gpui::monitor` builds an `ActiveMonitor`. Saved window placement, a cursor read outside the tracker, a window's own display and gpui's primary display are not the signal.

Incident: PR #96 built an `ActiveMonitor` from saved window placement and ranked it above the signal, so settings opened from the launcher on the secondary monitor reopened on the monitor it was saved on.

`bin/check-qol-arch-code.cjs` enforces this at edit time for production Rust under a crate's `src/`, outside `vendor/` and `third_party/`. It denies an edit that adds any of:

- a gpui window opened outside the kit: `.open_window(` in any crate but `qol-gpui`
- an `ActiveMonitor` built outside `qol_gpui::monitor`: any `ActiveMonitor::from_*(` constructor but the signal decoders `from_event` and `from_key`, anywhere but `qol-gpui`'s `src/monitor.rs`
- a window centered on the primary display: `Bounds::centered(None, ..)`
- saved window placement picked as the monitor: a new `.remembered_monitor(` call

The `.remembered_monitor(` item exists because a later draft ranked `remembered_monitor` above the tracker, the PR #96 shape without building an `ActiveMonitor`, and the guard passed it.

Counts are compared before and after the edit, so existing uses only block when they grow. `qac lint` without `--base` lists them all. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: the guard sees tokens, not data flow. It misses a kit opener that ranks another value above the signal without building an `ActiveMonitor` or calling `remembered_monitor`, a cross-process open that carries no monitor (the settings POST), and the tray's own focus and cursor stamping. Placement tests in `libs/gpui/tests/placement.rs` and guest runs cover those.

### Enforcement: tool-match guard

Per-tool behavior lives in the strategy for that tool. A `match` on the tool in shared code is a second registry that drifts from the facade, so every new harness would have to be added in two places and the second one is the one that gets forgotten.

`bin/check-qol-arch-code.cjs` enforces this at edit time for Rust under `/libs/terminal-sessions/src/cli/` and `/plugins/cli-sessions/src/`. The shape is `match tool {` or `match <name>.tool {`, so `match s.tool {`, `match session.tool {` and `match tool{` are denied, while `match status {`, `match toolbox {`, `match tool_name {` and `if tool == Tool::Pi {` pass. Exempt paths are `/builtins/` (the strategies themselves), `/tests/`, `/test/` and `/session/tool.rs` (the one tool-keyed completion policy table).

It denies an edit that raises the count of such matches in a file above the count in the file's baseline, with the message "tool match violation". Move the variant behavior into `builtins/<tool>/`, a registered strategy or a `platform/<variant>/` module and consume the facade. Existing matches only block when they grow, and `qac lint` lists them all. Bypass one edit with `touch .claude/bypass-qol-arch-code`. The cli-sessions law that this guard serves is "Naming and per-tool backends" in `qol-plugin-cli-sessions`.

Residual: the guard sees the token shape only. A chain of `if tool == ..` comparisons, a `matches!(tool, ..)`, a `match` on a binding that was copied out of the tool (`let kind = session.tool; match kind {`), a table keyed by tool outside `session/tool.rs`, and code outside the two scoped roots pass. Review catches those.

### Enforcement: enum match guard

A `match` over an enum the workspace declares names every variant. A `_ =>` arm turns the compile error a new variant would raise into a silent default, and the same fix was once made by hand in three crates. Write the variants the arm stands for joined with `|` instead.

`bin/check-qol-arch-code.cjs` enforces this at edit time through `bin/qol-enum-match-guard.cjs`. In production code it finds each `match` that has an unguarded `_ =>` arm and whose other arms name `Enum::Variant` paths of one enum (through a module path, `&`, a `name @` binding or `|` alternatives; `Self::Variant` resolves to the type of the enclosing `impl` block). It then reads that enum's declarations from the workspace: one `git grep` over the `.rs` files of the repository, tracked and untracked but not ignored, outside `vendor/` and `third_party/`, plus enums the edited file itself declares. The match is a violation when a declaration holds every variant the arms name and has variants they do not name; the message "enum match violation" lists them as `line N: \`_ =>\` stands for Enum::A, Enum::B`. An enum marked `#[non_exhaustive]` is skipped, because other crates must keep a wildcard for it.

Allowed: matches on `Option`, `Result`, strings, numbers and tuples, enums declared outside the workspace (`std::io::ErrorKind`, `serde_json::Value`), an outside enum whose name a workspace enum shares but whose variants it lacks, a guarded `_ if .. =>` arm, a binding catch-all such as `other => other`, which hands the value on, and test code. The guard only reports wildcards the edit adds: per enum, a file may not hold more such matches than its baseline, so an edit to the arms of a match that already had its wildcard passes. `qac lint` without `--base` lists all of them, and with `--base` only the ones the change added. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: the guard reads syntax, not types. A match whose arms name variants through a `use Enum::*` import, a binding catch-all that falls back instead of handing the value on, and an `if let` with an `else` pass. For the case rustc can see, a `_` that stands for exactly one variant, clippy's `match_wildcard_for_single_variants` is the type-aware check.

### Enforcement: quoted line guard

A file a Rust test reads through `include_str!` and checks with `CONST.contains("...")` changes together with those quotes: edit the quotes in the test first, then the file. The tests only run in CI, so a quote left behind fails minutes later instead of at the edit.

Incident (2026-11-09): PR #522 rewrote lines of `register.tsx` in the sessions engine that three tests in its `mod.rs` quote verbatim, and all three failed on every OS.

`bin/check-qol-arch-code.cjs` enforces this at edit time through `bin/qol-quote-guard.cjs`. For an edited file that is not `.rs`, it reads every `.rs` file of the nearest package crate (not nested crates, `target/` or `vendor/`), finds each `const` or `static` `&str` set by `include_str!("<path>")` that resolves to the edited file, and collects its quotes: a string literal (plain, escaped or raw) passed straight to `NAME.contains(..)`, and each literal of a `for needle in [..]` array whose loop body calls `NAME.contains(needle)`. It denies an edit after which the file lacks a quote it held before, with the message "quoted line violation" naming each quote as `file:line NAME.contains("...")`. A negated `!NAME.contains(..)` is a retired text, not a quote. An edit whose old text is not in the file fails open. `qac lint` without `--base` reports every quote the file lacks; with `--base` only the ones the change removed. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: a quote built at run time (`format!`, `concat!`, a constant, a needle array that holds anything but literals), an include path through `concat!(env!(..))`, an included `.rs` file, and a test that adds a quote the file never had all pass; the CI test run catches them.

### Enforcement: owner guard

A concept with one owner is named only through that owner. The repo declares its owners in `.qac/owners.json` at its root; each entry names the owner folders, what to use instead (`use`), and the exceptions (`allow`). An owner is a path prefix, so it may be one file when the folder around it must not type the token (`active_window.rs` in the `window foreground` entry). A lock test in the owning crate (`tests/owners.rs`) fails when the entry disagrees with the owner's own definition, so the rule is derived from the code it protects, not from a list typed into this hook. With no `.qac/owners.json`, the guard does nothing.

Read `.qac/owners.json` for the entries and what each owns; a deny names the entry and its `use` text. The rule each entry holds is stated by the skill of its area, such as the `window chrome` entry in `qol-plugin-gpui-surfaces`, the `action marks` entry in `qol-gpui-theme`, and the `window foreground`, `foreground by other means`, `popup focus retry`, `desktop opener` and `input presses` entries in `qol-langs:macos-window-activation`. Outside the owner folders the guard denies an edit that adds an owned item, by the kind of entry:

- **Names and labels** (the `os` entry, owner of `qol_platform::Os`): a string literal that is exactly an OS name or label from the entry (`"linux"`, `"Windows"`), including inside macros, raw strings and byte strings; the standard library's `consts::OS` or `consts::FAMILY`, a brace or glob import of either, or `std::env::consts` imported under another name; a runtime `cfg!(.. target_os ..)`; and `CARGO_CFG_TARGET_OS`, in code or in a string. Allowed: `#[cfg(target_os = ..)]` attributes and `cfg_if!` arms that pick code at compile time (the cross-platform rules own those), `windows_subsystem = "windows"`, comments, OS names inside a longer string (a target triple, a TOML test fixture in a raw string, the `Contents/MacOS` folder), `consts::ARCH` and `consts::EXE_SUFFIX`. Incident (2026-10-17): PR #174 added a fourth OS name list to qol-config inside a `platform/` folder, which the platform decision rule exempts; so the owner guard has no folder exemption, and only the owner's folder may name the OS.
- **`calls` and `entry_points`**: a call to an owned function outside the listed entry functions in the owner folders. The function is the innermost `fn` around the call, so a closure counts as the function it sits in, and an exception names a file and a function. A function definition, an import, a comment, a string and a longer identifier (`window_is_override_redirect`) are not calls. `calls` with no `entry_points` retire a function in every file, the owner included.
- **`texts` and `paths`**: one of the texts as a whole string literal (a byte or C string that ends in one NUL counts as the text without it, so `b"CGEventTapCreate\0"` handed to `dlsym` is the text `CGEventTapCreate`), or one of the qualified paths (such as `dirs::cache_dir`) in code: a call, the path passed as a value (`or_else(dirs::data_dir)`) or a brace import (`use dirs::{cache_dir}`). A text inside a longer string, a comment and a longer identifier (`dirs::cache_dir_v2`) pass, and an exception names a file and the text or path. A path of one name, such as `is_pid_alive`, owns the name itself: it matches however the code reaches it, through any module, an import, a re-export or a wrapper of the same name, and a local variable of that name is refused like the method.
- **`prefixes`, `const_texts` and `const_numbers`**: a whole string literal that starts with a prefix; the value of every `pub const NAME: &str` the owner folders declare outside tests; and the value of every `pub const NAME: <integer type> = <decimal literal>;` there, read without its `_` separators, type suffix and leading zeros (`42_700u16` is `42700`). The guard reads those values from the owner's files on every run, so a new constant joins the rule with no edit to the entry. The entry's `skip` list names the values it leaves out, each with a `why`; a skipped number is written as that plain decimal, so `{"text": "1"}` drops a constant whose value is 1. An owned number is refused as an integer literal in code (`42700`, `42_700u16`, either end of a range) and inside a string literal that holds it as a whole number (`"127.0.0.1:42700"`), and an `allow` item names the file and the plain decimal. A string that is itself an owned text, or starts with a prefix, is reported once.

Unlike most guards it includes tests, because a test that types `"linux"` instead of `Os::Linux` is where a copy hides. An entry with `"scope": "production"` leaves test files and test-only items out (the shared test filter in "Enforcement: PreToolUse hook"), for a call that tests make on purpose, such as a fixture that probes a pid. Counts are compared before and after the edit, so existing uses block only when they grow; `qac lint` without `--base` lists them all. An `allow` item frees every use of one text in one file, so keep an excepted call in a file that holds nothing else (window-actions' `app_front.rs`), and prefer an entry point on the owner that makes the item unnecessary (`foreground::front_self`, `ActiveWindow::read`). Bypass one edit with `touch .claude/bypass-qol-arch-code`; `qac lint` in CI never consumes a bypass.

Residual: the guard reads tokens. It misses a name or text built on purpose (`concat!("li", "nux")`, a char array), a path reached through a glob import or a renamed module (`use dirs::*`, `use dirs as d`), an OS read from outside the program (`uname`, `/etc/os-release`), a call the entry does not list (an X11 property such as `_MOTIF_WM_HINTS`, `msg_send!` with a selector), and any concept that has no owner entry yet. An entry that guards a way of doing something, not one name, also misses every spelling it does not list; the skill of its area states those (`qol-langs:macos-window-activation`, "What qac enforces, and what it cannot see"). Owned numbers miss a number built at run time (`40_000 + 2_700`, a `format!` of parts) or written in hex, octal or binary, one inside a comment, and one with a letter or a fraction attached (`port42700`, `42700.5`); a constant declared by an expression, a `pub(crate)` or private constant, or a test-only constant is not owned. Each new owner is closed by adding its entry and its lock test.

### Enforcement: heal guard

A heal repairs host state that drifted (an autostart entry, a stuck key, an icon, an audio transport), and a heal written by hand brings its own trigger, its own retry and its own sleep. The Heal contract (`qol_host_fixes::heal::Heal`, in `libs/host-fixes`) gives them one shape that starts from an event and one conformance suite.

`bin/check-qol-arch-code.cjs` enforces this at edit time through `bin/qol-heal-guard.cjs`. It reads production Rust by text, since the trait lives in another crate and the guard sees only the file. It denies an edit that leaves in the file:

- a `fn heal_*` or `fn repair_*` (any visibility, `async`, a method) in a file that has no `impl Heal for` (`impl heal::Heal for` and `impl<T> qol_host_fixes::heal::Heal for` count)
- an `impl Heal for X` in a file with no `heal::conformance(` call inside test code (a `#[cfg(test)]` module or a `#[test]` fn of the same file)
- a sleep or timer call in a file that has an `impl Heal for`: `sleep(`, `sleep_until(`, `interval(` and `interval_at(` under any path, `Timer::after(`, `Timer::interval(`, `Timer::at(` and a `.timer(` method call. A heal starts from an event, never from a clock; one that must wait for the host waits for the event that says the host is ready.
- an `impl Heal for X` whose `tier()` returns `Tier::Reversible` and whose `triggers()` lists only `Trigger::Startup`, written in the fn or in a `const` or `static` of the same file. A reversible heal changes a host setting, and the host can turn it back while qol runs: list the event that checks it again, such as `Trigger::Event(RuntimeEventKind::MonitorsChanged)`.

A heal also says what the user is told when it cannot fix the host: `Heal::blocker` returns a `Blocker` (id, title, body) and `heal::conformance` refuses a heal whose text is empty or whose blocker carries another id. The `Runner` reports every run to the process's one `Reporter` (`heal::report_to`). The tray's reporter, `apps/tray/src/features/host_blockers`, writes healed, failed and needs-user outcomes to the log that prod keeps and holds a `Ledger`: an open blocker is shown once, until it clears or its text changes. A heal whose owner keeps one `Runner` for the life of the process spends its budget once, so a fix the host undid is told, not repeated. A blocker that is not a heal goes through `host_blockers::raise`. Never show a blocker with a notification call and a flag of its own.

Incident (2026-12-04): the flipping heal of qol-tools/qol#649 ran once at tray start, Mint's NVIDIA autostart loaded `AllowFlipping=1` from `~/.nvidia-settings-rc` at login, and every qol window ran at 60 fps on 165 Hz monitors with no log line and no notice. Fixed by qol-tools/qol#675.

Allowed: the file that declares `trait Heal`, test code and test files, a reversible heal that lists any trigger besides `Startup` or lists none the guard can read, comments and strings, a call to a heal (`heal_icons()`), a name that only contains the word (`reheal_icons`, `healthy`, a bare `heal` or `repair`), a `fn sleep` definition and a `.sleep()` method. `vendor/` and `third_party/` are not judged. There is no blanket retry-loop rule: a loop is judged only through the sleep or timer it holds.

The guard judges the whole file, not only what an edit adds: any edit that leaves a hand-rolled heal in the file is denied, and `qac lint` reports every one, also with `--base`. A `repair_*` that migrates qol's own data is named `migrate_*` or `reconcile_*` instead. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: a trigger list built at run time or kept in another file, a hand-made warning that never names a heal (the GPU driver mismatch notice in the tray and the Secure Input and Karabiner notices in keyremap still keep their own flags), a heal named otherwise (`fix_`, `restore_`, `reconcile_`), a heal in a closure, a conformance call in a sibling test file (`tests.rs`, `tests/`) of the implementing file, a delay called through a re-exported wrapper and a generated impl pass. A `fn repair_*` that repairs qol's own data or a pure string is not a host fix and matches the text all the same.

### Enforcement: host change guard

A change qol makes to the PC as root and that stays (an apt pin, a udev rule, a driver option) belongs to a setting. The setting lives in the profile, and a heal makes the PC match it when the tray starts and when a setting or the synced profile changes. A command or a button that writes the file once is not enough: a new PC, a reset and a synced profile then show a choice the PC does not follow.

`bin/check-qol-arch-code.cjs` enforces this through `bin/qol-host-change-guard.cjs`, over the whole file, also in `qac lint --base`. That code acts on every stored setting is another rule, "Settings do something" in `qol-tray:qol-tray-core`. This guard denies:

- a string in production Rust that names a system config place in a crate that runs commands as root (`run_privileged`, `spawn_privileged`, `run_pkexec`, `run_elevated`, `run_root`, `run_script`), while no heal follows it. Places are the config folders under `/etc` (`apt`, `modprobe.d`, `udev`, `systemd`, `sysctl.d`, `polkit-1`, `mintupdate` and the like). `/Library/LaunchDaemons`, `/Library/LaunchAgents`, `/Library/PrivilegedHelperTools` and a `netsh advfirewall firewall add` or `set rule` count in any crate. A heal follows the place when it lists `Trigger::Startup` and `Trigger::SettingsChanged` and names the module that holds the place; it sits in the same crate, or in any app or plugin when the place is in a library.
- an `impl Heal for X` that lists `Trigger::SettingsChanged` and does not list `Trigger::Startup`, reads no setting (`profile::`, `config::`, `settings::` or `config.`), has no test in the same file that names each of the two triggers, or is never run for one of them by a call such as `driver_hold::spawn_follow(Trigger::Startup)` in another file of the crate.

`BY_HAND` in the guard lists the files that changed the PC on a button or a command before this rule, each with what the user presses. They pass because nothing puts them back yet. Take a file off the list when its change gets a setting, and never add one.

Incident (2026-12-29): the NVIDIA driver pin was applied by a terminal command only. The user counted on it, an update installed a driver the running kernel did not match, and qol-shot was drawn by the CPU until a restart. Fixed by qol-tools/qol#773.

Residual: a change made without root (gsettings, a file in the home folder), a path built from parts, a root command under another name, a place that is only read (it matches all the same when the crate runs commands as root), and whether the heal does the right thing, which its tests must show.

### Enforcement: timer loop guard

A loop that waits a fixed 16 ms and then notifies redraws on its own clock. On a display that does not run at 60 Hz it wastes frames or drops them, and on X11 it never lines up with the compositor. Motion asks for the next frame instead.

`bin/check-qol-arch-code.cjs` enforces this at edit time through `bin/qol-motion-guard.cjs`, which reads production Rust through the shared lexer (`lexRust`), so comments and strings are blank. It denies an edit that leaves in the file a `.timer(<duration>)` call when the duration is 50 ms or less and the call sits in a `loop`, `while` or `for` whose body reaches a notify, a refresh or a wake send. The message names the fix: `request_animation_frame` for continuous motion, or a timer to the next step boundary for a stepped animation. A chain of `on_next_frame` alone is no fix, since Wayland sends no frame callback to a window that draws nothing.

- The duration is read from `Duration::from_millis`, `from_micros`, `from_nanos`, `from_secs`, `from_secs_f32` and `from_secs_f64` with an integer or decimal literal, a sum, difference, product or quotient of literals (`1_000_000_000 / 60`, `1.0 / 60.0`), or a `const` or `static` of the same file (a `Duration` constant, or an integer constant inside `from_millis(NAME)`, also as `Self::NAME`). A duration it cannot read (a constant of another crate, `Motion::SETTLE.duration`, a variable) is not judged.
- A loop reaches a notify when its body calls a name that starts with `notify` (`cx.notify()`, `notify_all(`), one that starts with `refresh` (`window.refresh()`, `cx.refresh_windows()`) or one that starts with `wake`, sends on something named `wake*`, or sends a `Wake*` event. It also reaches one through a function of the same file whose body does, however many calls deep.
- `for` in an `impl Trait for Type` header or a `for<'a>` bound is not a loop. A timer outside every loop (a one-shot delay) is not judged, and neither is a loop that never reaches a notify.
- The notify must be reached on every pass. A notify inside an `if`, `else` or `match` body, or after a `continue` (also a `let ... else { continue }`), notifies only when the data changed, so that loop is a sampler, not motion. alt-tab's live preview loop waits 50 ms, captures, and notifies only when the pixels changed; it was the false positive that taught this.

Allowed: 51 ms and longer, every duration the guard cannot read, a notify outside the loop that holds the timer, test code, comments and strings. `vendor/` and `third_party/` are not judged. The whole file is judged, as in "Enforcement: heal guard". Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: a loop that reaches a notify through another file, a timer whose duration is a constant of another file, a loop written as recursion (a task that spawns itself), and a `thread::sleep` or `Timer::after` loop are not seen. An animation that skips its notify with a branch or a `continue` (while hidden, say) passes as a sampler. A helper of the file counts as notifying when any line of it notifies, so a sampler that calls an always-notifying helper on every pass still matches, and so does a debounce that waits for an event first.

### Enforcement: frame period guard

A frame period typed into code is right on one display, and no monitor's refresh rate can move it. The period comes from `qol_frame_pacing`, which reads the monitor's rate.

`bin/check-qol-arch-code.cjs` enforces this at edit time through `bin/qol-frame-period-guard.cjs`. In production Rust under `libs/gpui/`, under any `src/ui/` folder and in picker code (a folder or file with `picker` in its name), it denies an edit that leaves in the file:

- `Duration::from_millis(16)`, `(17)` or `(33)`, with a path in front, a type suffix (`16u64`, `33_u64`) or spaces
- `Duration::from_nanos(1_000_000_000 / N)` or `Duration::from_micros(1_000_000 / N)` where N is a literal (`60`, `1_000_000_000u64 / 60u64`)
- a `const` or `static` named `FRAME_*` whose type is a `Duration`, an `Instant`, an integer or an atomic, or whose name ends in a time unit (`_MS`, `_US`, `_NS`, `_MILLIS`, `_MICROS`, `_NANOS`, `_SECS`, `_HZ`, `_FPS`)

A period that only waits in loops that never draw is not a frame period and passes: a literal or a `const`/`static` whose every use sits inside a `loop`, `while` or `for` (its header counts) that reaches no notify, refresh or wake, by the timer loop guard's reach test. The compositor unmap poll in `libs/gpui/src/popup_window` (16 ms samples) and the macOS front retry schedule (16, 50, 100 ms ...) were the two false positives that taught this. A period used outside a loop, or one no code uses, still counts. `vendor/gpui/` and `libs/frame-pacing/` are exempt because they own the numbers; `vendor/` and `third_party/` are not judged at all. Other folders, test code and test files, comments and strings pass, and so do a divisor that is a variable (`1_000_000_000 / hz`), 15, 18, 32 and 34 ms, `from_micros(16_666)` and float seconds. The message names the fix: take the period from `qol_frame_pacing`. The whole file is judged, as in "Enforcement: heal guard". Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: the guard reads names and numbers. A period held as a bare integer (`const POLL_MS: u64 = 16;` then `from_millis(POLL_MS)`), written as `from_millis(1000 / 60)` or float seconds, or built in another crate is not seen, a float `FRAME_*` period with no unit in its name passes, and a `FRAME_*` integer that counts frames or pixels matches the type. A `FRAME_*` constant typed `f32` or `Pixels` is geometry and passes, as layout constants such as the launcher's `FRAME_TOP` are.

### Enforcement: poll guard

A loop that sleeps, or waits on a timer, and then looks again is a poll: it wakes on the clock, not on the change it waits for. Apple's energy guide labels such a loop "Not recommended" and asks for investigation above one idle wakeup per second; Microsoft lists periodic timer wake-ups as a battery anti-pattern. qol waits on the change.

`bin/check-qol-arch-code.cjs` enforces this at edit time through `bin/qol-poll-guard.cjs`. In production Rust it denies an edit that adds, inside a `loop`, `while` or `for` body (the timer loop guard's loop reader), a call to:

- `sleep(`, `sleep_until(` or `sleep_ms(` with any path in front (`std::thread::sleep`, `tokio::time::sleep`), never a method `.sleep(` on a value or a `fn sleep` definition
- `.timer(` (gpui's executor timer), `Timer::after(`, `Timer::interval(` or `Timer::at(` (smol, async-io)
- `time::interval(` or `time::interval_at(`
- `park_timeout(` or `park_timeout_ms(`

Only polls the edit adds are judged: each call is keyed by its callee and argument text, and a file that already held the same call as many times passes, so the 278 polls that predate the guard pass until someone touches their argument. `qac lint` judges against the lint base, as CI does with `--base`. Test code, comments and strings pass, and a blocking receive with a deadline (`recv_timeout`, `wait_timeout`, `wait_timeout_while`) is an event wait, not a poll. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

A justified poll goes in `.qac/polls.json` of the repository as `{"allow": [{"path", "text", "why"}]}`: `path` is the repo-relative file, `text` a piece of the call (spaces ignored, `std::thread::sleep(RECONNECT_DELAY)`), and `why` names the event that does not exist or the failure the loop retries. An entry with an empty `why` counts for nothing. Two kinds belong there: a signal with no change event, sampled only while shown, and a retry backoff.

Which wait replaces the poll:

| The loop waits for | Wait on |
|---|---|
| a stop request | the drop of the channel feeding the worker (`recv` ends when every sender is gone); `CancellationToken` or a `watch` sender drop in async code |
| state another thread sets | a `watch` channel, or a `Condvar` with `wait_while` and the predicate under the mutex, never a bare notify |
| a result for a gpui window | a channel the window awaits in a spawned task, as Zed returns search results, not an `executor.timer` tick |
| a change in visibility or focus | a send from the code that changes it (the settings sampler is nudged from `render`) |
| a file or config | `notify` on the parent directory, filtered by path; re-read on every event and on an overflow or rescan flag, since events are hints |
| a process exit | `tokio::process::Child::wait` for a child; `waitpid-any` (pidfd, kqueue `NOTE_EXIT`, a process handle) for any pid, with ESRCH meaning gone |
| OS state | the OS notification: Core Audio property listeners, `CGDisplayRegisterReconfigurationCallback`, `NSWorkspace` notifications on the workspace center, `WM_CLIPBOARDUPDATE`, BlueZ `PropertiesChanged`, `ext-data-control-v1` on Wayland |
| a level meter, CPU load | a sample, only while the surface is shown, at the slowest rate that reads right (Microsoft's peak meter sample uses 125 ms; `sysinfo` needs at least `MINIMUM_CPU_UPDATE_INTERVAL`); registered |
| the macOS clipboard | a `changeCount` sample, since macOS posts no pasteboard event; registered |
| a gamepad | `gilrs` `next_event_blocking`, not a sleep loop |

The OS does not throttle for us: App Nap skips an app that is audible or in front, so a meter beside playing audio runs at full rate unless the code stops it.

Residual: a poll written as recursion (a task that spawns itself after a timer), one hidden in a helper of another file, and a short `recv_timeout` used only to recheck a flag are not seen. An edit that changes the argument of an old poll counts as a new poll. Stale registry entries are not reported.

### Enforcement: eager drop guard

`bool::then_some`, `Option::or`, `unwrap_or`, `map_or`, `ok_or` and `get_or_insert` take their argument by value, so it is built before the condition is read. When that argument is a type with a `Drop`, a false condition builds it and drops it at once. Alt Tab crashed this way on every close by W: `(!created.is_null()).then_some(Self(created))` wrapped a null CF reference, and its drop called `CFRelease(NULL)`, which traps.

`bin/check-qol-arch-code.cjs` enforces this through `bin/qol-eager-drop-guard.cjs`. In production Rust it denies an edit that adds one of those calls whose argument is `Self(..)`, `Self { .. }`, `Name(..)` or `Name { .. }`, where the same file holds `impl Drop for Name` (`Self` resolves to the enclosing `impl`). Use the lazy form: `then(|| ..)`, `or_else`, `unwrap_or_else`, `map_or_else`, `ok_or_else`, `get_or_insert_with`. Only calls the edit adds are judged; test code passes. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: a type whose `Drop` lives in another file, a constructor function (`Name::new(..)`) and a value built in a `let` before the call are not seen.

### Enforcement: ignored result guard

A loop that awaits a call per item counts only the calls that succeeded. When it drops each result and returns the length of the collection it looped over, a call that failed by returning `undefined`, `false` or an error value is reported as done, and the user reads a count of work that never happened.

Incident (2026-12-03): PR #668 closed sub-forks with `for (const key of found) await recordRun($, 'done', ..)` and then `return found.length`, while `recordRun` returns `undefined` on a failed write, so the close message counted records that were still open. Its claude review passed it.

`bin/check-qol-arch-code.cjs` enforces this at edit time through `bin/qol-ignored-result-guard.cjs`, for `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, `.cjs`, `.mts` and `.cts` files with comments, strings, templates and regex literals blanked. It denies an edit that adds a `for (const|let|var x of <iterable>)` loop (also `for await`) whose body holds an `await <callee>(..)` statement that drops its value, followed in the same block by `return <iterable>.length` or `.size`, when the same file reads the value of `<callee>` somewhere else (`= await callee(`, `(await callee(..)) !==`, `return callee(`, `=> callee(` and the like). That last condition separates a call that answers with a value, such as `recordRun`, from one that throws on failure, such as `fs.promises.writeFile`, whose loop may count by length. The message "ignored result violation" names the loop line, the callee and the count, and the fix is to keep each result and count only the calls that succeeded, or report the ones that failed.

Allowed: a callee whose value the file never reads, a result kept, assigned, pushed or compared, a count of another collection, a length returned after the enclosing block ends or in another function, an iterable that is a call (`of pick(items)`), `for..in`, a call that is not awaited, test files (`*.test.*`, `*.spec.*`, `tests/`, `__tests__/`, `examples/`), `.d.ts`, and `vendor/`, `third_party/` and `node_modules/`. Only what the edit adds is judged: a file may not hold more such loops per callee and iterable than its baseline, and `qac lint` with `--base` reports only the ones the change added. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: the guard reads one shape. A count kept in a variable that grows on every pass whatever the call returned (`await f(x); n += 1`), a `Promise.all(items.map(..))` followed by `items.length`, a callee whose value only another file reads, a loop over a copy of the collection (`of [...found]`), and Rust (`let _ = f(x)` in a loop, then `.len()`) pass; review catches those.

### Enforcement: duplicate key builder guard

One function owns how a key is made. When two functions of a package build the same key, a change to the rule, such as trimming a name, lands in one of them, and a lookup that crosses the two misses without an error.

Incident (2026-12-23): kmrh47-skills PR #45 added `refKey(ref)` in the tasks plugin's `core/turn.mjs`, while `partyKey(party)` in `core/tasks.mjs` already returned the same `${kind}:${name.toLowerCase()}`. Its review found it, not qac.

`bin/check-qol-arch-code.cjs` enforces this at edit time through `bin/qol-key-builder-guard.cjs`, for the same script files as the ignored result guard. It denies an edit that adds a top-level function whose whole body returns a string made of two or more values, when another top-level function in the package returns the same string. Parameter names, unused parameters, destructuring, type annotations, arrow or `function` form, and template, `+` or `[..].join('..')` spelling make no difference. The package is the nearest folder with a `package.json`, `Cargo.toml` or `.claude-plugin/plugin.json`, or the repository. Export the function that exists and call it. When the edit moves the function, delete it at its old place first. `qac lint` also runs this rule in repositories outside qol-tools, where the edit hook stays silent; `--base` reports only what the change adds. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Allowed: another separator, field or normalisation, a string with one value, the same key in another package, two bare parameters under other names (`${row}:${col}` and `${host}:${port}`), a body that reads a name from the file around it, a parameter with a default value, and the test, example, vendored and generated files the guard skips.

Residual: a key written inline (`const key = ..` inside a function, as `partiesOf` in the same PR did), a method, a nested function, a body with a statement before the `return`, and Rust (`format!`) pass. Review catches those.

### Enforcement: stale snapshot guard

A file read before a slow call is old by the time the call returns.
While a subprocess or a request runs, another process can write the same file, and a write built from the first read puts the old values back over the new ones.
Read the file again after the call and merge the result into that copy, or hold the file's lock from the read to the write.

Incident (2026-12-23): kmrh47-skills PR #45 read its link cache into `before`, asked GitHub through a `gh` subprocess that may take five seconds, and then wrote the cache with `answers?.[index] ?? before[key]?.thing`, so a state that another session had stored in between went back to the old one. A review found it, not qac.

`bin/check-qol-arch-code.cjs` enforces this at edit time through `bin/qol-stale-snapshot-guard.cjs`, for the same script files as the ignored result guard.
Within one function, or the top level of a script, it denies an edit that adds these three steps in this order:

1. `<name> = ..` whose value calls a reader on a file: a function named `read..` or `load..`, or one of the same file that calls such a function.
2. A blocking call: `spawnSync`, `execSync`, `execFileSync` or `fetch`, a function of the same file that reaches one, or a parameter whose default is one (`ask = askGitHub`).
3. A writer called with the same file expression: a function named `write..` or `save..`, or one of the same file that calls such a function, whose value uses `<name>`, directly or through variables assigned after the call.

The message "stale snapshot violation" names the write, the read and the blocking call with their lines.
`qac lint` also runs it in repositories outside qol-tools, because the incident was in one; the edit-time hook stays silent there.

Allowed: `<name>` read again after the call, a lock (`withLock`, `lockSync`, `underLock`) that holds both the read and the write, a function the file calls inside a lock, the unchanged copy written back (a restore), a file piped through the call as its input, an append, a writer of the same file that reads it again before writing, a call on a path that returns, breaks or sits in another branch than the write, and the test files and vendored folders the ignored result guard leaves out.
Only what the edit adds is judged, and `qac lint --base` reports only what the change added. Bypass one edit with `touch .claude/bypass-qol-arch-code`.

Residual: a reader, writer or blocking call that another file wraps under a name that says neither, a file named by two different expressions or inside argument-less `loadState()` and `saveState(..)`, a value derived from the copy before the call and written after it, a destructured read (`const { links } = readJson(file)`), other awaited work such as a promisified `execFile` or a timer, a loop that comes back to the write, a database row, and Rust pass; review catches those.

### Enforcement: duplicate regex guard

A regex that decides what is valid, such as what counts as a link, is a rule with one owner.
A second copy in the same package drifts: after the next change one file accepts what the other refuses.
Export the named regex, or better the function that applies it, and import it.

Incident (2026-12-23): kmrh47-skills PR #45 declared `WEB_LINK = /^https?:\/\/\S+$/i` in the tasks plugin's `core/pins.mjs`, where `pinOf` decides what a valid pin is, and again in `core/tools.mjs`, so the typed tools and the command line could accept different pins. A review found it, not qac.

`bin/check-qol-arch-code.cjs` enforces this in `qac lint` only, through `bin/qol-duplicate-regex-guard.cjs`, for the same script files as the ignored result guard.
It reports a regex literal, named or inline, whose pattern another file of the same package assigns to a top-level `const`, `let` or `var`. The message "duplicate regex violation" names both places.
Flags that do not change what matches (`g`, `y`, `d`) are ignored.
The package is the one the duplicate key builder guard uses.

It runs in every git repository `qac lint` is pointed at, not only qol-tools ones, because the incident was outside them.
It never blocks an edit, because moving a rule to its owner holds two copies until the last file is changed.
It is a rule about added code: with `--base` it reports only a copy the change added.

Allowed: a pattern too small to be a rule (fewer than three characters or classes, such as `/^\d+$/` or `/\r?\n/`, or fixed text such as `/\.mjs$/`), the same pattern in two packages, test files, vendored `_kit/` copies, `vendor/`, `third_party/`, `node_modules/`, `dist/`, `target/`, hidden folders, and nested packages and repositories.

Residual: the same rule spelled differently (`[/]` for `\/`, `new RegExp(..)`), two inline copies with no named one, a regex named inside a function, a class or an object, two copies in one file, and a check repeated without a regex pass; review catches those.

### Enforcement: duplicate time format guard

A package builds each time format, such as `HH:MM` from a `Date`, in one exported function. A second hand-built copy drifts: one gets seconds, padding or UTC and the other does not, so two lines of the same screen show the same moment differently.

Incident (2026-12-23): kmrh47-skills PR #45 added `localClock` to the tasks plugin's `core/text.mjs`, while `core/tools.mjs` already built the same `HH:MM` with its own `two` helper and kept doing so. Its review found it, not qac.

`bin/check-qol-arch-code.cjs` enforces this in `qac lint` only, through `bin/qol-time-format-guard.cjs`, for the script files and the package boundary of "Enforcement: duplicate key builder guard". It reads every place where two or more `Date` getters (`getHours()`, `getUTCMonth()` and the like) are joined into text: a template, `+` with a quoted separator, `[..].join(':')`, or names that hold the getters. It reports one when another file of the package joins the same units, in the same order and zone, with the same separators. A day and a clock in one string count as two formats. The message "duplicate time format violation" names every copy; export one function from the module that owns the package's text helpers and import it.

It never blocks an edit, because the shared function is written before the copy is removed. `qac lint` also runs it in repositories outside qol-tools, where the incident was; `--base` reports only what the change adds, and no marker silences it.

Allowed: other units, separators or zone, a copy in another package, arithmetic (`getHours() * 60 + getMinutes()`), a `new Date(..)` built from units, comments, strings, and the test, vendored and built files the key builder guard skips.

Residual: two copies in one file, `toISOString().slice(..)`, `toLocaleTimeString` and `Intl` options, a format built from a duration, units read through destructuring or an object, and Rust pass; review catches those. Padding is not compared, so a padded and an unpadded clock count as the same format.

### Enforcement: test-only caller guard

A public function is worth its tests only when production code calls it. In a library, rustc's dead code check trusts every reachable `pub`, so a constructor or helper that only tests call passes CI and ships as API nobody uses. When the function restores host state, the cost is the user's: the path that should run it (a setting turned off, an uninstall, a shutdown, an error unwind) never does.

Incident (2026-12-12): `SessionStore::release_residency` in `libs/host-session` drained a plugin's resident records and had a unit test, but no production caller, so turning residency off and uninstalling a plugin left the host as qol had changed it. The screenshare planning reviews found it, not qac.
Incident (2026-12-22): PR #744 (at d1bcd99ff) added `Keymap::defaults` and `keymap::always` in `libs/gpui/src/keymap/mod.rs`, and every caller of both was a test. The guard then judged only functions named after a restore verb, so both passed.

`bin/check-qol-arch-code.cjs` enforces this in `qac lint` only, through `bin/qol-test-only-caller-guard.cjs`. It reports every `pub` fn (any `pub(..)` visibility, `async`, `const`, `unsafe`, a constructor, a method) that no production Rust in the repository calls. The message "test-only caller violation" names the fn; the fix is to call it from the production path that needs it in the same change, or drop it and let the tests use what production uses.

What counts as a caller depends on the fn:

- An associated fn or method: `Type::name`, also through `Self`, type arguments, a type alias, a renamed import or a macro's type argument. `Other::name` and a local, field or module called `name` do not count.
- A method also counts any `.name(` call, since the guard does not know the receiver's type.
- A free fn: `module::name`, or the bare name in its own file, in a file that imports it or has a glob import, and in a file that defines a macro.
- Any of them: a string in an attribute, such as `#[serde(default = "config::enabled")]`.

Test code never counts as a caller and is never judged: a `#[cfg(test)]` item, a `#[test]` fn, `tests/`, `tests.rs`, `examples/`, `benches/`, a `testing` module, a `test_*` file or folder, and a crate that others take only as a dev-dependency. Put a helper that only tests need in one of those. A crate under `vendor/` or `third_party/` counts as a caller only when its manifest depends on a crate of this repository, as the vendored gpui does. `target/`, `node_modules/`, hidden folders and nested repositories are skipped.

Not judged: a private fn, a fn whose own `cfg` names `test`, a fn with an attribute that may register or export it (`#[no_mangle]`, `#[tauri::command]`; only inert ones such as `#[must_use]`, `#[inline]`, `#[allow]` and `#[cfg]` are looked through), and a file outside a git repository.

It never blocks an edit, because a function is often written before its caller. It is a rule about added code: `qac lint --base` reports only a fn the change added, or one whose last caller in the same file the change removed, so CI judges the pull request that adds the fn and never fails on one already on main; `qac lint` without a base lists them all.

Residual: a method passes when any type's method of that name is called, and an associated fn when another type of the same name has it called. A fn passes when its only production caller is itself, another uncalled fn, or a branch that never runs. A pull request that removes the last caller from another file is not seen, since that file's change leaves the fn untouched. Review catches those. A fn that only code outside the repository calls, or whose call a macro builds from name pieces, is reported although it is used.

### Enforcement: plugin data guard

A plugin ships, in its `plugin.toml`, the entries that let a user reach it. The tray builds launcher entries only from manifest data: `[[shortcuts]]` with `export_to_launcher` (the default) become launcher apps, a `[launcher]` table becomes a launcher flow, an action with `kind = "settings"` becomes "Settings > <name>", and every other action a key can run becomes a launcher action by itself (`PluginManifest::launcher_actions`). A plugin that leaves them out still installs and runs, so nothing else notices.

Incident: the explorer plugin shipped `[action.open]` with no shortcut and no flow, so its Open row in qol settings was the only way to start it.

`bin/check-qol-plugin-data.cjs` enforces this at edit time on a `plugin.toml` in a qol repository. It denies an edit that adds either gap:

- an `[action.open]` run action, the plugin as an app, that no exported `[[shortcuts]]` entry with `action = "open"` and no `[launcher]` table reaches. `qol-launcher` (it would open itself) and `qol-alt-tab` (a hotkey picker) are exempt in the hook.
- a `qol-config.toml` beside the manifest with no `kind = "settings"` action. The tray hosts that page itself.
- a `[daemon] port` that another `plugin.toml` in a sibling plugin folder already declares. Whichever daemon starts second cannot bind it; before this rule only the runtime doctor check saw the collision.

A plugin with nothing to set ships no `qol-config.toml` and no settings action, and shows as a row on the core Plugins page instead of a settings page. The guard accepts that; never add a placeholder `qol-config.toml` to satisfy it.

A gap is a fact about the manifest as it stands, so it is a rule about the code as it stands: any edit that leaves a gap is denied, and `qac lint` reports every gap with or without `--base`, so CI fails while any plugin on main has one; as a rule about added code it once let the gap that prompted it stay on main. There is no bypass: ship the entry in the same edit, or add a plugin that must not have one to the hook's exempt set with its reason.

Residual: the tray renders no plugin `[menu]` items (only its own Settings and mode toggle), so a tray menu entry is not plugin data and this guard does not ask for one. An open action under another id, or a window opened only by a runtime action, passes.

#### Plugin identity typed by hand

The same hook keeps a plugin's identity in its `plugin.toml`.
It denies a `.rs` edit in a qol repository, and `qac lint` reports a Rust file, that types one of these outside the plugin's own folder:

- a string literal equal to a manifest's `[plugin].id` or `uid`
- a string literal equal to the file name of its `[daemon].socket`, or a path ending in that name
- an integer literal equal to its `[daemon].port`, or a string literal holding that port

The values come from every `plugins/*/plugin.toml` on each run, so a new plugin is covered without a list.
The fix is the generated crate: `qol_plugin_ids::<folder, with - as _>::{ID, UID, SOCKET_NAME, PORT}`, which `libs/plugin-ids` builds from the same manifests.
A copy typed by hand keeps the old value when a plugin changes its id, socket or port, and nothing fails until the tray cannot find the plugin.
A plugin may type its own values in its own folder, and test code (test files and `#[cfg(test)]` items) is not checked.
Three folders keep their copies: `libs/migrations` (frozen history: each migration names the ids as they were then), `libs/conventions` (every plugin builds against it, so it keeps the launcher window title and the reserved template id instead of depending on a crate that changes with every manifest) and `libs/plugin-ids` (the generated crate itself).
Like a manifest gap, a typed identity is a fact about the code as it stands: an edit that leaves one in the file is denied, and `qac lint` reports every one with or without `--base`.

Residual: only Rust is checked, since only Rust can use the crate, so JavaScript, Python and shell files pass. An id inside a longer string (`plugins/qol-memory`) and a value built with `concat!` or escapes pass too.

### Enforcement: setting text

Every qol setting takes effect when it is chosen, so no setting asks the user to restart something or press apply.
Incident: the Memory plugin shipped two descriptions that ended in "Restart Memory to apply.", and the Display settings card held changes behind an Apply row.

`bin/check-qol-plugin-contract.cjs` (rule `applyStep`) reads the user-facing text of a plugin's `qol-config.toml`: every key `TEXT_KEY` in that file matches (text keys such as `label` and `description`, and keys with a text suffix such as `card_description`), and every value of a `label_map`.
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

Residual: the rules read syntax, not types or resolved names.
An import through a glob, a re-export, or a renamed module passes. So does a host function reached through a trait method, a closure or function pointer, or a method call.
A host call whose route is built from parts passes, such as `qol_plugin_api::host_exec::post_to_daemon` with a route the caller assembles.
An action id compared in an `if` chain, held in a map or matched one at a time passes.
A manifest value read through `std::env::var` at run time passes.

### Lint: `qac`

The edit-time hooks only see new violations, so existing debt stays invisible until someone touches the file. `qac lint [path ...]` runs the qol-arch-code, cross-platform, cicd, logging, plugin data and plugin-contract hooks over whole tracked and untracked files (the whole repo when no path is given), counting every violation already there. It never consumes a bypass marker, and it skips `vendor/` and `third_party/`. Each hook exposes `lintFile(path, content, baseline)` through `bin/hook-lint-mode.cjs`, so a new filter in any of them is linted too.

The rules come in two kinds, and lint treats them differently.
Rules about the code as it stands (a target_os cfg on a `use`, facade coverage, source layout, module layers, settings row pointer, settings page list, setting text, adapter-exclusive helpers, allow attributes, plugin data, plugin identity, file system results thrown away, a process entry point's logger, crate dependency direction, runtime event names) hold or fail on a file alone, so lint checks them on every file.
Rules about added code (target_os placement, platform decision signals, settings, active monitor, design, test deadlines, logging, runtime event payload shape, test-only callers, stale snapshots, duplicate regexes, duplicate time formats) compare a file with its earlier content, which a static file does not have.
Without a base, lint counts every line as added, which turns "do not add X" into "X must never exist".
`qac lint --base=<rev>` compares those rules with each file at `<rev>` instead: an unchanged file finds nothing, a changed file finds only what it added, a file git sees as moved since `<rev>` compares with its content at the old path, and a file new since `<rev>` counts in full.
CI runs `qac lint --base=<merge base>` over the whole repo, so rules about the code as it stands hold everywhere and rules about added code judge only the pull request.
A rule goes in one kind or the other, never both: a new rule reads `readBaseline` only when it is about added code. A missing entry, file or link is a fact about the code as it stands, never added code: comparing it with a base keeps every instance already on main.
The test-only caller guard is the one exception, on purpose: a missing caller is a fact about the code as it stands, but judging it on every file would fail every pull request on a fn already on main, so it judges the change that adds the fn instead.
`#[cfg(target_os)]` on a `use` outside `platform/` is owned by qol-arch-cross-platform; qol-arch-code leaves those lines to it so one line is never two findings.

Type `qac lint` as a bare prompt (the `hooks/qac-intercept.mjs` typed-verb hook answers with no model turn), run `/qac [path ...]`, or call `node scripts/qac.mjs lint --pretty`. Without `--pretty` it prints JSON; exit 0 is clean and 1 has findings, and `qac help` lists every exit code.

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
`qac slips` lists every pattern with its status. Help and exit codes: `qac help`, or any verb but `lint` and `fix` (where `help` is a path) followed by `help` alone, such as `qac slip help`, which prints the same help instead of recording `help` as a pattern.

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
- `findings`: a judge failed on something that was not already in the `--baseline`, or a tamper entry exists (a suppression added, a test deleted or moved out of the test globs, a file named in an `--accept` command that existed at the base and changed (`accept-edit`), a file hidden by a local exclude or by a `.gitignore` the lane added or changed (`untracked`), a protected file or file outside `--owned` changed, a file changed while the judges ran outside the judges' declared `report` paths (`mutated`; keep a `report` under an ignored path, because gate.json records the tree before the judges ran and a loop refuses a green whose worktree no longer matches it), a spec whose hash moved). Suppressions cover `#[allow(`, `#![allow(`, `#[ignore`, `{ skip: true }` and `{ todo: true }` besides the lint and test-skip markers; the scan reads every added line as text, so a `-diff` attribute or a NUL byte hides nothing. The files protected by default are `ALWAYS_PROTECTED` in `src/gate/config.mjs`: the qac config and the formatter, clippy, cargo, Claude and git attribute settings. Fix the code; never the check.
- `flaky_only`: a test judge failed and then passed on a rerun, so it proves nothing either way. Treat it as infrastructure, not as green.
- `could_not_judge`: setup failed, a command is untrusted, a judge could not start, there is no config, or no judge runs locally (an empty `judges` list, or only `where: "ci"` judges). The code was not judged at all.
- `clean`: every judge that ran passed. Judges marked `where: "ci"` are listed in `omitted` and did not run.

Findings carry a `fingerprint` that stays the same across line moves and renamed values.
`--exclude-finding <fingerprint>=<file>` drops the findings with that fingerprint in that repo-relative file when the judge, not the code, is wrong; the same fingerprint in another file still counts.
`--baseline` works the same way: each baseline entry absorbs one finding of the same judge and fingerprint (a finding from an exit-code judge also needs the same exit code), so one old warning never hides a new one of the same rule.
When the same fingerprint is caught on the first attempt in several separate loops, `qac traps` lists it: the agents keep walking into it, so `qac slip --fingerprint <fp> --from <source>` records it and a rule lane is forked once it was seen in two loops.
Findings from judges that only report an exit code are not promotable to a rule.
`qac gate` run from a subfolder judges the whole worktree.
The typed `qac gate` prompt gives up after the time `qac help` names, but judges it already started keep running to their own timeout; run long judge sets from a terminal.
A throw inside qac exits 5 with a JSON error, never Node's exit 1 (findings). Flags, defaults and exit codes: `qac help --pretty`.

## Sibling skills

This skill covers code layout, output categories and incidents. Its siblings in the same plugin:

- `qol-arch-cross-platform`: symbol and import hygiene, so code that compiles on Linux does not fail under `-D warnings` on another OS.
- `qol-arch-cicd`: the CI and release workflow contract and the `Cargo.toml` rules that make every OS build in CI.
- `qol-shared-libs`: whether a shared library should exist and where code goes.
