---
name: qol-tray-core
description: Use when working on the core qol-tray application - the plugin system, tray, feature architecture, and the plugin contract formats (plugin.toml / qol-config.toml / qol-runtime.toml). Rust internals and the Profile feature have their own skills.
---

# qol-tray (core)

This skill owns the **core app model**: plugin system, tray, feature architecture,
and the plugin-author contracts. It holds no file inventories or schemas; read
the code and the contract files for the current shape, and keep this skill for
the durable rules.

The detailed map is `docs/plugin-contract.md` in qol-monorepo: every
host<->plugin channel, the manifest, config and runtime schemas with their
validation invariants, the action dispatch path, the process lifecycle and
host-death watchdog, the injected environment variables, a footgun index and
an add-a-hotkey-action recipe, cited to the code.

Adjacent durable knowledge lives in dedicated skills:

| Topic | Skill |
|---|---|
| Rust internals, IPC channels, boot phases, concurrency | `qol-tray:qol-tray-rust` |
| Host-owned native plugin settings | `qol-project:qol-plugin-gpui-surfaces` |
| Workspace Rust style (error handling, graceful shutdown, idle-cost loops) | `qol-langs:rust-conventions` |
| Code layout and cross-platform compartmentalization | `qol-project:qol-arch-code` |
| Profile export/import, sync, backups, config scopes | `qol-tray:qol-tray-feature-profile` |
| Where builds and tests run | `qol-workflow:qol-monorepo-rules`, "CI builds and tests" |

## Tray menu

Feature-driven: the menu appends each registered feature's items, an update item
when a newer version is available, then `Quit`. There are no per-plugin tray items.

`Mute notifications` (`features/notifications/menu.rs`) is the inverse of the
Notifications page's `Show notifications` switch: both write `enabled` in
`notifications.json`. Off, the tray drops every plugin push and mirrored toast
(it still acks the push, so daemons do not fall back to the OS notifier) and
`qol_plugin_daemon::notification::gate::enabled_now` keeps tray-less daemons
quiet too. Startup-failure and already-running notices ignore it.

## Plugin system (the model)

- Plugins live in `~/.config/qol-tray/plugins/`, external to this codebase. Each has a `plugin.toml` manifest, binary entrypoints, and an optional `config.json`.
- Loading scans the plugin dir, parses + validates each manifest, and resolves a source per plugin.
- Execution is manifest-driven: eligible native settings route to the
  tray-owned settings host first; all other actions use **daemon-socket
  dispatch first, runtime-binary fallback.**
- Source resolution unifies installed, dev-linked, and worktree-linked plugins through the registry (`src/plugins/registry/` + `resolver.rs`). The `SlotSource` variants and the per-slot fallback are defined there - read the enum, never memorize a list. Dev-link/worktree resolution is `#[cfg(feature = "dev")]`-gated; prod resolves installed plugins only.
- A plugin's id is whatever `[plugin].id` declares in its manifest; the manifest is the identity authority (`require_declared_id` rejects an absent or malformed id). `[plugin].uid` is the frozen identity, authored once and never changed, while `id` is a mutable label. Directory names - source or installed - carry no identity. To find a plugin, read manifests and match the declared id; never match a directory name.
- **When a `SlotSource` variant is added, audit every `matches!(source, ...)` branch** - the autostart guard, the execution-contract binary search, and the profile-sync-lock filter each special-case the source. A missed branch silently mis-handles the new kind.

## Plugin manifest (`plugin.toml`)

`PluginManifest` in `libs/plugin-api/src/manifest/schema.rs` owns the keys,
and `docs/plugin-contract.md` section 2.1 explains them with their validation
invariants. Copy a working manifest from a plugin under `plugins/` rather than
from prose.

Action types: `run` (daemon socket or runtime binary), `toggle-config` (flip a
boolean in `config.json` at `config_key`), `settings` (hosted contract panel
when eligible, otherwise the mapped daemon/runtime action). With an enabled
daemon socket the tray sends the action id; it runs `runtime.command` with
`args` (default `[id]`) only when there is no socket or the runtime binary is
not the daemon's. A shortcut runs `action`, default `open`. `[menu] items` is
read only when the manifest declares no `[action.*]`, and a checkbox item is
never shown. `platforms` omitted means every platform; `capabilities.headless`
is the headless opt-in (below).

## Plugin contracts (two-file pattern)

Plugins declare their user-facing surface through two TOML files at the plugin
root, both parsed by the `qol-config` crate.

