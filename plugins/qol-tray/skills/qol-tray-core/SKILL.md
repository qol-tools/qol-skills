---
name: qol-tray-core
description: Use when working on the core qol-tray application - the plugin system, tray, feature architecture, and the plugin contract formats (plugin.toml / qol-config.toml / qol-runtime.toml). Rust internals and the Profile feature have their own skills.
---

# qol-tray (core)

This skill owns the **core app model**: plugin system, tray, feature architecture,
and the plugin-author contracts. It deliberately holds no file inventories or
line numbers - those rot. Read the code (or the contract files) for the current
shape; this skill holds the durable rules.

> **Full cited reference:** the qol-monorepo carries a comprehensive
> plugin-contract hub at `docs/plugin-contract.md` - every host<->plugin channel,
> the manifest/config/runtime schemas and their validation invariants, the action
> dispatch path, the process lifecycle and host-death watchdog, an injected-env-var
> table, a footgun index, and an add-a-hotkey-action recipe, all cited to
> `file:line`. It lives next to the code (so its citations are maintained with the
> code); use it as the detailed map, and keep this skill for the durable rules.

Adjacent durable knowledge lives in dedicated skills - do not duplicate it here:

| Topic | Skill |
|---|---|
| Rust internals, the three IPC channels, boot phases, concurrency | `qol-tray-rust` |
| Host-owned native plugin settings | `qol-plugin-gpui-surfaces` |
| Generic workspace Rust style (error handling, graceful shutdown, idle-cost loops) | `rust-conventions` |
| Cross-platform compartmentalization methodology | `qol-arch-code` |
| Profile export/import, sync, backups | `qol-tray-feature-profile` |
| Verification stack | `qol-tray-rust` |

## Tray menu

Feature-driven: the menu appends each registered feature's items, an update item
when a newer version is available, then `Quit`. There are no per-plugin tray items.

`Mute notifications` (`features/notifications/menu.rs`) is the inverse of the
Notifications page's `Show notifications` switch: both write `enabled` in
`notifications.json`. Off, the tray drops every plugin push and mirrored toast
(it still acks the push, so daemons do not fall back to the OS notifier) and
`gate::native_allowed_now` keeps tray-less daemons quiet too. Startup-failure
and already-running notices ignore it.

## Plugin system (the model)

- Plugins live in `~/.config/qol-tray/plugins/`, external to this codebase. Each has a `plugin.toml` manifest, binary entrypoints, and an optional `config.json`.
- Loading scans the plugin dir, parses + validates each manifest, and resolves a source per plugin.
- Execution is manifest-driven: eligible native settings route to the
  tray-owned settings host first; all other actions use **daemon-socket
  dispatch first, runtime-binary fallback.**
- Source resolution unifies installed, dev-linked, and worktree-linked plugins through the registry (`src/plugins/registry/` + `resolver.rs`). The `SlotSource` variants and the per-slot fallback are defined there - read the enum, never memorize a list. Dev-link/worktree resolution is `#[cfg(feature = "dev")]`-gated; prod resolves installed plugins only.
- A plugin's id is whatever `[plugin].id` declares in its manifest; the manifest is the identity authority (`require_declared_id` rejects an absent or malformed id). Directory names - source or installed - carry no identity. To find a plugin, read manifests and match the declared id; never match a directory name.
- **When a `SlotSource` variant is added, audit every `matches!(source, ...)` branch** - the autostart guard, the execution-contract binary search, and the profile-sync-lock filter each special-case the source. A missed branch silently mis-handles the new kind.

## Plugin manifest (`plugin.toml`)

