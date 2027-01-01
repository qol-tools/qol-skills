---
name: qol-plugin-launcher
description: Use when working on the qol-tray launcher plugin, including retained GPUI behavior, discovery and ranking, launching, daemon activation, hotkey diagnostics, config, and tests.
---

# qol-plugin-launcher

Launcher is a long-lived GPUI search surface activated through qol-tray. The checked-out manifest, source, and tests own its exact features and platform set; this skill owns architectural boundaries and invariants.

## Contract sources

Contract files follow `qol-project:qol-shared-libs`, section "Plugin contract ownership". The host action executor and launcher daemon parser jointly own activation routing.

When tracing activation, follow the manifest action into qol-tray's action executor, daemon transport, launcher parser, and UI command channel. Derive action names and endpoints from source rather than a copied sequence here.

## Source ownership

| Path | Responsibility |
|---|---|
| `src/main.rs`, `src/lib.rs`, `src/cli.rs` | Process boundary, public composition, and the headless command surface. |
| `src/app/` | Daemon IPC and retained-process command lifecycle. |
| `src/config/` | Typed launcher settings. |
| `src/discovery/` | Entry discovery, indexing/cache, search/ranking, and platform application sources. |
| `src/launch/` | Target-selected execution of a chosen entry. |
| `src/flow/` | Rows of a launcher flow, parsed from the shared `qol_plugin_api::launcher_flows` model. |
| `src/doctor/` | Read-only checks with target-selected probes. |
| `src/ui/` | GPUI state machine, input, layout, render, retained window host, click-away behavior, keepalive, and trace events. |
| `tests/` | Executable properties for search, navigation, ranking, layout, caches, modifiers, and other pure behavior. |

Keep platform differences inside feature-owned `platform/` modules. Keep ranking/navigation/layout deterministic and testable without GPUI or OS processes.

## Retained surface invariants

- The daemon amortizes GPUI startup and reuses its window host across activations.
- The keepalive surface cannot become focusable, visible in Alt-Tab, or an empty desktop window.
- Each activation reloads the inputs that may have changed and applies monitor placement before reveal.
- Query and selection state reset according to config through one controller transition.
- Blocking discovery/index work never occupies GPUI executor workers.
- Reveal follows the shared compositor-safe surface contract.
- Each activation summons `FocusPriority::Launcher` and does not show while alt-tab holds a live claim; every dismiss and failed open releases it. The rules live in `qol-project:qol-plugin-gpui-surfaces` (focus priority).

## Search and launch invariants

- Discovery produces typed entries; ranking is a pure function over entries, query, config, and stable history inputs.
- `qol_frecency::ranking` alone places rows. Every kind of row (app, flow, action, file) gives a `Ranked` key and is placed by `Ranking` from its text match, its use and the user's raise, so no kind leads the list and every kind can be raised and lowered. A `Placed` row cannot be built outside it, a worse match takes `FuzzyMatch::behind`, and the `list ranking` owner entry refuses usage and raise code anywhere else. Incident (2026-12): actions and flows had their own fixed head start and no raise, so new actions pushed the apps the user had ranked down the list.
- File caches are versioned/validated and fail closed to a rescan when corrupt or incompatible.
- Time arithmetic saturates under clock skew; frecency cannot underflow or become negative.
- Property-test generators must actually distinguish query and padding alphabets.
- Plugin actions come from `launcher-actions.json`, which the tray writes (`qol_plugin_api::launcher_actions`). Every typed word must start a word of the label or of the plugin's name. Enter hides the launcher first and then asks the tray to run the action like a key press (`host_exec::press_action`), so a window action meets the window that was in front and the tray shows any failure. The launcher starts before the tray has written its lists, so once it is subscribed to `LauncherAppsSynced` it reads them and the app folders again (`WatchSignal::Listening`). A toggle outranks its on and off sides and is sized by the word that matched (`sizing::toggle_strength`), so it is never drawn smaller than them.
- Launch functions receive structured paths/arguments. Never reconstruct shell command strings for application bundles or user paths.
- Unsupported target behavior returns a typed error from its adapter.

## Hotkey capture boundary

Hotkey capture belongs to qol-tray (`apps/tray/src/hotkeys/capture/`; `qol-tray:qol-tray-core`, section "Hotkeys"), not the launcher. On Linux the tray captures through evdev and re-emits unbound keys through uinput, and falls back to X11 passive grabs, where registration success does not prove delivery because another desktop client may own the same combination. Before diagnosing a launcher hotkey, read the tray doctor's hotkey checks (`apps/tray/src/doctor/checks/`: the capture backend, desktop shadows, and dev-link staleness) and compare desktop shortcut configuration and process start order.

The evdev capture keeps these invariants:

- Device discovery, exclusive grab, virtual-device forwarding, modifier state, hotplug, and cleanup stay inside a dedicated input capability.
- Matches route through the same host action executor as every other activation.
- Every device is ungrabbed on shutdown and panic; failure can make physical input unavailable until descriptors close.
- Missing permissions surface as explicit diagnostics, with a fallback path when exclusive input is unavailable.

Derive registry paths, endpoints, and action IDs from host source.

## Common changes

**Add a discovery source:** implement it behind discovery's platform/source boundary, normalize entries before ranking, and add cache/search properties.

**Change ranking:** write pure examples and properties covering ordering, monotonicity, empty queries, and clock skew before UI integration.

**Change the GPUI window:** verify cold, retained, resized, cross-monitor, blur, and click-away behavior using shared surface traces. Click-away hears presses from `qol_platform::watch_presses` (`qol-project:qol-shared-libs`); `src/ui/click_away/` keeps only the per-OS hit test of the launcher window, run on the main thread for each pointer press after the monitor armed. Where the press observer is refused (a Wayland session), click-away traces `unsupported`.

**Change contract/config:** update TOML, typed consumers, daemon routing, and tests together.

## Verification

The checks in `qol-project:qol-arch-code`, section "Verification matrix", and `qol check` run in CI for every target `plugin.toml` declares (`qol-workflow:qol-monorepo-rules`, section "CI builds and tests"). Input capture and retained-window claims need live platform evidence from the pull request's CI build or a guest (`qol-workflow:qol-monorepo-rules`, section "Runtime behavior verifies on a CI build").
