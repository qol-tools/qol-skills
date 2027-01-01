---
name: qol-plugin-gpui-surfaces
description: "Use when giving a qol plugin a native gpui surface - a contract-driven settings panel, toast, picker, or other summonable window. Covers the tray-owned singleton settings host, the shared qol-gpui surface kit, capability routing and fallbacks, runtime queries/actions, and placement/focus/dismiss invariants."
---

# qol-plugin-gpui-surfaces

qol plugins feel "installed" when their UI is native: summoned from the
launcher, centered on the active monitor, keyboard-first, gone on ESC.
The shared kit in `libs/gpui` makes that a wiring job, not a
windowing project. **Never hand-roll plugin windows; extend the kit.**
Contract-driven settings are hosted by qol-tray; custom pickers, overlays,
and toasts remain plugin-owned.

## The shared kit (libs/gpui)

| Piece | File | What it owns |
| --- | --- | --- |
| `Surface` builder | `surface/` | Window creation for `SurfaceKind::Toast` (PopUp, unfocused, corner-anchored, optional timeout), `SurfaceKind::Panel` (Normal, focused, monitor-centered, designed-size locked) `SurfaceKind::OverlayPanel` (the same contract plus the shared overlay state) and `SurfaceKind::MonitorFrame` (click-through, unfocused, placed on a display's full bounds and over its panels) |
| `SurfaceDismisser` | `surface/` | Close from anywhere (key handler, click, timer). Deferred out of event dispatch - see invariants |
| `MonitorFrame` | `monitor_frame/` | A frame around one real monitor: `MonitorFrame::show(bounds, cx)`, `move_to` and drop. Four click-through strips on the display's edges draw `selection_frame::frame`, the frame qol-shot draws around a selection (see "A frame around a monitor") |
| `Toast` + `ToastHost` | `toast/` | Theme-backed passive messages with semantic tones, timed or persistent lifetime, optional activation, replacement, and dismissal |
| `SettingsWindowHost` | `settings_panel/` | Retains exactly one settings window and implements open, focus-same-plugin, replace-with-another-plugin, and park/reveal across Escape |
| `SettingsRuntime::tray` | `settings_panel/` | Routes hosted runtime queries and actions through qol-tray's existing HTTP API |
| `open_from_async` / `open_plugin_settings` | `settings_panel/` | Plugin-owned fallback entrypoints for code already running GPUI |
| Written when chosen | `settings_panel/commit/` | `Settle` holds a change that waits before it is written, and `commit::words` holds every hint, verb and answer that says a change is written, kept or thrown away (see "Settings are written when chosen") |
| Choose, list and item cards | `settings_panel/view/` | Select and multi-select rows push a choice card (`choose_card.rs`); list rows push a list card and its item cards (`list_card.rs`) |
| Entries cards | `settings_panel/view/` | An `object_array` or option-less `string_array` pushes an entries card. With `reorder = true` the card picks entries up and carries them (`entries_carry.rs`), and `add_label` names its add row |
| Menu | `kit.rs` | Every floating menu is the kit menu (`qol-project:qol-gpui-theme`, component register); a surface never styles its own |
| Focus priority | `focus_priority/` | Rank of summoned popups that hold key focus, and the cross-process claims that make a lower popup stand down (see invariants) |
| `ScrollList` | `scroll_list.rs` | Selection + scroll-window state shared with launcher/removeapp |

`Surface::show_focused` is for interactive panels (`Render + Focusable`),
`Surface::show` for passive toasts. Both hand the view a
`SurfaceDismisser`.

A resident panel that must reopen fast is built with `Surface::retain_on_dismiss`
and shown with `Surface::show_focused_on(&monitor, ..)`; later it is re-shown with
`OpenedSurface::present_on(Some(&monitor), cx)`, which returns false when the
window is gone so the caller creates a new one. A window that hands the monitor it
sits on to another process reads it with `ActiveMonitor::holding(window, cx)`, and
the receiver resolves the key through `MonitorTracker::monitor_for_key`.

Use `Toast` to describe passive feedback and retain a `ToastHost` for
presentation. `ToastHost` owns window identity, in-place content replacement,
timeouts, dismissal, and the hidden-window barrier needed before capture.
Plugins own only message content, semantic tone, activation behavior, and
domain trace context. A shared-toast extraction is incomplete while a consumer
still owns a parallel status renderer, timeout generation, or window adapter.
Headless plugins request a host-owned toast route instead of starting a GPUI
application solely for feedback.

`SurfaceKind::Panel` is the single window-behavior contract for ordinary QoL
GPUI panels: the window opens at its declared size, centered on the active
monitor, and stays a normal movable, resizable task-switcher window that never
shrinks below its `min_size` (the declared size when unset). Mark only
non-interactive top chrome with the shared `PanelDragArea::panel_drag_area`;
never put a drag listener on the whole root, where child clicks would start
window moves. Retained settings panels may change their declared size
programmatically when replacing content; the shared surface layer must update
the native size constraint with that change.

A size the panel did not ask for within `REQUESTED_SIZE_SETTLE` (`surface/mod.rs`) is the user's, whether a
frame drag or a window tool (window-actions over AX, a tiling window manager)
set it: the panel keeps it, `SurfaceDismisser::user_sized` turns true, and a
remembered panel reopens at it. A maximized or fullscreen size never counts. A
panel changes its own size only through `SurfaceDismisser::resize_window` or
`OpenedSurface::resize`, and its minimum only through
`SurfaceDismisser::set_min_size`; each marks the request, so a window manager
clamp that answers it is not the user's. A bare `window.resize` on a panel
reads as the user's. The settings panel fits its height to the page until the
user sizes it, and never while it is maximized or fullscreen. Incident: when
only drags counted, the page fit undid window-actions' centre, maximize and
snaps on Settings.
The settings panel's minimum width is the compact page plus the rail; the
device column (`DEVICE_LIST_WIDTH`) adds its width to the minimum only while a
page shows it, and the panel grows to that width when it opens such a page
narrower. Incident: when the device column counted on every page, the minimum
was wider than half a laptop screen and a half-screen snap left Settings off
the right edge.

A panel built with `WindowMemory::reopened_by_action` or
`reopened_by_settings` comes back after a tray restart or update: before it,
the tray (`apps/tray/src/window_reopen`) lists each remembered window that is
open and whose owner runs, and after it, it runs that window's open action or
settings page again, but only once the old owner is gone. It waits up to
`SURVIVOR_GRACE` for owners that are still exiting and skips a window whose owner still runs,
such as an Explorer that a desktop file started outside the tray. Both checks
use `qol_process::is_pid_gone`, because after an exec the previous tray image's
daemons stay zombies of the same pid. Incident (qol-tools/qol#465): every
update opened a second Explorer window next to the one that was still open.

`SurfaceKind::OverlayPanel` is the same window contract plus the shared overlay
configuration; select it for a panel that must stay above other windows (see
the invariant "Overlay panels use `SurfaceKind::OverlayPanel`"). Reveal, focus
reassert, collapse/expand resize and dismissal all stay on the shared path.

`Surface::title_bar(bool)` picks the window frame. `Panel` defaults to the
system title bar and `OverlayPanel` to none. With the frame on, the window
manager draws the title bar and buttons and resizes the window from its frame;
an overlay keeps its above-others level but gets a normal caption on Windows
and the floating level on macOS. With it off, a surface with a `min_size`
resizes from its own edges. A windowed plugin lets the user choose: declare
`[window]` with `title_bar = <default>` in `qol-config.toml`, which adds a
"Window" section with one "System title bar" switch scoped to this machine,
and pass the stored value to `.title_bar(...)` when the window opens; each
plugin's `qol-config.toml` holds its default. The settings panel is always
framed and the launcher and alt-tab stay popups.

## A frame around a monitor

`MonitorFrame` marks a real display, for a card whose rows are about one monitor.
The settings panel shows it around the display selected in the Displays card (`settings_panel/view/display_frame.rs`) and drops it when the card or the window is left.

- The owner keeps the `MonitorFrame` and reconciles it on render: compare the bounds it wants with the bounds it last asked for, and call `show`, `move_to` or drop only on a change.
  Dropping the value closes the strips.
- Give it the bounds the host last reported, never a staged or just-written position.
  A finished write holds the written position until the host is read again, and the host may normalize it, so the frame jumped for a moment when it read the card's own display (`DisplayLayoutState::selected_on_host` is the host's value).
- A failed frame is a warning, not an error: the card works without it.
- On X11 a strip is a managed window for a few milliseconds before it turns override-redirect, and Muffin pushes a managed window into the work area and can still move it after it left.
  `surface/hold.rs` checks each strip's place while it settles and takes its bounds again.
  A new always-on-top surface that must sit over a panel needs the same hold; test it with `xwininfo -root -tree` over many openings, because the fault shows on one opening in ten.

## Settings are written when chosen

A setting takes effect when the user chooses it.
No settings page has an Apply or Save row, and no description asks for a restart.

- A change that must not be written on every step waits in `commit::Settle`: a display moved in the Displays card is written a few seconds after it is put down (`Settle` owns the time), Esc puts it back, and leaving the card writes it at once.
- A card that can be left while a write runs keeps what was put down meanwhile and writes it after (`display_layout_card.rs`, `DisplayLayoutLeft`).
- The words for this (the hints, the verbs and the save question) come from `commit::words`.
  The owner entry `apply step` in `.qac/owners.json` refuses those words typed anywhere else, and the `applyStep` rule refuses a restart or apply sentence in `qol-config.toml`.

## A switch opens its options

Every option that depends on a switch sits on that switch's page: one row that is both the switch and the way in, as Bluetooth does.
Put the options in a section with `page = "<the switch's field>"`.
The switch is a stored `boolean`, or a `page` field with `action`, `active_action`, `active_query` and `active_value_from` when a runtime query answers it.
The options can be set while the switch is off, and none of them waits greyed out for it.

Enforced twice, for core and every plugin. The contract test `a_switch_opens_its_options_as_a_page` (`libs/config/tests/contract_cards.rs`) refuses a field whose `show_when` names a switch.
Rule `switch-first` (`bin/switch-first.cjs`, `qac lint`) refuses a text that sends the user to another switch first.

Incident (2027-01-01, qol-tools/qol#747): Input had its cursor switch, a greyed-out option and a separate page in three rows, and the user asked for one row with every option inside.
Residual: two switches in the contract that depend on each other only in Rust, without such a text, and core pages drawn by hand in Rust (Linked devices, Profiles, Update Manager) are not seen; a look at the page catches those.

## Settings take the mouse

Settings are keyboard first, and every keyboard step has a mouse step.

- A key in the hint bar is a button: `SettingsHintBar` sends the hint's keystroke through `Kit::hint_press`, so a new hint needs no click code of its own.
- A row takes the click with `.on_click(..)`, or says `.readout()` when the keyboard cannot select it either.
  The `row-pointer` rule refuses a `SettingsRow` with neither.
- A control inside a row (slider, switch, tile) takes the press itself over its whole height, not only over its drawn line.

## Contract settings are host-owned

On Linux and macOS, qol-tray intercepts an action before normal plugin
dispatch when both conditions hold:

1. The selected action has `kind = "settings"`.
2. The plugin has `qol-config.toml`.

`[capabilities] gpui` plays no part: a plugin with no GPUI of its own
(memory) still gets the hosted page.

The first eligible request starts qol-tray's hidden settings-surface process.
Later requests go to that process over its singleton socket. One GPUI
`Application` and one `SettingsWindowHost` own the visible window:

- The same plugin request focuses the retained window.
- A different plugin request replaces the root view in that window.
- Escape parks the native window unmapped and pauses live queries; the next
  request recenters and reveals that same window before resuming queries.
- qol-tray stops the host during orderly shutdown and before restarting GPUI
  processes after an accent change.
- The shared daemon listener arms the host-death watchdog, so a tray crash or
  orphaned child cannot leave the settings host resident.

Do not add a plugin ID switch to the host. It loads the manifest and contracts
from the resolved plugin root, derives the heading from the manifest, and uses
the minimum declared query poll interval. A new contract-driven panel opts in
through metadata and contracts only.

Windows and host-start failures continue through the plugin's normal
daemon/runtime settings target. Keep that fallback path working; native
settings must never strand a headless or unsupported environment.

## Settings panel = contract, not new UI truth

A plugin's gpui settings panel derives everything from the existing
`qol-config.toml` contract, the single settings source. The host builds `SettingsPanel { plugin_id, contract, heading }`
and `SettingsRuntime::tray(plugin_id)`; plugins do not wire a second normal
settings window.

From an existing plugin GPUI daemon, use `open_from_async` (or
`open_plugin_settings`) and keep the plugin's settings fallback on `Err`. These
are fallbacks or direct plugin entry points, not the normal tray settings route.

Do not re-implement rows, key handling, or persistence per plugin -
extend `settings_panel/` instead. What the kit module guarantees:

1. Values load via `GET /api/plugins/{id}/config` on the tray
   (127.0.0.1:42700), falling back to the plugin's `config.json` only
   when the tray is unreachable; `resolve_config` merges them over the
   contract. The retained window rereads every source's stored values
   each time it is presented (`stored_values.rs`) and updates the rows
   whose stored value changed, unless a card or an edit is open or a save
   ran after the read started, so a value a plugin saves itself
   (Explorer's pins) shows the next time the window opens.
2. `ResolvedField` kinds map to row controls: boolean → toggle (space),
   select → choice card, string_array with `options` or `query` →
   multi-select choice card, number → typed edit with min/max clamp,
   string/string_array → text edit, color → hex text edit with a live
   swatch, status → query-backed shared `StatusIndicator`, action →
   dispatchable row, and list → query-backed live rows. Query-less actions
   render as commands, never as a false `[off]` state. Query-backed actions
   may use `label_map` keys `true` and `false` for semantic state labels;
   semantic states stay neutral instead of inheriting boolean on/off colors.
   object_array and object_map render as editable rows, and a field the panel
   cannot render shows a visible unsupported row instead of being skipped.
   `show_when` is evaluated from the current controller value by the
   shared row model; hidden rows leave both rendering and keyboard navigation
   immediately when that value changes. Query-backed option objects may carry
   an optional RGB `accent`; shared renderers preserve that generic decoration,
   while the producing domain owns its meaning. Never teach `qol-gpui` about
   provider, device, session, or tool identities.

   Reorder cards (`reorder`, `add_label`, `row_label`) are specified in
   `docs/plugin-contract.md` (its "Entries cards" entry).
3. All query-backed controls use the shared `SettingsRuntime`. Hosted panel
   persistence uses the tray config endpoint, while `SettingsRuntime::tray`
   sends queries and actions through the existing HTTP and action paths. If a
   daemon owns mutable runtime state (discovery, pairing, connection health),
   it remains the only hardware owner. A plugin-owned fallback adapter must
   call that daemon rather than re-running hardware logic in the GPUI process.
   Contract seeds and stored values render immediately; live options and rows
   merge through the runtime poll after the first frame. Slow IPC never runs in
   first-frame construction or occupies GPUI executor workers. The executor
   boundary is canonical in `qol-langs:gpui-conventions`.
4. Runtime activity presentation belongs in the contract, never plugin UI.
   Action and list fields reuse `active_query`, `active_value_from`, and
   `active_label`; shared renderers own polling and presentation. GPUI uses the
   shared `qol_gpui::StatusIndicator`, and plugins add no local animation or
   polling state. Set `variant = "toggle"` when an action's active query is a
   stable on/off state; shared renderers then show the colored binary state
   without presenting it as ongoing work. Reserve the default active spinner
   for operations that are actually in progress. A successful action refreshes
   its `active_query` immediately. The daemon must acknowledge only after the
   mutation completes. When that acknowledgement carries a boolean at
   `active_value_from`, the tray preserves the payload and the shared renderer
   applies it directly; otherwise it queries immediately. Periodic polling is
   only the external-change backstop. Rearm that backstop from action
   completion so a pre-action or propagation-stale read cannot overwrite the
   authoritative result.
5. Select and multi-select rows push a choice card (`open_choose_card`,
   `on_choose_card_key`). Arrow keys move between tiles. In a single-select
   card, Enter, Space or a click chooses the tile and pops the card; in a
   multi-select card it toggles the tile and the card stays open.
6. A list row with items opens a list card of its items (`open_list_card`);
   Left/Right step the item slider when the list has one. List row actions use
   `row_action` / `row_actions` in contract order, and the first action whose
   `when` field is truthy is the primary action. Enter or Space on an item
   opens its item card (`open_item_card`) when the contract gives an
   `item_card` or the item has a primary action. The item card lists the
   actions in contract order with the highlight on the primary action, can
   carry the `item_card` input row, and Enter runs the selected action
   (`run_item_card_action`), interpolating its `input` from the item, and pops
   back to the list card. The shared spinner shows until the query refreshes.
   A list can also give each item live controls on its item card with
   `row_controls` (`control` = `color`, `number`, `switch` or `text`, each with
   an `action`; a bounded `number` takes `variant = "slider"`), a colour chip on
   the row with `row_swatch`, and a switch on the row with `row_toggle`
   (`action` and `active_action`). `row_controls` needs a `qol-runtime.toml`.
   A list with `detached = true` never draws on the top level: it draws only
   where an item's row action links to it. Lights is the reference: the
   `qol-config.toml` of `qol-lights`.
   Wire payload-bearing adapters with `SettingsRuntime::with_input_action`;
   never decode row data or build action cards in plugin-specific GPUI code.
7. Every change saves immediately by PUTting **row values merged over
   the loaded config** to `PUT /api/plugins/{id}/config`. No apply
   button. Merging (not rebuilding from rows) is load-bearing: fields
   the panel does not own (unsupported rows, query-backed rows) must
   survive a save, while row fields still self-heal stale values. NEVER write `config.json`
   directly as the primary save: those files are materialized artifacts
   the tray regenerates from its profile scope store at boot, so direct
   writes silently revert on restart (and a partial file in the
   installs root shadows the whole canonical config, because
   first-readable-wins). File write is the offline fallback only; the
   boot-time config drain merges it back into the store.
8. Whole numbers serialize as JSON integers, and `qol-config`
   canonicalizes whole floats at load as the backstop - a `6.0` in a
   stored config once made a `usize`-typed plugin config fail to parse
   ENTIRELY, silently reverting every setting to compiled defaults.
9. Rows scroll when the contract is taller than the monitor; selection
   stays visible, so keyboard-first holds on any screen size.
10. Every colour and size comes from the theme through the kit, as
    `qol-project:qol-gpui-theme` says, so every plugin panel looks the same.
11. Section labels and descriptions come from the contract; Enter opens a
    section or card. Escape is the only back key: it closes the filter, then
    pops one card, then ascends to the rail, then dismisses the panel. Left
    never goes back; Left/Right only step a number edit or a list card's item
    slider. Plugins do not create local category cards or navigation state.
12. Every setting has one home: one contract field on one page, or one
    native core page. A second page that edits it is a deliberate shortcut
    listed in `DELIBERATE_SHORTCUTS`, and a native core page lists the core
    settings it edits in `NATIVE_PAGE_SETTINGS`. The panel hides a section
    header whose only row repeats it, so that row reads as part of the group
    above; rename or merge such a section unless it is the page's first
    group. `apps/tray/src/settings_surface/platform/setting_homes.rs` fails
    CI on either.

Contract field capabilities (options on string_array, query-backed
selects) are documented in `qol-project:qol-shared-libs`.

## Wiring checklist for a plugin

1. **Settings action** in `plugin.toml` (`kind = "settings"`). qol-tray
   auto-exports a launcher entry (`<Name> Settings`) for every installed
   plugin with one - no per-plugin launcher code.
2. **Native opt-in** via `[capabilities] gpui = true` only when the plugin
   draws its own GPUI windows: it covers the GPUI lifecycle (theme broadcast,
   restart on accent change), not hosted contract settings.
3. **Config contract** in `qol-config.toml`; do not create a second settings
   schema or plugin-local renderer.
4. **Queries the contract references** are declared in
   `qol-runtime.toml` and answered by the daemon
   (`ReadResult::HandledWithData(json)`); the hosted panel reaches them over
   `GET /api/plugins/<id>/queries/<name>` through `SettingsRuntime::tray`.
5. **Fallback target** remains valid for unsupported platforms or host-start
   failure. It may open the shared settings panel from the plugin's own GPUI
   daemon; never silently do nothing.
6. **Keyboard-first**: up/down navigate, space toggles, enter activates
   (opens cards / begins edits / commits), typing a digit starts a
   number edit directly, ESC closes innermost-first (edit → card →
   panel). Mouse is secondary.

## Invariants (violations are bugs)

- **At most one hosted settings window is visible.** Never create a second
  `Application`, host process, or window per plugin. Same-plugin activation
  focuses; cross-plugin activation replaces; Escape parks the retained native
  window. Remove and recreate only when retention is unsupported or the native
  park operation fails.
- **The host is generic.** Eligibility comes from action kind, the config
  contract, and the GPUI capability. Rendering comes from `qol-gpui`; runtime
  work comes from existing tray routes. No per-plugin host branches.
- **Only contract settings are host-owned.** Custom pickers, transient
  overlays, and toasts keep their plugin-owned lifecycle.
- **Panels pick the runtime-owned active monitor** -
  `MonitorTracker::snapshot_monitor()`, which consumes qol-tray's
  `pick_active_monitor` decision. Never re-derive from raw focus or
  cursor indices (`snapshot_monitor_focus_first` pins panels to the
  last-focused window's monitor). Toasts use `snapshot_cursor` corners.
  qol-arch-code's active-monitor guard denies windows opened outside the
  kit and `ActiveMonitor`s built outside `qol_gpui::monitor`.
- **Content drawn inside a full-display overlay avoids the display's dead
  zones.** A dead zone is part of the panel that cannot show pixels: the
  MacBook camera notch. A reserved area (menu bar, Dock, taskbar, panel
  struts, the work area) still shows pixels and is not a dead zone, because
  an overlay that freezes the whole screen covers it on purpose.
  `qol_gpui::dead_zone` owns the question: `DeadZoneProvider` with one
  adapter per OS, `native_dead_zones(monitor)` for the live answer.
  `MonitorPlacement::projected_bounds` takes the zones, so an overlay cannot
  place content without answering it; `clear_bounds` and `clear_area` serve
  windows and stacks of several elements. The macOS adapter reads
  `NSScreen.safeAreaInsets.top` (macOS 12+) and the widths of
  `auxiliaryTopLeftArea` and `auxiliaryTopRightArea`, so only the notch's
  span is dead and content beside it keeps its place. Windows and Linux
  report none: desktop Windows has no cutout API (`SPI_GETWORKAREA` and
  `MONITORINFO.rcWork` are reserved areas), and X11 `_NET_WORKAREA`, struts
  and Wayland layer-shell exclusive zones are reserved areas too. Asahi
  Linux hides the notch by shortening the display mode, so the reported
  monitor already excludes it. An answer the OS cannot give (off the main
  thread on macOS, no matching `NSScreen`, an unlisted target) is
  `DeadZoneReport::Unknown`, which places as no zones and emits a
  `DEAD_ZONE` trace. There is no qac rule for this: whether a `Bounds`
  came from a top-anchored placement is data flow the token guards cannot
  see, so the required `zones` argument is the gate.
- **The Surface picks each kind's native chrome; show and hide only change
  visibility.** The `SurfaceKind` reveal path calls the chrome entry points
  (`configure_popup_window`, `configure_overlay_window`,
  `disable_window_shadow`, ...) while the window is still hidden. Kit windows
  are transparent and draw `float_shadow`, so a toast's native shadow is off:
  macOS builds the shadow of a clear window from its alpha and traces the soft
  shadow into a stepped dark edge. qol-arch-code's owner guard (`window chrome`
  entry) denies chrome calls outside those entry points.
- **Panels reveal only after placement and fresh content settle.** Muffin
  places WM-managed Normal windows itself; `Surface` maps the real view behind
  a zero-opacity/input-passthrough native gate and asserts the origin. On Linux
  it then waits for GPUI to process a new native bounds event, render the target
  viewport at that layout epoch, and present a frame covering that render
  before restoring opacity; why a render callback is not that proof is
  `qol-langs:gpui-conventions`, "The WM owns Normal-window placement on X11".
  The gate needs a compositor: with no owner of
  `_NET_WM_CM_S<screen>` (a desktop without one, or a panel opened before
  the desktop's compositor starts) `Surface` opens the window shown and
  skips it, since zero opacity hides nothing and a failed gate used to remove
  the window.
  Every live native window title must be unique because placement and focus
  helpers resolve by title; retained activations intentionally keep the same
  title and native window ID. A second live window with the same title gets a
  `-N` suffix, and a title is freed when its window goes away, however it
  closes. Rename a live window only through `SurfaceDismisser::retitle`, which
  keeps the reservation and the focus retry on the new name.
- **Interactive surfaces are `WindowKind::Normal`** on Linux; PopUp maps
  to a non-focusable NOTIFICATION and keystrokes leak to the terminal.
- **Overlay panels use `SurfaceKind::OverlayPanel`, never a local overlay
  call.** A plugin that must stay above other windows selects the kind; the
  shared reveal path applies `configure_overlay_window`
  (`_NET_WM_STATE_ABOVE`, `SKIP_TASKBAR`, `SKIP_PAGER`, decorations off,
  fixed size) while the window is still hidden. Calling
  `configure_overlay_window` directly bypasses the reveal gate and the
  kind-aware focus reassert; CLI Sessions is the reference consumer.
- **A popup retries its own focus only.** `reassert_focus_until_held` and the
  retry driver under it (`spawn_reassert_driver`) keep polling after the popup
  holds focus, which is what a popup that must keep focus needs and what a
  window of another app must never get: the user may leave it. Bringing
  another app's window to the front is `qol_windowing::foreground`
  (`qol-langs:macos-window-activation`), and qac's `popup focus retry` owner
  entry refuses the driver outside `libs/gpui`.
- **Window dismissals are deferred.** `SurfaceDismisser::dismiss` runs via
  `cx.defer`, because a re-entrant `WindowHandle::update` fails silently
  (`qol-langs:gpui-conventions`, gotchas). Destructive dismissals are one-shot. Retained
  settings dismissals stay reusable across every park/reveal cycle.
- **A lower-ranked popup stands down while a higher one holds focus.**
  `qol_gpui::focus_priority` ranks summoned popups that hold key focus:
  `FocusPriority::Launcher` below `FocusPriority::AltTab`. A popup calls
  `summon(priority, title)` when it starts to show. While another process
  holds a live higher claim it returns `Summon::Outranked`, and the popup does
  not show; otherwise it writes the claim (pid, title, time) as
  `<priority>.json` under the runtime dir's `focus-priority/`. Every hide and
  every failed open calls `release(priority)`, which removes only this
  process's claim. While a higher claim from another process is live, every
  shared re-assert path stands down: the macOS input hold releases instead of
  re-asserting on resign-key or resign-active, the X11 input hold loop exits,
  and `reassert_focus_until_held_with` stops. A claim counts only while its pid
  lives and for at most `CLAIM_MAX_AGE` (`focus_priority/store.rs`), so a
  crashed or stuck claimant cannot lock a lower popup out. A popup that never
  summons holds no rank and never yields. A new popup that holds key focus
  adds its variant in rank order and summons and releases on its show, hide
  and open-failure paths; two popups that both re-assert without a rank flap
  focus until one runs out of retries, as the launcher and alt-tab did on
  macOS. Traces: `FOCUS_PRIORITY` (`step=claimed`, `outranked`, `released`,
  `yield`), `HOLD_YIELD`, `INPUT_HOLD_YIELD` and `FOCUS_REASSERT step=yielded`.

## Verifying

The `qol-gpui` tests in CI cover row, activation-decision, intent, and merge
logic, and qol-tray action-executor tests cover eligibility and fallback
routing. Visual, focus, and singleton behavior need a live compositor: the
pull request's CI build through `qol pr try`, or a guest
(`qol-project:qol-dev-environments`). Exercise this sequence:

1. Open one eligible plugin and record the visible window ID.
2. Open it again and require a `focused` activation.
3. Open another eligible plugin and require `replaced` with the same window ID.
4. Press Escape and require the window ID to disappear from the mapped window
   list. Reopen the same plugin and require `focused`, the same window ID,
   compositor visibility, and keyboard focus.
5. Repeat the Escape/reopen cycle; a retained dismisser must not become
   one-shot after the first close.

Use `qol trace --grep SURFACE_ACTIVATION --replay` for route, dispatch, command
receipt, preparation, activation, fallback, and stop evidence. For open
latency, compare dispatch to `SURFACE_REVEAL phase=revealed`, then require
`phase=frame-ready moved=true layout_confirmed=true viewport_ready=true
fresh_frame=true content_rendered=true`, matching `expected`, `observed`, and
`rendered` sizes, `phase=revealed shown=true`, and finally `phase=ready
focus=true`. `repaint_requested=true` says only that GPUI accepted a refresh
request; it does not prove presentation. Command receipt and preparation
distinguish executor starvation from construction cost. Exercise cold
first-show, ESC/reopen, cross-plugin size changes, and multi-monitor centering
in a guest; never drive the developer's desktop. A
headless test cannot prove compositor behavior.

## gpui specifics

Framework-level patterns and gotchas (focus, key handling, deferred
elements, testing) live in `qol-langs:gpui-conventions`.