```toml
[plugin]
id = "plugin-name"               # mutable display label
uid = "<uuid-v4>"                # frozen identity, authored once, never changed
name = "Plugin Name"
description = "Description"
version = "1.0.0"
platforms = ["linux"]            # optional - omit for all platforms

[runtime]
command = "plugin-binary"

[action.run]
label = "Run"
args = ["run"]

[action.settings]
label = "Settings"
kind = "settings"

[action.toggle]
label = "Enable"
kind = "toggle-config"
config_key = "general.enabled"

[capabilities]
gpui = true
doctor = true
headless = true                  # optional - loads when qol-tray runs headless

[[shortcuts]]
id = "calendar"
name = "Calendar"
action = "run"

[menu]
label = "Menu Label"
items = []

[daemon]                          # optional
enabled = true
command = "plugin-binary"
socket = "/tmp/qol-plugin.sock"

[[dependencies.binaries]]
name = "plugin-binary"
repo = "owner/plugin-repo"
pattern = "plugin-binary-{os}-{arch}"
```

Action types: `run` (daemon socket or runtime binary), `toggle-config` (flip a
boolean in `config.json` at `config_key`), `settings` (hosted contract panel
when eligible, otherwise the mapped daemon/runtime action). With an enabled
daemon socket the tray sends the action id; it runs `runtime.command` with
`args` (default `[id]`) only when there is no socket or the runtime binary is
not the daemon's. A shortcut runs `action`, default `open`. `[menu] items` is
read only when the manifest declares no `[action.*]`, and a checkbox item is
never shown.

## Plugin contracts (two-file pattern)

Plugins declare their user-facing surface through two TOML files at the plugin
root, both parsed by the `qol-config` crate.

**`qol-config.toml`** - persistent config the user edits, saved to `config.json`.
Field kinds include `boolean`, `string`, `number`, `select`, `string_array`,
`object_array`, `object_map`, `color`, `action`, `list`, `status`, `qr_code`.

**`qol-runtime.toml`** - named actions and queries the plugin exposes (non-persistent).
Required only when `qol-config.toml` references action/query names.

```toml
# qol-config.toml
schema_version = 1

[field.pair_device]
type = "action"
label = "Pair Device"
action = "pair_device"           # references [action.pair_device] in qol-runtime.toml

[field.coordinator_status]
type = "status"
query = "connection_status"      # references [query.connection_status]
value_from = "state"
tone_map = { ok = "success", offline = "danger" }
hide_values = ["ok"]
```

`hide_values` hides a status row while its value is one of the listed values,
for a status another control on the page already shows. The row reappears for
any other value or a query error.

```toml
# qol-runtime.toml
schema_version = 1

[action.pair_device]
description = "Initiate Zigbee device pairing"
confirm = "Start pairing mode?"

[query.connection_status]
description = "Current coordinator state"
poll_interval_ms = 1000
```

Names are lowercase snake_case; actions and queries share one namespace (no
collisions). Cross-validation happens at three layers: the `qol-config` CLI
(run by qol-cicd on every PR), the qol-tray runtime (refuses to load a plugin
with dangling references), and a per-plugin `validate_qol_contracts` test.

The field kinds that reference the runable contract (`action`, `list`, `status`,
`qr_code`, plus `color` against config) are what the native settings host renders
into live, keyboard-navigable controls.

## Daemon protocol

`DaemonResponse::Handled { data: Option<Value> }` carries structured JSON back to
qol-tray; plugins handling **query** actions must populate `data`. The dispatch
layer extracts the payload and returns it to the caller. Plain actions work with
or without a payload.

HTTP surface for the contracts:
- `POST /api/plugins/<id>/actions/<action_name>` - dispatches via the action executor.
- `GET  /api/plugins/<id>/queries/<query_name>` - validates the query exists, dispatches, returns the JSON payload.

## Contract-driven settings rendering

The shared native GPUI settings host renders directly from `qol-config.toml`;
it owns no second schema. On Linux and macOS, a settings action with
a config contract is intercepted by one
tray-owned native settings host. Other platforms and failed host starts
continue through the plugin's mapped settings target.

There is no per-plugin custom-UI path. New settings express their UI through
field kinds; expand the shared contract and the host renderer if a kind is
missing. The host lifecycle, one-window rule, and fallback contract live in
`qol-project:qol-plugin-gpui-surfaces`.

