---
name: qol-plugin-keyremap
description: Use when working on the qol-tray key remap plugin. Covers config-to-rule resolution, native event interception, per-app policy, hot reload, daemon lifecycle, the macOS virtual HID helper, and target adapters.
---

# qol-plugin-keyremap

Key Remap converts declarative config rules into native input-event transformations. Contract files follow `qol-project:qol-shared-libs`, section "Plugin contract ownership": `qol-config.toml` owns rule shapes and defaults, and source and tests own implemented rule semantics.

## Contract ownership

- Never restate the manifest action, platform, daemon, or menu inventory here.
- A config rule kind exists only when contract schema, Rust raw/resolved models, native callback behavior on every supported adapter, and tests agree. Settings are rendered by qol-tray's native GPUI panel from `qol-config.toml`; there is no plugin-local editor.
- If config references a named runtime action/query, declare it in `qol-runtime.toml`; otherwise do not add an empty runtime contract.
- Run plugin tests and `qol check` after contract changes.

## Source ownership

| Path | Responsibility |
|---|---|
| `src/main.rs`, `src/lib.rs` | Thin process entrypoint and crate composition; delegates to the headless surface in `src/cli.rs`. |
| `src/config/` | Contract-backed config loading and inspection. |
| `src/app/`, `src/control/` | Daemon host wiring (listener, reload, kill, cleanup, settings) and the control commands the engine loop receives. |
| `src/platform/mod.rs` | Single target-selection boundary and the `PlatformAdapter` trait. |
| `src/platform/engine/` | Shared macOS/Windows engine: rule resolution (`remap`) and the reload/swap daemon loop (`serve` over the `Remapper` trait). |
| `src/platform/macos/app/` | macOS process wiring that plugs the tap, input backends, and layout store into the engine. |
| `src/platform/macos/app_tracker.rs` | Live frontmost-application tracking. |
| `src/platform/macos/tap.rs`, `src/platform/macos/input/` | CGEventTap ownership, native event transformation, `BackendId`/`BackendCell`, `selection` (which backend a Key backend choice gets), and `backends/hid_helper/` (the helper session). |
| `src/platform/macos/karabiner/` | Karabiner-Elements backend: `compile` (rules to manipulators), `document`/`store` (karabiner.json sync with a sidecar record), `service` (probe and the `qol_keyremap_active` variable), `backend` (daemon state machine). |
| `src/platform/macos/hid_helper/`, `src/platform/macos/virtual_hid/` | Privileged HID helper install/protocol/watchdog and the Karabiner VirtualHIDDevice client. |
| `src/platform/macos/layout/`, `src/platform/macos/secure_input/` | Keyboard layout snapshots and Secure Input detection and warning. |
| `src/platform/macos/running/` | Finding a running vendor process by its executable image. |
| `src/platform/windows/` | Windows adapter: low-level hooks, foreground tracking, key translation, profile, and the engine-backed service. |
| `src/platform/linux/`, `src/platform/fallback/`, `src/platform/virtual_keyboard_absent/` | Typed unsupported adapter for targets without input hooks; `linux/` and `fallback/` only name the target. |
| `qol-hotkeys::macos_keycode` | Shared key name/code translation; do not recreate a plugin-local forwarding module. |

Keep native callbacks allocation-light and independent of TOML/UI shapes. Resolve and validate before atomically swapping callback state.

## Directory invariants

- Keep the `src/` root to the files `qol-project:qol-arch-code` allows (section "Plugin-specific directory hygiene") plus owned module directories; do not add root-level feature helpers.
- Keep every adapter in directory form: `platform/<name>/mod.rs`. Never add `platform/macos.rs`, a mixed file/directory module, or a catch-all `non_macos` module.
- Keep target selection gates only in `platform/mod.rs`. Put adapter-local helpers beneath the owning OS directory.
- Every adapter for a platform the manifest declares shares `platform/engine/`. Put rule semantics in the engine and only native interception in the adapter; never duplicate resolution logic per OS.

## Daemon lifecycle

1. Load and resolve config before enabling interception.
2. Start the native adapter and socket listener.
3. On reload, build a complete replacement state, report semantic changes, and swap atomically.
4. On kill, error, or shutdown, disable interception and release native resources before removing the socket.

