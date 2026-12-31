---
name: qol-plugin-window-actions
description: Use when working on the qol-tray Window Actions plugin, including snapping, centering, minimize/restore, monitor movement, continuous glide actions, Cinnamon/X11 behavior, platform backends, or window-movement diagnostics.
---

# Window Actions

Work in the plugin whose manifest declares `id = "qol-window-actions"`, from the qol-monorepo root. Treat
`plugin.toml` as the source of truth for supported platforms, runtime commands,
actions, daemon configuration, and which actions are continuous.

## Runtime contract

- Keep execution in the Rust `qol-window-actions` binary. Do not add a shell
  entrypoint fallback.
- Validate `plugin.toml` through
  `qol_plugin_api::manifest::PluginManifest::load_and_validate()` in the
  contract test.
- Route ordinary actions through `platform::execute_action()`.
- Route continuous actions through the daemon because their state spans
  multiple requests.
- Load settings through the qol-config contract. Keep the Rust type, contract
  defaults, and property tests aligned.

## Start here

| Concern | Source |
|---|---|
| Binary composition and command line | `src/main.rs`, `src/cli.rs` |
| Daemon lifecycle and request handling | `src/app/` |
| Action model | `src/action/` |
| Typed settings | `src/config/` |
| Continuous-action model | `src/glide/` |
| Minimize/restore rules and state | `src/restore/` |
| Action diagnostics and doctor | `src/diagnostics/`, `src/doctor/` |
| Platform selection and OS backends | `src/platform/` |

Keep Cinnamon action routing, geometry, glide control, and X11 integration
under the Linux platform backend. Keep Accessibility behavior under the macOS
platform backend. Discover their internal modules from those ownership roots
instead of relying on a copied file inventory.

Follow the platform declaration in `plugin.toml`; the presence of a compiled
module does not by itself make that platform supported.

## Continuous glide ownership

The end-to-end flow crosses qol-tray and the plugin:

1. `plugin.toml` marks each glide action as `continuous` and `while_held`, so the
   launcher does not list it.
2. qol-tray registers the hotkey and emits structured `start`, `heartbeat`, and
   `stop` phases.
3. `src/app/` parses the phase and keeps one `GlideController` alive for
   the active session.
4. The platform controller owns active directions and updates window motion.

Preserve these invariants:

- A physical direction release stops that direction immediately.
- Releasing a required modifier stops every active continuous action.
- Heartbeats extend the watchdog; they do not change direction intent.
- The watchdog stops motion if the host disappears or phase delivery breaks.
- The most recently started direction wins when opposite directions share an
  axis.
- Diagonal motion is normalized so it is not faster than axial motion.
- Motion uses elapsed time rather than assuming every timer tick is exact.

Do not suppress terminal releases to work around autorepeat. A start recovered
from physical state may not have a matching global-hotkey release, which turns
release suppression into stuck movement. Fix input reconciliation in qol-tray
instead of teaching the plugin to guess whether a key remains held.

## Cinnamon movement invariant

Cinnamon may constrain a requested frame position at a monitor or work-area
boundary. After `move_frame()`, read `get_frame_rect()` and reconcile the
controller coordinates with the actual frame position. Preserve fractional
motion only when Cinnamon accepted the requested integer target.

Never continue dead-reckoning from a rejected position. Otherwise the internal
coordinate accumulates invisible overshoot at an edge, and reversing direction
appears delayed while the internal value travels back to the visible window.

Unmaximize a focused window before starting a new Linux glide session. Keep the
same window for the session rather than switching targets as focus changes.

## Monitor order