## Contract and delivery rules

- Commands are strict binary basenames (`[A-Za-z0-9_-]+`) - never `.sh`, absolute paths, or traversal.
- When `runtime.actions` is present, every executable menu action requires a mapping (strict coverage).
- Command resolution is symlink-safe: canonicalized targets must stay under the plugin root.
- Dev-mode binary resolution order is **plugin root first, then `target/debug/`, then `target/release/`**. Do not leave stale binaries in the plugin root - they win over a fresh `target/debug/` build.
- In dev mode qol-tray runs `cargo build` directly; a plugin needs a `Cargo.toml`, not a Makefile.
- Plugin reload (`/api/dev/reload`) is single-flight via an `AtomicBool` guard; concurrent requests get `409`. The build runs in `spawn_blocking` so it never blocks axum workers.
- Every plugin must include a contract-validation test that parses `plugin.toml` and calls `manifest.validate()`, with `qol-tray` + `toml` in `[dev-dependencies]`.

## Contracts are honoured to the letter

Every key in `plugin.toml`, `qol-config.toml` and `qol-runtime.toml` must change
what the tray or the plugin does. A key serde drops, a field nothing reads or an
action nothing handles lies to whoever reads the file: a setting that does
nothing, a shortcut that runs nothing, a menu entry that never appears.

The `qol-plugin-contract` hook (qol-project) denies an edit that adds such a key
or removes the code that honoured one, and `qac lint` checks every contract
file in CI. It reads the contract structs (`PluginManifest`, `ConfigSpecV1`,
`RuntimeSpec`) and their serde attributes from the Rust source, so a new field
or rename changes the rule without touching the hook. It checks:

- **Shape**: each key is a field after renames, aliases and `flatten`, each value
  has the field's type, required keys exist and enum names are valid. Under
  `deny_unknown_fields` an unknown key makes the tray refuse the whole file.
- **Reads**: code in `apps/` or `libs/` outside tests reads every field a key
  sets. A key a flattened map swallows passes only when code looks it up by
  name.
- **Dispatch**: each run or settings action reaches the plugin the way the
  tray sends it (above), and the plugin's source or path dependencies mention
  that token, as one literal or two joined. A settings action the native host
  serves (`capabilities.gpui` plus a `qol-config.toml`) needs no token.
- **Targets**: shortcuts name a run or settings action and have unique ids,
  `toggle-config` names a stored field, sections list declared actions, and
  `[config] scope` keys are top-level keys of stored fields.
- **Binaries**: the plugin's `Cargo.toml` builds `runtime.command`,
  `daemon.command` and every `dependencies.binaries` name.
- **Icon**: `plugin.icon` is a `qol_theme` mark name.
- **Doctor**: `capabilities.doctor = true` exactly when the plugin registers
  doctor checks.
- **Menu**: no `[menu] items` beside `[action.*]`, and no checkbox items.
- **Settings**: every stored `qol-config.toml` field binds to a field of a
  plugin `Deserialize` struct that code reads, and the plugin mentions every
  `qol-runtime.toml` action and query.
- **Status values**: every state a `label_map` or `tone_map` names appears as
  a string literal, or as the wire name of a `Serialize` enum variant, in the
  plugin's own `src` outside tests. A state the plugin
  never emits is a label nobody sees. Boolean `true` and `false` keys are
  exempt, since the host maps them from the value itself. Emit the state from
  the plugin or delete it from the map.
- **Platform scope**: a stored field whose every reader file sits in one OS's
  platform code (a path segment or file stem `linux`, `macos` or `windows`)
  declares `platforms` on the field or its section, and names no OS that code
  does not cover. Any reader in shared code, or readers in the platform code
  of all three systems, means no finding. Without it the other systems show a
  setting that does nothing. Add `platforms = [...]` naming the OSes whose
  code reads it, or read it on the others.
- **Text**: no `qol-config.toml` text tells the user to restart something or
  press apply, because every qol setting takes effect when it is chosen. What
  the rule matches and what passes are in `qol-project:qol-arch-code`,
  "Enforcement: setting text".