An existing daemon may accept a reload from a second process, but process ownership and cleanup remain single-owner.

## Key backends (macOS)

The `key_backend` setting picks what remaps keys: `auto`, `event_tap`, `hid_helper` or `karabiner_elements`.

- `auto` is the helper when it holds the keyboards, else the event tap. It never picks Karabiner-Elements; installing Karabiner-Elements must not change behavior.
- A chosen backend that is not ready falls back to the event tap, and doctor's `key_backend` check names what is missing and the fix.
- A chosen Karabiner-Elements backend still not ready after `FALLBACK_GRACE` (`karabiner/backend.rs`) pushes one Warn toast ("Key Remap fell back to the event tap") naming what is missing and the fix; the toasts reset when it activates.
- Find a vendor's files by what is running, never by a single hardcoded path or launchd label: `karabiner_cli` is looked up beside the running `Karabiner-Core-Service` image first, then at the known paths for each Karabiner-Elements layout (`karabiner/mod.rs`), and the VirtualHIDDevice daemon counts as running when a process runs `PQRS_DAEMON_BINARY`, whatever its launchd label. `install-hid-helper` starts its own daemon only when none runs that program.
- The helper seizes keyboards only under `auto` or `hid_helper` (`InputState::helper_allowed`); it never overwrites a `KarabinerElements` cell.
- The helper trusts exactly one Key Remap build. `sudo qol-keyremap install-hid-helper` re-signs the client (a copy signed with `--options runtime` under identifier `com.qol-tools.keyremap`, then swapped in with its owner kept) and writes the root-owned `com.qol-tools.keyremap.hid-helper.requirement` (identifier plus cdhash), which the helper ANDs with its own certificate leaf at start; after every Key Remap update the helper must be installed again, and a refused `session` answers `Refused` with that reason so Key Remap stays on the event tap. The hello is capped by `HELLO_MAX` under one `HELLO_TIMEOUT` deadline (`hid_helper/server.rs`). The tray imports its local signing key without `-T /usr/bin/codesign`, so each signing asks the user through the keychain prompt.
- Karabiner-Elements order: switch the cell first, then set the variable to 1. Leaving: variable 0, cell back to the tap, then remove the block. A core-service pid change re-sets the variable; a layout change recompiles. A wake from sleep (the wall clock jumps more than `WAKE_GAP` past `Instant`, which stops while the Mac sleeps) keeps the core-service pid but can leave `qol_keyremap_active` or a `qol_hotkey_held_*` variable wrong, killing every relayed hotkey; the backend probes at once and, on every probe for `WAKE_WINDOW` after the wake, sets the active variable; for the first `WAKE_RESETS` of those probes it also zeroes every held variable in the same `--set-variables` call, so a modifier held later in the window keeps its tracker. The window outlasts Karabiner-Elements' own wake restart: its core service drops calls that land while it restarts its receiver, which took over 2s on 2026-12-08 and lost a three-probe burst. A dark wake opens a window too, and the real wake opens its own. Every `karabiner_cli` call is bounded by `CLI_TIMEOUT` (`karabiner/service.rs`), so a stuck call cannot freeze the engine loop. Karabiner-Elements offers no way to read a variable back, so Key Remap does not trust any timing: every `--set-variables` call also sets `qol_keyremap_known` to 1, and the block opens with a canary (`karabiner/canary.rs`): one manipulator per modifier key, gated on `qol_keyremap_known == 0`, that sends a `send_user_command` to Key Remap's own datagram socket (`qol-keyremap-karabiner.sock` in the runtime sockets folder) and passes the key through, key last. When Karabiner-Elements drops its variables, the first modifier press afterwards reports it, whenever it happens, and the backend sets the variables again (`Backend::restore`, at most once per `RESTORE_GAP`; the next press retries a failed call). The wake window stays as the head start before the first keypress. Doctor's `karabiner_rules` dry run compiles the canary with the same endpoint when its socket exists.
- The block is identified by its description and gated by `variable_if qol_keyremap_active == 1`; `karabiner-sync`, `karabiner-remove` and doctor's `karabiner_rules` (a dry run) share `Store`.
- qol hotkeys ride the same block, so they survive Secure Input: the tray publishes `HotkeysChanged { hotkeys, relay }` (replayed on subscribe) and listens on the `relay` datagram socket. `compile.rs` puts the hotkey manipulators from `karabiner/hotkeys.rs` ahead of the remap rules, so a hotkey matches the keys pressed, never a remap's output: a `send_user_command` with `HotkeyPress { pressed: true }` and another in `to_after_key_up`. Hotkeys never use `from.modifiers.mandatory`: Karabiner-Elements lets go of mandatory modifiers around `to` and `to_after_key_up`, which closed Alt Tab at once. Each modifier key instead passes through and sets `qol_hotkey_held_<key>` to 1, and `to_after_key_up` sets it back to 0. Karabiner-Elements holds only the last `to` event until key up, so the modifier's `key_code` must come after the `set_variable`; with the key first, the modifier is released at once and Alt Tab closes. `key_up_value` is not used, because only the held last event keeps it. Each hotkey takes its key with `optional: ["any"]` plus one manipulator per side choice of its held modifiers, with the other modifiers' variables at 0. The tray feeds them to the tap's own `KeyMatcher` and beats held continuous hotkeys itself, since Karabiner-Elements sends no repeats. No `relay` means no hotkey manipulators. Key Remap toggled off sets the variable to 0, so hotkeys fall back to the tap. A remap's output still reaches the tray's tap, so ctrl+shift+r remapped to cmd+shift+r would fire a cmd+shift+r hotkey there. To stop that, every idle tick of the engine loop Key Remap sends the relay a `HotkeyLease { lease, unrelayed }`: `lease` is true while Karabiner-Elements is active with the variable on, and `unrelayed` names the few hotkeys Karabiner-Elements has no key name for. The lease carries no full combo list, so it always fits the relay's datagram (`DATAGRAM_BYTES` in the tray's `hotkeys/capture/platform/macos/relay.rs`); the tray matches against the hotkeys it announced. The tap passes an announced, relayed combo through untouched for `LEASE_TTL` (`libs/runtime/src/hotkey_relay.rs`) after the last lease, because Karabiner-Elements already delivered the physical press through the relay. A dead Key Remap lets the lease lapse, and the tap takes the combos back. The idle tick also records whether the lease is on in `InputState`, and the Secure Input watch reads it: while Karabiner-Elements relays qol hotkeys, an app holding Secure Input pauses nothing, so no "qol hotkeys are paused" toast fires. Before the first tick, the backend's `relays_qol_hotkeys` capability stands in, so a daemon started under Secure Input does not warn falsely. Doctor has no live lease and uses that capability, so its `secure_input` check stays ok on Karabiner-Elements.

