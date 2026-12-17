---
name: qol-plugin-alt-tab
description: Use when working on the qol-tray alt-tab plugin, including its retained GPUI picker, OS window discovery, preview capture, window actions, daemon lifecycle, config, and shared settings surface.
---

# qol-plugin-alt-tab

Alt Tab replaces the host switcher with a retained GPUI picker. Exact actions, daemon metadata, platform availability, and artifact names come from `plugin.toml`; settings fields come from `qol-config.toml`.

## Contract ownership

- `plugin.toml` owns public action IDs, command arguments, daemon endpoints, menu entries, capabilities, platforms, and release artifacts.
- `qol-config.toml` owns renderer-neutral settings and defaults.
- `Cargo.toml` owns platform dependencies and the package binary name.
- Contract validation is executable through the plugin tests and `qol check`.

Change a public action across the manifest, host binding, daemon parser, and tests together. Never copy the action/platform inventory into this skill.

## Source ownership

| Path | Responsibility |
|---|---|
| `src/main.rs` | Thin module wiring and process entrypoint. |
| `src/runtime/` | Argument routing, daemon action transport/startup, and the settings handoff to qol-tray. |
| `src/config/` | Typed settings consumed by the picker. |
| `src/picker/` | Show dispatch, retained-window creation/reuse, cache types, layout, state, gathering, monitor updates, and the picker view with its live-preview lanes (`picker/view/live_preview/`). |
| `src/app/` | GPUI input and element rendering. |
| `src/discovery/` | Platform-neutral window metadata plus target-selected enumeration. |
| `src/capture/` | Preview capture capability and target-selected capture implementations. |
| `src/preview_plane/` | Platform-specific live preview plane behavior when used. |
| `src/actions/` | Activate, close, quit, minimize, and other host-window operations behind target adapters. |
| `src/rendering/` | Preview-renderer selection, image conversion, and debug traces. |
| `src/platform/` | Native bindings shared by the feature adapters. |

Keep target cfg wiring inside feature-owned `platform/mod.rs` files. Picker/app code must call feature boundaries without direct OS selection.

## Directory invariants

Module form, `platform/` layout and the ban on catch-all directories are `qol-project:qol-arch-code`, "Rust module and directory hygiene". For this plugin:

- Keep `src/` limited to `main.rs` plus owned module directories; never put config, daemon, aliases, or feature helpers back at the root.
- Put layout/state/cache logic beneath `picker/`, live-preview scheduling beneath `picker/view/live_preview/`, and preview image conversion beneath `rendering/`.
- Keep `PickerState` in `picker/state.rs`; do not hide large named modules inline inside `picker/mod.rs`.

## Retained picker invariants

- GPUI initializes in the long-lived daemon; show actions reuse a retained picker rather than paying cold GPU startup.
- A keepalive surface may retain the application, but it must never appear in Alt-Tab or as an empty desktop window.
- Every show refreshes OS window metadata and reloads config before selection/render decisions.
- Dismissal hides/removes the picker without terminating the daemon.
- Reuse reapplies size, monitor placement, transparency, shadow, focus, and first-frame reveal requirements.
- Every `Arc<RenderImage>` the picker holds goes through `qol_gpui::image_registry` (`REGISTRY.retain` / `REGISTRY.release`), and the view drains its caches back to it on release (`PickerState::drain_to_registry`). Why: `qol-langs:gpui-conventions`, "Shared image / atlas refcount lifecycle".
- On X11, a visible picker holds the keyboard with `qol_gpui::popup_window::grab_keyboard`, so desktop shortcuts such as Cinnamon's `<Control><Alt>Tab` switcher cannot fire under it. The grab runs on gpui's own X connection, because a grab from a second connection takes the keys away from gpui. A grab refused while the tray's hotkey grab holds the keyboard is retried on the next window activation change. Every dismiss releases it, because the dismissed picker stays mapped as an invisible ghost and the X server would keep the grab.
- A hidden picker that starts to show calls `capture_focus_return` before it takes focus. The picker activates itself before its window is shown, so a capture after that reads the picker as the active window and Escape leaves no window focused.
- Every pick (Alt release, Enter, card click) goes through `activate_and_dismiss`, whose `pick_steps` names the picked window with `set_focus_return` before the dismiss. On X11 the dismiss hands focus to the focus return target, so a pick that dismissed first gave the window the picker opened over focus for a moment; a Wine game (WM_TAKE_FOCUS, input hint False) then took focus back after the picked window had it, whenever the dismiss's and the activator's activation requests carried the same millisecond timestamp. The dismiss's hand-back and the pick are focus machines (`qol_windowing::focus::HandBack`, and `Activation`, which adapts the foreground owner's `Pursuit` to X11), and `picker/view/focus_sim.rs` runs them under every order of the window manager, the game and the clock; a change to either runs that scenario in CI (`qol-tray:qol-apps-testing`, desktop-sim.md).
- A picker that starts to show, and a refocus while the modifier is held, claims `FocusPriority::AltTab`; every dismiss and failed open releases it. The launcher stands down under that claim instead of fighting the picker for focus; the rules live in `qol-project:qol-plugin-gpui-surfaces` (focus priority).