- **Headers**: every settings page shows a section header and a sub header
  before any option. Each `[section.<id>]` needs a non-empty `description`, a
  section with exactly one field must not share that field's label (trimmed,
  case-insensitive), and when any field has no `section` the contract's
  top-level `description` must be non-empty.

Why headers: the gpui settings panel drops a section header whose label equals
its only row's label (`header_is_redundant` in the monorepo's
`libs/gpui/src/settings_panel/view/mod.rs`), so the page would open on a bare
option with no header. A header without a `description` has no sub header.
Fields outside every section render under a General header whose sub header is
the top-level `description`.

Edits, and `qac lint --base` in CI, are judged on what they add, so existing
debt never blocks unrelated work. A finding keeps its identity (file, rule and
the key or id it names) while its wording changes, and a second copy of one
counts as added. `qac lint` without a base reports every finding in each
contract file. There is no bypass. Fix the code or delete the key.

Residual: both settings rules read source strings and field names, not
behaviour. A state built at run time (`format!`, a `Display` impl) is
invisible to the status rule, and a reader in shared code that is itself
`cfg`-gated to one OS is invisible to the platform rule. Review catches those.

Incident (2026-10-20): lights declared `duration_seconds` on a runtime action
the spec has no field for, its stream `throttle_ms` was never read by the
settings host, shot kept a menu checkbox the tray never shows, and the template
shipped settings no code read.

Residual: reads and dispatch match by name. A field read only through a
computed key, a token built from three or more pieces, and a handler that
exists but misbehaves all pass.

## Hotkeys

qol-tray grabs global hotkeys at the X11 level (`src/hotkeys/`), intercepting them
before the window manager. Bindings are profile-scoped across two layers:
`<profile>/core/hotkeys.json` (shared across machines) merged with
`<profile>/os/<os>/hotkeys.json` (OS-specific), read through
`paths::core_hotkeys_path()` and `paths::hotkeys_path()`. Each binding carries
`id`, `key`, `plugin_uid`, `action`, `enabled` (legacy `plugin_id` still read via
serde alias); key/modifier names are defined in
`src/hotkeys/types.rs`. To replace an OS shortcut: disable it in System Settings,
add the binding, restart so qol-tray grabs the key exclusively.

A binding may also carry `hold_ms` (50 to 3000, omitted when unset). A chord
with no hold binding fires on press as before. A chord with a hold binding is
resolved in `src/hotkeys/hold_resolver.rs` above every backend: release before
`hold_ms` runs the tap binding on that chord (if any), still held at `hold_ms`
runs the hold binding at once and the later release does nothing; a reload
cancels a pending press. One chord holds at most one tap and one hold binding
(`hotkeys::hold::duplicate_slot`); two taps or two holds are refused, and so is a
hold time on a `continuous = true` action. The settings editor sets it on the
"Hold to run" row with the compact settings slider (`qol_gpui::settings_panel::
number_slider`, the one plugin `variant = "slider"` numbers use): 0 to 3000 ms in
steps of 50, new bindings start at 0, 0 stores no `hold_ms` and reads "Off" with
no unit (the slider's `zero` word) until you type, and the list row adds
" · hold N ms" only above 0.

## Cross-platform tray

Platform tray impls live in `src/tray/platform/` (linux: GTK loop on its own
thread; macOS: `NSApplication.run()` on the main thread via objc2; windows:
Condvar blocking). The **one hard host-app invariant**: the macOS tray icon and
`NSApplication.run()` must be created on the main thread, with tokio on a
background thread. Broader Rust platform gotchas → `qol-tray-rust`; the
strategy-pattern methodology that replaces scattered `#[cfg]` → `qol-arch-code`.

## Restarting in place

A self-update on Linux and macOS execs the new tray in place, so the pid stays
and every child of the old image becomes a child of the new one, with no
`Child` handle behind it. `inherited_children::reap_in_background` runs right
after the logger starts, before the tray spawns anything: it lists the
processes whose parent is the tray and reaps each one as it exits. Code that
asks whether a process still runs uses `qol_process::is_pid_gone`, never
`is_pid_alive` alone, which counts a zombie as running. Incident: until
qol-tools/qol#465 each update left one zombie per plugin daemon (34 after two
updates), and remembered windows were reopened next to ones still open.