## Common changes

**Add a rule kind:** extend contract schema, raw/resolved engine types, native transformation on macOS and Windows, serialization, and tests in one change.

**Add per-app behavior:** inspect whether each resolved rule carries an explicit target predicate. If policy is only a global exclusion list, restructure around per-rule predicates instead of stacking inverse filters.

**Expand platform support:** implement a real input adapter and permission story on top of `platform/engine/`, keep target dependencies scoped, verify cleanup, then change `plugin.toml`. A non-target adapter must return typed errors (`qol-project:qol-arch-code`, section "Stubs for unsupported OSes").

## Native input invariants

- Native callback ownership is explicit; raw-pointer/`Arc::into_raw` lifetimes are paired and tested.
- Reload never exposes partially resolved state to the callback.
- Exclusion/target policy is evaluated from the same frontmost-app snapshot as the event transformation.
- Permission denial is visible and actionable.
- Shutdown cannot leave a tap, grab, or synthetic input device active.
- Dev dependencies require live test references; remove leftovers.

## Verification

The checks in `qol-project:qol-arch-code`, section "Verification matrix", and `qol check` run in CI for every target `plugin.toml` declares plus the typed-error fallbacks (`qol-workflow:qol-monorepo-rules`, section "CI builds and tests"). Runtime remapping claims require live input and cleanup verification on the adapter platform.