Follow `qol-project:qol-plugin-gpui-surfaces` and `qol-langs:gpui-conventions` for hosted settings and compositor-safe retained-window reveal.

## Non-negotiables

1. **Live query per show. No polling, no long-lived MRU cache.** Visible windows
   are queried fresh on every open so z-order matches what the OS thinks is
   frontmost. Any observer/store/stacking-watcher that "keeps state warm" leaks
   stale windows and misses focus changes.
2. **Strategy pattern, zero `#[cfg(target_os)]` in business logic.** Platform
   differences live behind a trait in per-OS modules, as
   `qol-project:qol-arch-code` ("Capability-specific backends", "Stubs for
   unsupported OSes") says.
3. **AX calls can stall.** Always keep a messaging timeout, parallel AX prefetch
   so one slow PID caps `max` not `sum`, and a short-TTL slow-PID-aware cache so
   repeated opens skip known-slow PIDs.
4. **A card shows only a shot taken during this open.** Opening never waits on
   capture: the picker reveals at once, and every non-minimized card shows its
   app icon on a placeholder until a shot requested during this open replies,
   then fades in on its own. No deadline decides when a card fades. Each open is
   numbered (`begin_open`), every capture carries the number it was requested
   under, and only a reply from the current open lifts a placeholder; a failed
   shot keeps the placeholder and is retried. The current window's shot starts
   as soon as the window list is read; the rest follow in card order, and the
   selected card is recaptured only after every card has had its first shot.
   On macOS a ScreenCaptureKit window shot takes a fixed time whatever the size
   or configuration, and shots, stream starts and shots from a second process
   all run one at a time, so a card's fade time is the OS's, not ours.
   Previews fit the whole window inside the card (`fit_within`, `Contain`),
   never crop it. Background lanes still warm the cache while the picker is
   hidden, but their frames never replace a card that already landed this
   open. The icon cache is per-app and long-lived.
5. **Daemon-backed picker.** Cold GPUI startup is too slow for Alt+Tab, so the
   daemon stays resident: the picker window is created once and reused across
   opens, never destroyed between opens on macOS. A hidden keepalive PopUp stops
   GPUI from quitting when the picker is dismissed.
6. **Config and window cache reload per show**, so settings and MRU are current
   without a restart.
7. **Diagnostics through `log::` and `qol_runtime::probe!`**, as "Output: log,
   trace, command output" in `qol-project:qol-arch-code` says; no
   `[alt-tab/...]` prefix, because the log target already names the module.
8. **Data-driven dispatch over N-way switches.** Rule kinds, action handlers, and
   platform bindings go through `{ key, handler }` tables.
9. **Focus-out is passive; it NEVER activates the selection.** Activation is
   owned solely by explicit user intent (Enter, card click, alt-release via
   `on_modifiers_changed` or the alt-poll fallback). Routing activation through
   focus-out lets a click-outside hijack the selected window.
10. **The picked window comes to the front through
    `qol_windowing::foreground`, on every OS.** `src/actions/front.rs` is the
    only caller: one request per pick with `Hazard::RequesterClosing`, because
    the picker teardown hands the front back to the previous app, and
    `cancel_pending` when the picker opens again. The plugin types no
    activation call and runs no retry loop of its own; a loop that kept
    polling after the window was in front brought it back over the user's
    next click. The stop rules, the trace tags and what qac refuses:
    `qol-langs:macos-window-activation`.

## Ghost popup: active monitor is qol-runtime's single source of truth

The picker stays alive between invocations as an invisible ghost and recenters
as the user moves between monitors, so the next show is a pure visibility toggle
on the correct monitor.

- Show and ghost paths both resolve placement through
  `PopupPlacement::from_tracker(tracker)` at use time. The plugin holds zero
  monitor state: never cache a last active monitor, never decode event payloads
  for routing, never re-implement crossing/reclaim logic. Runtime owns that
  decision. If the picker lands on the wrong monitor, the fix is in qol-runtime,
  not here.
- Do NOT use `from_tracker_focus_first` for this picker. It forces focus to win
  over more-recent cursor activity, breaking "follow the user". Focus-first is
  only for popups that must strictly track the focused window.
- `FocusChanged` / `CursorMoved` / `MonitorsChanged` are recompute triggers, not
  carriers of the active-monitor decision. Ghost recenter runs the same placement
  computation the show path uses; pixel-exact match is the contract.
- The macOS popup level, the y-flip against the first `NSScreen::screens(mtm)`
  entry (never `NSScreen::mainScreen()`, which follows the focused window) and
  the click-through ghost live in `qol_gpui::popup_window` (its macOS
  platform module); the picker never sets them itself.
- gpui `window_bounds()` is screen-local, not global gpui coords; reconcile
  against `NSWindow::frame()` if in doubt.

The shared per-monitor ghost mechanism and the reason cross-monitor moves are
banned live in `qol-langs:gpui-conventions`, "Ghost popup architecture".

## Build and dev

- Builds and tests run in CI, as `qol-workflow:qol-monorepo-rules`, "CI builds and tests", says. No Makefile as a build system.
- A resident daemon keeps serving the old binary until restarted, and a copied binary in the plugin root can shadow the workspace build. Prove which binary runs before blaming the code: `qol-tray:qol-tray-dev-recompile`.

## Systematic debugging

Recurring failure mode: stale state persists across opens because a cache was
designed optimistically. For any "works first time, then gets weird" report, audit
each cache for the correct lifetime: preview (background-warmed, pruned to the
live window set per show), icon (per-app), MRU/window-order (per-query), AX
results (short TTL, slow-PID aware), and the daemon binary itself (rebuilt vs
running).

## Testing

Test shape and the bar a test must clear are `qol-tray:qol-apps-testing`. Here that means property tests for ordering invariants (window-order merge, MRU stabilization), parsing and path safety, and tables for exact-output contracts (window enumeration to `WindowInfo`, AX filter decisions).

## Discovery and capture

Discovery returns stable window identity and ordering; capture returns preview content for that identity. Do not merge them merely because a platform API supplies both.

Platform availability is real only when discovery, activation, preview capture or an explicit fallback, retained reveal, and runtime tests all work on that target. A compiling stub is not support.

For blank or stale previews, determine whether the limitation is the compositor/windowing substrate, the chosen capture API, image-lifetime handling, or stale discovery identity. Record evidence from the actual adapter; do not add a timeless "known issues" list.

## Settings ownership

The settings action is hosted by qol-tray as a native GPUI panel built from `qol-config.toml`; the plugin's `--settings` path only asks the tray to open it (`qol_apps::desktop_integration::open_plugin_settings_via_tray`). Do not create a bespoke settings implementation in the plugin.

## Common changes

**Add a window action:** extend the platform-neutral action boundary and implement every target adapter, returning typed errors for unsupported behavior.

**Change preview behavior:** update capture, rendering representation, image lifetime, and reuse tests together. Verify cold and retained paths.

**Change selection/input:** keep modifier release, explicit confirmation, blur dismissal, and fast-tap fallback within one state machine. Add transition tests before GPUI event glue.

**Change contract/config:** edit owning TOML and typed consumers together, then run contract validation.

## Verification

CI compiles every manifest-declared target, runs Clippy with warnings denied, the plugin tests and `qol check`. Visual/reveal claims need a compositor-backed run, never the developer desktop: the pull request's CI build through `qol pr try`, or a guest (`qol-project:qol-dev-environments`).