Move to the previous or next monitor steps through the monitors left to right
by where they sit on the desktop (x, then y) and wraps at the ends, on every
platform. Never step through the window manager's monitor numbers: Muffin
numbers monitors in an order that does not follow their positions.
Incident (2026-11-29, qol-tools/qol#642): Muffin numbered three displays right
to left, so "next monitor" went left.

## Fullscreen windows that claim a monitor

A fullscreen client can name its monitor to the window manager with
`_NET_WM_FULLSCREEN_MONITORS`. Muffin then keeps the window on that monitor:
`move_to_monitor` returns and the window stays, for the move script and for
Muffin's own move-to-monitor key alike. Wine and Proton games send that claim
once their window is mapped, and it can arrive late: after a move, naming a
monitor the window already left.

The Linux monitor move therefore:

- reads back the monitor the window landed on, and never trusts that the script
  returned;
- releases the claim with a `_NET_WM_FULLSCREEN_MONITORS` client message that
  names no monitor, then places the window by window id on an absolute monitor;
- runs the relative move once. After a release Muffin moves the window to the
  monitor the refused move named, so a second relative move carries it two
  monitors over;
- watches a moved fullscreen window until it has stayed, and releases and
  places again each time the client pulled it back.

Never move such a window by turning fullscreen off and on: the client answers
the state change, and the claim survives it.

When a fullscreen window will not move, `xprop -id <window>
_NET_WM_FULLSCREEN_MONITORS` shows the claim as Xinerama indices, which
`xdpyinfo -ext XINERAMA` lists. Muffin rewrites that property only when the
window's state changes, so it can lag behind the claim Muffin holds.

Live-test a change here on a fullscreen Proton game with three monitors: about
twenty presses in both directions, some of them fast.

Incident (2026-12-10, qol-tools/qol#713 and qol-tools/qol#715): fullscreen World
of Warcraft under Proton moved once after the game started and never again, and
the action reported success. After #713 released the claim, 2 of 15 moves were
still pulled back by a late claim.

## Diagnose glide behavior

Classify the symptom before changing input code:

- If it depends on a monitor edge, maximized state, or window geometry, inspect
  requested versus actual Cinnamon frame positions first.
- If the host emits the correct phase immediately but motion is wrong, inspect
  the plugin controller or compositor script.
- If the host phase itself is missing or late, inspect qol-tray hotkey capture
  and physical-state reconciliation.

Correlate the host and plugin trace in one timeline with `qol trace --replay --grep WINACT_` (`qol trace -h` for the flags; the trace file and the flight recorder are `qol-project:qol-arch-code`, "Output: log, trace, command output").

`WINACT_HOTKEY` identifies the event source and active chord,
`WINACT_DISPATCH` measures host transport, and `WINACT_GLIDE` reports the
daemon phase, direction, elapsed time, and compositor observation. Carry
`trace_session`, `trace_seq`, and `trace_source` through the daemon request so
the rows remain joinable.

New diagnostic events are `qol_runtime::probe!`, as `qol-project:qol-arch-code`, "Output: log, trace, command output", and `qol-trace-discipline` say.

Only probe lower input layers when the host trace is wrong. On X11,
`xinput test-xi2 --root` observes raw XInput events. To isolate the kernel input
stream from X11 and qol-tray without changing device settings, use a bounded
exclusive evdev capture:

```bash
sudo timeout 20s evtest --grab /dev/input/eventN
```

Read the device node from `xinput list-props <device-id>`; never hardcode an
event number in code or documentation.

## Minimize and restore

Keep minimized-window state as a validated LIFO stack. Before restoring, reject
expired records, stale process identities, excluded window types, launcher
windows, and windows that are no longer hidden.

Platform behavior belongs behind `WindowSystem`:

- Linux uses X11 window discovery/activation and the runtime-directory state
  file.
- macOS uses Accessibility identities and restores only the window represented
  by the top valid record.
- Windows uses Win32 window identities and the runtime-directory state file.

Do not move platform-specific window identity or activation rules into shared
restore logic.

Bringing a window or app to the front belongs to `qol_windowing::foreground`
(`qol-langs:macos-window-activation`). Restore still fronts the app itself
and blocks until the app is active before it reports the restore, which a
request to the owner does not do yet. Until restore moves, its activation
calls stay where they are under `allow` rows of the foreground owner entries:
on macOS in `src/platform/macos/app_front.rs`, which holds nothing else, and
on Linux the `wmctrl` call in `src/platform/linux/system.rs`. A new
activation typed anywhere else in the plugin is refused. The minimize hold
reads the user's presses through `qol_platform::InputMark`, the live press
observer the foreground owner uses.

## Validate changes

The plugin suite (`qol-window-actions`) runs in CI, as `qol-workflow:qol-monorepo-rules`, "CI builds and tests", says.

For continuous movement changes, verify at least:

- direction changes on both axes without acceleration lag;
- release stops immediately;
- opposite directions obey most-recent intent;
- diagonal speed matches axial speed;
- reversing away from every constrained monitor edge starts immediately;
- watchdog cleanup stops motion after host loss.

Live movement is checked on the pull request's CI build (`qol pr try`) or in a
guest (`qol-project:qol-dev-environments`). Prove which binary runs before
blaming the code: `qol-tray:qol-tray-dev-recompile`.

## Platform limits

The Cinnamon glide backend is X11-specific. Keep Wayland work behind a separate
compositor capability boundary. Windows has a real glide controller; macOS
returns a clear unsupported error until it has one. Do not add a partial
fallback that can leave motion active.