**`qol-config.toml`** - persistent config the user edits, saved to `config.json`.
`FieldKind` in `libs/config/src/contract/v1.rs` owns the field kinds.

**`qol-runtime.toml`** - named actions and queries the plugin exposes (non-persistent).
Required only when `qol-config.toml` references action/query names.

```toml
# qol-config.toml
schema_version = 1

[field.pair_device]
type = "action"
label = "Pair device"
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
collisions). `qol_config::contract::validate_contracts`
(`libs/config/src/contract/cross_validate.rs`) is the one cross-validator: the
tray refuses to load a plugin with dangling references, and the `qol-config`
binary runs the same check.

The field kinds that reference the runtime contract (`action`, `list`, `status`,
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
it owns no second schema. There is no per-plugin custom-UI path: new settings
express their UI through field kinds, so expand the shared contract and the host
renderer if a kind is missing. Which platforms route a settings action to the
host, the host lifecycle, the one-window rule and the fallback contract live in
`qol-project:qol-plugin-gpui-surfaces`, "Contract settings are host-owned".

## Contract and delivery rules

- Commands are strict binary basenames (`[A-Za-z0-9_-]+`, `libs/plugin-api/src/manifest/validation/command_rules.rs`) - never `.sh`, absolute paths, or traversal.
- When `runtime.actions` is present, every executable menu action requires a mapping (strict coverage).
- Command resolution is symlink-safe: canonicalized targets must stay under the plugin root.
- Dev-mode binary resolution looks in the **plugin root first**, then the plugin's `target/debug/` and `target/release/`, then the workspace target dir (`src/plugins/execution_contract/mod.rs` owns the order). Do not leave stale binaries in the plugin root - they win over a fresh build.
- In dev mode qol-tray runs `cargo build` directly; a plugin needs a `Cargo.toml`, not a Makefile.
- Plugin reload (`/api/dev/reload`) is single-flight: a request while a build runs gets `409`. The build runs in `spawn_blocking` so it never blocks axum workers.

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
  serves (any settings action of a plugin with a `qol-config.toml`;
  `capabilities.gpui` plays no part) needs no token.
- **Targets**: shortcuts name a run or settings action and have unique ids,
  `toggle-config` names a stored field, sections list declared actions, and
  `[config] scope` keys are top-level keys of stored fields.
- **Names**: an action's `label` and a shortcut's `name` are in sentence case:
  only the first word and proper names have a capital, so "Turn main light on"
  and "Pair Bluetooth device". A plugin name of two words keeps its capitals
  anywhere, one of a single word only right after "Open" ("Open Explorer", but
  "Set primary display"). `NAMES_ANYWHERE` in `bin/name-case.cjs` holds the
  other proper names. The keyremap plugin is exempt.
- **Name parts**: every action gives `verb` and `thing`, and the shared library
  builds its name from them for the hotkey list and the launcher alike:
  `verb = "clear"`, `thing = "clipboard history"` reads "Clear clipboard history".
  The lint knows no words. It only checks that both parts are there, and that a
  settings action and the two sides of a switch give neither, because their names
  come from elsewhere. The words live once, in `Verb`
  (`libs/plugin-api/src/manifest/action_name.rs`), each with its whole phrase. Need
  a verb it lacks? Look for the meaning first, then add the variant and its phrase
  there. `label` stays and repeats the built name, for hosts that do not know the
  verb. `check_action_names` (`manifest/testing.rs`) runs in every plugin's `assert_plugin_toml_valid!`
  test and over all shipped manifests, and refuses an unlisted verb, a label that
  differs, a switch without `toggle` or `toggle-mute`, and a `turn-on`, `turn-off`,
  `mute` or `unmute` a key can run without a switch. A host never refuses such a
  manifest: it shows the label. The keyremap plugin is exempt. Residual: a vague
  thing such as "stuff" passes, so read the names in the diff.
- **Hotkey list**: an action that takes input has `hotkey = false`, because a key
  press carries none. It takes input when `qol-runtime.toml` gives it an `input`
  or a `qol-config.toml` row sends it one. Declare the `input` of every action
  whose handler reads one: a handler that reads input neither file names is not
  seen.
- **Launcher list**: anything a key can run is also in the launcher, from the same
  `[action.<id>]` entry (`PluginManifest::launcher_actions`), so a plugin writes no
  entry for it. Only `open` keeps an exported `[[shortcuts]]`, because it is the
  app itself; an exported shortcut for any other action is denied. An action that
  only makes sense while its key is down, such as a window glide, sets
  `while_held = true`.
- **Held keys**: `continuous = true` is one step up or down. The tray repeats it while the
  key is down and waits for each step to answer, so the plugin takes one step per request
  and never times a key. Only a `while_held` action gets the key's `phase`. The verb decides
  both: `STEPS` and `GLIDES` beside `Verb` list them, and a mismatch is refused.
- **Systems**: an action some system cannot do lists its `platforms` and is offered nowhere
  else, and a saved key for it stays saved without being grabbed. Code that cannot do it
  returns a `qol_runtime::NotHere` constant that names the actions and the reason, and the
  lint refuses a manifest that still offers them there.
- **Switches**: whatever is on or off gets one action with `verb = "toggle"`, its
  thing and `switch = { on = "<action>", off = "<action>" }`, and both sides stay
  actions a key can run, named from that one thing. The hotkey list folds the three into one card with a
  Switch row: Toggle, On or Off. `query` and `value` in the switch are required
  and name where the state is read, the same as `active_query` and
  `active_value_from` of the settings switch: the tray reads it and runs the
  other side, so the toggle has no `args` and the plugin never sees its id.
  A settings switch needs such an action too. The keyremap plugin is exempt.
- **Switch state**: after a press of a toggle, its on side or its off side the
  tray shows the new state ("Night mode on", "Microphone mute off"), built by
  `PluginManifest::switched_state` from the switch's thing. A plugin that types
  the same words in its source is denied, since the user would read them twice.
  A plugin only tells a change no press made, and says what made it: "Night mode
  started", "On schedule". Residual: a message put together at run time is not
  seen.
- **Binaries**: the plugin's `Cargo.toml` builds `runtime.command`,
  `daemon.command` and every `dependencies.binaries` name.
- **Icon**: `plugin.icon` is a `qol_theme` mark name.
- **Doctor**: `capabilities.doctor = true` exactly when the plugin registers
  doctor checks.
- **Menu**: no `[menu] items` beside `[action.*]`, and no checkbox items.
- **Settings**: every stored `qol-config.toml` field binds to a field of a
  plugin `Deserialize` struct that code reads, and the plugin mentions every
  `qol-runtime.toml` action and query.
- **Settings do something**: code that is not the settings page uses every stored
  setting, in every plugin's `qol-config.toml` and in the tray's own
  `apps/tray/src/**/*-config.toml`. A setting that is stored, shown and synced
  while nothing acts on it is a switch that lies.
  - In a plugin, a use is a read of the bound field, `.field` or a pattern that
    takes it out, in code outside a `config` or `settings` module. A read inside
    one counts when other code calls the function that holds it, directly or
    through functions of the same file. Filling the field in a struct literal,
    and reading it in `validate`, `normalize`, `default`, `save` and the like,
    are no use. A setting stored in a map counts when code outside the config
    module names its key.
  - In the tray, the rule takes the struct literal in
    `plugin_store/server/settings/*.rs` that fills the page and follows the
    function each field is filled from. That function, or one of the same file
    built on it, must be called outside the page files and
    `settings_surface/`, or a library must read the same `*_KEY` constant. A
    field filled without a function call, or by no struct, is a finding.
  - Not seen: two fields with the same Rust name in one plugin, where a read of
    one counts for both; and whether the reader does the right thing with the
    value, which only a test shows.
  - Incident (2026-12-29): the NVIDIA driver hold was a command no setting ran,
    while the user counted on it being on and following their profile.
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

Incident (2026-10-20): lights declared a runtime action field the spec has no
field for, the settings host never read a stream `throttle_ms`, shot kept a menu
checkbox the tray never shows, and the template shipped settings no code read.

Residual: reads and dispatch match by name. A field read only through a
computed key, a token built from three or more pieces, and a handler that
exists but misbehaves all pass. Both settings rules read source strings and
field names, not behaviour: a state built at run time (`format!`, a `Display`
impl) is invisible to the status rule, and a reader in shared code that is
itself `cfg`-gated to one OS is invisible to the platform rule. Review catches
those.

## Hotkeys

qol-tray grabs global hotkeys through its per-OS capture backends
(`src/hotkeys/`), intercepting them before the window manager. Bindings are
profile-scoped across two layers: `<profile>/core/hotkeys.json` (shared across
machines) merged with `<profile>/os/<os>/hotkeys.json` (OS-specific), read
through `paths::core_hotkeys_path()` and `paths::hotkeys_path()`. Each binding
carries `id`, `key`, `plugin_uid`, `action`, `enabled` (legacy `plugin_id`
still read via serde alias); key/modifier names are defined in
`src/hotkeys/types.rs`. A desktop shortcut that collides with a binding is
taken over and put back by `src/hotkeys/takeover/`, so the user never disables
OS shortcuts by hand (`qol-project:qol-mission`, "The user never configures the
host OS").

A binding may also carry `hold_ms` (bounded by `HOLD_MS_MIN` and `HOLD_MS_MAX`
in `src/hotkeys/hold.rs`, omitted when unset). A chord with no hold binding
fires on press. A chord with a hold binding is resolved in
`src/hotkeys/hold_resolver.rs` above every backend: release before `hold_ms`
runs the tap binding on that chord (if any), still held at `hold_ms` runs the
hold binding at once and the later release does nothing; a reload cancels a
pending press. One chord holds at most one tap and one hold binding
(`hotkeys::hold::duplicate_slot`); two taps or two holds are refused, and so is
a hold time on a `continuous = true` action. The settings editor sets it on the
"Hold to run" row with the compact settings slider
(`qol_gpui::settings_panel::number_slider`, also used by plugin
`variant = "slider"` numbers), whose step is `HOLD_MS_STEP`. New bindings start at 0, 0 stores
no `hold_ms` and reads "Off" with no unit (the slider's `zero` word) until you
type, and the list row adds " · hold N ms" only above 0.

## Cross-platform tray

Platform tray impls live in `src/tray/platform/` (linux: GTK loop on its own
thread; macOS: `NSApplication.run()` on the main thread via objc2; windows:
Condvar blocking). The **one hard host-app invariant**: the macOS tray icon and
`NSApplication.run()` must be created on the main thread, with tokio on a
background thread. Broader Rust platform gotchas → `qol-tray:qol-tray-rust`; the
strategy-pattern methodology that replaces scattered `#[cfg]` →
`qol-project:qol-arch-code`.

## Restarting in place

A self-update on Linux and macOS execs the new tray in place, so the pid stays
and every child of the old image becomes a child of the new one, with no
`Child` handle behind it. `inherited_children::reap_in_background` runs right
after the logger starts, before the tray spawns anything: it lists the
processes whose parent is the tray and reaps each one as it exits. Code that
asks whether a process still runs uses `qol_process::is_pid_gone`, never
`is_pid_alive` alone, which counts a zombie as running. Incident: before
qol-tools/qol#465 each update left one zombie per plugin daemon, and remembered
windows were reopened next to ones still open.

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

- **Listeners are off until needed.** The peer listener and the mDNS advertisement run only while at least one peer is linked, or while the Linked Devices nearby page holds its `NEARBY_LEASE` (`NetworkControl::open_to_nearby`, refreshed by the page's list poll), so a peerless machine is discoverable only while someone is on that page. The enrollment listener runs only while an invitation is reserved (`invitation_endpoints` reserves the port `INVITATION_RESERVATION` ahead of `create_invitation`) or open, a nearby offer is pending, or an exchange is in flight (`libs/peers/src/service/network/enrollment/gate.rs` owns the gate and both durations). `ListenerStatus::Idle { reason }` tells idle (`no_linked_peers`, `nothing_open`) from failed.
- **Nearby links are confirmed on both sides.** The initiator's completed offer waits in Ready, with the grants chosen in the Link request, until the user presses Link or Decline or the window passes; nothing is redeemed or granted on the initiator before the code comparison.
- **PointZ sockets** start only for a plugin whose manifest daemon is enabled, never for a merely installed plugin.

## Icon

The tray icon is raw RGBA art under `apps/tray/assets/tray/`, embedded at
compile time by `src/tray/icon.rs`, which picks the light or dark, idle or
update variant at the platform's icon size and checks each file is square RGBA
of that size.

A panel may draw application icons larger than the symbolic icons beside them.
On Cinnamon the tray reads both sizes of the panel zone that holds the tray
applet and adds a clear margin, so the art matches its neighbours; on every
other desktop, and when the sizes cannot be read, the art fills its slot.
`src/tray/tone/platform/` owns this. Never fix a wrong size by scaling the art:
that changes the icon on every other machine too.

## Verification

Builds, tests and clippy for core work run in CI on the pull request, never on
the user's machine: `qol-workflow:qol-monorepo-rules`, "CI builds and tests".
Do not report core work green until CI passes.