## Running without a desktop

- **No icon**: when the tray icon cannot be created (on Linux, no appindicator
  library or no status notifier host), qol-tray keeps running without it and
  shows a "running without its icon" notice. A slow Linux icon start is
  followed in the background and reported only if it fails.
- **Headless mode**: `qol-tray --headless` (see `qol-tray help`), and on Linux
  automatic when `qol_platform::has_display()` finds no display. It turns off
  the tray icon, settings windows, toasts and hotkey capture; settings, `exec`,
  the MCP endpoint, daemon restarts and linked devices keep working. Restarts
  re-exec with the same arguments, so the flag persists.
- **One restart owner**: every replacement of the running tray (a release
  update on Linux and macOS, the dev restart, a pull request try and its
  put-back) goes through `relaunch::restart_into`. It records the windows to
  reopen, runs the caller's cleanup, replaces the process the platform's way
  (exec on Linux, a successor started from the main thread on macOS, a
  successor and exit on Windows) and drops the reopen list when that fails.
  Only the Windows update keeps its own order, starting the new tray before it
  stops plugins. A try's cleanup stops plugins with `stop_for_restart`, which
  leaves the plugin manager usable, so a failed restart starts them again.
- **One switch, checked at the owner**: `headless_mode::active()` is read inside
  the entry points that own each surface (the settings surface, plugin
  notifications, native notifications, `hotkeys::start_capture_with_fallback`,
  plugin loading), never by their callers. A caller-side check once missed the
  dev promotion path, which started hotkey capture headless.
- **Plugins opt in**: headless qol-tray loads only plugins whose
  `[capabilities]` declare `headless = true`, logs each skipped one, and an
  action of a skipped plugin fails with a "runs headless" reason. Declare it
  only when the plugin's daemon works with no display at all: CLI Sessions stays
  out because its daemon drives kitty windows.
- **Trap**: a qol-tray started from a systemd user unit, SSH or a container
  without the display variables runs headless for its whole lifetime. Import
  `DISPLAY`/`WAYLAND_DISPLAY` into that environment to keep the full tray.
- macOS and Windows headless skip their platform event loop, so a signal is
  the only way to stop qol-tray there.

## Linked devices

- **Listeners are off until needed.** The peer listener and the mDNS advertisement run only while at least one peer is linked, or while the Linked Devices nearby page holds its 10 s lease (`NetworkControl::open_to_nearby`, refreshed by the page's list poll), so a peerless machine is discoverable only while someone is on that page. The enrollment listener runs only while an invitation is reserved (`invitation_endpoints` reserves the port 30 s ahead of `create_invitation`) or open, a nearby offer is pending, or an exchange is in flight (`libs/peers/src/service/network/enrollment/gate.rs`). `ListenerStatus::Idle { reason }` tells idle (`no_linked_peers`, `nothing_open`) from failed.
- **Nearby links are confirmed on both sides.** The initiator's completed offer waits in Ready, with the grants chosen in the Link request, until the user presses Link or Decline or the window passes; nothing is redeemed or granted on the initiator before the code comparison.
- **PointZ sockets** start only for a plugin whose manifest daemon is enabled, never for a merely installed plugin.

## Icon

The tray icon is embedded at compile time from `assets/icon.rgba` (raw RGBA,
generated from `assets/icon.png`). Update the PNG, regenerate the RGBA, rebuild.

## Verification

Run the repo-native build + test first (via `qol`), then the cargo
`-D warnings` stack. The full command set and rules live in `qol-tray-rust`
(Verification) - do not report core work green until they pass.
