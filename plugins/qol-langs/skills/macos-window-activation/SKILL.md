---
name: macos-window-activation
description: Use when qol code must bring ANOTHER app's window or app to the front (an alt-tab pick, a reveal in the file manager, a window-actions restore) on any OS, or when reading an `ACTIVATE_*` trace. Names the one owner, `qol_windowing::foreground`, how to request, when its watch stops (settled, yielded to a press, superseded, lost) and the qac owner entries that refuse an activation typed by hand. Covers the macOS mechanics behind it - why NSRunningApplication.activate is inert on macOS 14+, why SkyLight `_SLPSSetFrontProcessWithOptions` is necessary but ignored by an actively-front app, the `AXFrontmost` app attribute that foregrounds a fighting app, the picker-teardown restore the watch has to beat, AXRaise/unminimize ordering, reading the true frontmost window via CGWindowList, and the click-gesture / modifier-drop focus pitfalls. For our own popup's focus use gpui-conventions ("Eagerly stealing OS window focus").
---

# Bringing another app's window to the front

One owner brings a window or app that is not ours to the front: `qol_windowing::foreground` (`libs/windowing/src/foreground/`). It asserts, watches whether the target stays in front, and lets go the moment the user chooses something else. Call it; an activation typed in a plugin is refused (see "What qac enforces, and what it cannot see").

On macOS the assert is not `NSRunningApplication.activate`. That call is **non-authoritative** on modern macOS and loses to apps that re-assert frontmost. The reliable path talks to the WindowServer directly via private SkyLight symbols, the way AltTab.app does. The sections from "The core gotcha" on explain those mechanics.

## The owner: `qol_windowing::foreground`

`foreground::request(Request { target, lead, hazard, patience }, observer)` returns a `Ticket` at once. The work runs on the owner's one worker thread per process, so the first assert never blocks a UI thread.

- `target`: `Target::Window(WindowId)`, or `Target::App` with a pid or an app id (a bundle id on macOS). A window is verified by its window id, never by its pid alone.
- `lead`: `Lead::Assert` brings the target to the front, then watches. `Lead::Follow` is for a target something else brings up (`open -R` asking Finder): it watches, and asserts only when the target shows up behind. Take the ticket before the launch and `cancel` it when the launch fails.
- `hazard`: `Hazard::RequesterClosing` says the caller's own key window closes as it asks. The OS then hands the front back to the app that had it before, so the watch has to outlast that restore. `Hazard::None` otherwise.
- `patience`: how long the watch may run. It is the only number a caller supplies; the schedule of looks, the undo window and the settle time belong to each OS strategy in `foreground/platform/<os>/`.
- `observer`: receives every `Event`. Pass `qol_runtime::foreground_probe(who)` to record the request and its end, and wrap it when the caller has more to record, as Alt Tab's `actions/front.rs` does. The library never prints.

A newer request ends the one being watched, and so do `cancel(ticket)` and `cancel_pending()`; a request taken off the queue still makes its first assert unless a newer request is already waiting. `wait(ticket, limit)` blocks until a request ends, for a caller that would otherwise exit before the watch runs. `front_self()` fronts the calling process. `hand_front_back(pid, observer)` is for a popup that closes without a pick: one assert of the app it took the front from, dropped when a request outranks it, when it is stale, or after a pointer press.

The decisions are a focus machine, `qol_windowing::focus::Pursuit` (`libs/windowing/src/focus/pursuit/`), table-tested without a desktop and runnable by `qol-desktop-sim` (`qol-tray:qol-apps-testing`, desktop-sim.md). A strategy answers three questions only: how to assert, what is in front now, and when the user last pressed (`qol_platform::InputMark`, the press clock owner).

## When the watch stops

An activation that keeps re-asserting after its target is in front fights the user. Incident: Alt Tab re-asserted on a fixed schedule and kept polling after the picked window was in front, so a click on another window a moment after the pick read as "the target is behind" and the picked window came back over the click, again on every click within the schedule. The watch therefore has exactly these ends, judged at every look, first match first:

| End | When |
| --- | --- |
| `Superseded` | a newer request, `cancel` or `cancel_pending` |
| `TargetGone` | the target was on screen and no longer is |
| `Yielded(press)` | the user chose elsewhere (below) |
| `Settled` | the target is in front once the undo window has passed, or at the first look that sees it in front where presses cannot be read |
| `Lost(rival)` | the target was in front and lost it twice, to a third app or after the undo window |
| `NeverAppeared` | a followed target did not show up within `patience` |
| `Unwatched` | the strategy cannot look, or the looks ran out right after an assert |
| `Refused(..)` | no such target, the platform lacks the means, the process is not trusted, or the assert failed |

Otherwise the target is behind and the watch asserts again. After `Settled` nothing is watched or asserted, so a later click is never fought.

The user chose elsewhere when:

- a pointer button was pressed after the target was last seen in front (after the request, when it never was) and the press was not on the target. A press is judged once, where the pointer was at the first look that saw it, against the window stack that last showed the target in front; the stack after the click would show the clicked window on top.
- a key was pressed in that time and cannot have been aimed at the target: a third app is in front, or the target is followed and has never been in front. Typing into the picked window never yields.

The undo window is the time in which the OS may still undo the switch by restoring the previous app. On macOS every `Lead::Follow` has one, and so does `Lead::Assert` with `Hazard::RequesterClosing`. Inside it the watch looks often, and the requester or the displaced app in front with no press elsewhere is read as that restore and asserted over at every such look.

Limits to know before blaming a trace: inside the undo window, the user going back to the displaced app right after a press on the target, or by a keyboard switch, is read as the restore and overridden once; a Dock click that lands inside the target window's bounds reads as a press on the target; the press clock is the HID one, so key auto-repeat can end a follow early.

## The core gotcha: `activate(.ignoringOtherApps)` is inert on macOS 14+

`NSRunningApplication.activate(options: .activateIgnoringOtherApps)` (objc2: `activateWithOptions(NSApplicationActivationOptions::ActivateIgnoringOtherApps)`) is **deprecated and has no effect from macOS 14**. The Swift toolchain says so itself:

```
'activateIgnoringOtherApps' was deprecated in macOS 14.0: ignoringOtherApps is
deprecated in macOS 14 and will have no effect.
```

It can still **return `true`** while doing nothing forceful, so a `let ok = app.activate(...)` check is not success evidence. Reproduce against an app that re-asserts frontmost and classify failures by these durable shapes:

- **Mode A**: target app never comes forward (the user's "selected app didn't focus").
- **Mode B**: right app, wrong window (a floating window like Teams' "Sharing Indicator" wins).

## The macOS assert: SkyLight, then `AXFrontmost`

The macOS strategy is `libs/windowing/src/foreground/platform/macos/`; the AX and CoreGraphics helpers it shares with other crates are `qol_windowing::platform::macos::{ax, cg}`. Its first assert runs in this order: find the window through AX (by id, then a brute-force scan), clear `AXMinimized`, `AXRaise`, `AXMain` and `AXFocused`, then SkyLight's front-process call with the window id plus two key-window event records, then the app's `AXFrontmost`. Later asserts repeat the app-level steps and look for the window on any Space. Traps it encodes:

- `_SLPSSetFrontProcessWithOptions` is authoritative for the **process**, and two synthetic event records then make the chosen window key (AltTab's makeKeyWindow layout). It is necessary and **not sufficient**: it may return `0` (accepted) while an actively-front Regular app keeps focus.
- The authoritative foregrounder against a fighting app is the target application's `AXFrontmost` attribute, which goes through the accessibility activation path. It can transiently return `kAXErrorCannotComplete` (-25204) when the app is busy; the watch's next assert covers that.
- `AXRaise` reorders a window **within its own app's z-stack**; it does not make the app frontmost, so AXRaise alone produces Mode A. It also does not restore a minimized window: clear `AXMinimized` first or the raise is a no-op.
- `NSRunningApplication.activate` is never the foregrounder on its own. The first assert calls it only when SkyLight refused (it failed to `dlopen`, or `GetProcessForPID` failed); later asserts call it beside `AXFrontmost`.
- SkyLight lives in `/System/Library/PrivateFrameworks`, which the linker does not search. Reach it with `dlopen`/`dlsym` from libSystem (always linked): no `#[link]`, no `build.rs`, no framework search path. Resolve the symbols on first use.
- `GetProcessForPID` is deprecated but still turns a pid into the `ProcessSerialNumber` SkyLight takes.

Why a one-shot assert loses: the picker is a key-holding window owned by an Accessory daemon. On commit the daemon deactivates and the WindowServer **restores the previously-active app**, clobbering the activation. That restore is what the undo window watches for. A reveal has the same hazard from the other side: `open -R` from a background process may leave Finder's window behind, and the launcher or a preview that asked is closing its own key window.

## Reading the TRUE frontmost window

The strategy's look, and any verification, reads the user-perceived front from CoreGraphics, not `NSWorkspace.frontmostApplication` alone (that is app-level and async-settling):

- Enumerate `CGWindowListCopyWindowInfo(onScreenOnly | excludeDesktopElements, ...)`. The list is front-to-back.
- The **first window with `kCGWindowLayer == 0`** is the frontmost *normal* window. Popups/ghosts sit at `NSPopUpMenuWindowLevel` (layer != 0) and are skipped, except that a target that is itself a popup counts at any layer.
- `kCGWindowOwnerPID`, `kCGWindowNumber`, `kCGWindowOwnerName`, `kCGWindowLayer` need **no** Screen Recording grant. Only `kCGWindowName` (the title) does.

This is callable from any thread (no `MainThreadMarker`), which is why the watch runs on the worker thread.

## Accessory-app + key-ghost pitfall

An `Accessory` (`LSUIElement`) app that shows a key popup it never `orderOut`s / `resignKey`s does **not cleanly yield activation**: it stays the active app holding key. The authoritative SkyLight call sidesteps this, but dismiss the popup *before* requesting the target so the WindowServer can hand off. Dropping the `orderOut` on dismiss in favour of an alpha=0 keep-alive ghost once left the app holding key.

## Click-gesture pitfall (focus-related)

Native gestures fire **before** your app reacts, e.g. Option+Click on the Dock = "hide others". A click-to-dismiss popup **cannot** intercept them. To prevent a stray modifier-click from triggering an OS gesture while your picker is up, lay a **full-monitor backdrop overlay that swallows mouse-down** (`stop_propagation`); clicks that miss your panel dismiss the picker instead of reaching the OS.

## Modifier-event pitfall (hold-to-switch)

`on_modifiers_changed` can be **silently dropped while your window is not yet `keyWindow`** (notably right after window reuse). For reliable alt/modifier-**release** detection, poll `CGEventSourceFlagsState(.combinedSessionState)` on a short timer as a ground-truth fallback; don't trust the event alone.

## Other platforms

- **Linux X11**: the strategy sends an EWMH `_NET_ACTIVE_WINDOW` client message to the root window with source 2 and a real server timestamp, and the **window manager** performs the activation. Two requests must never share a millisecond, or the window manager cannot order them. `qol_windowing::platform::linux::active_window::ActiveWindow` is the one place that types the atom: it reads the active window and posts the request. Presses cannot be read, so the watch settles at the first look that sees the target active. An app target and a session with no X server are refused.
- **Windows**: `Window::raise_to_foreground` in `qol_windowing::platform::windows` (the `AttachThreadInput` sequence), unwatched.

## What qac enforces, and what it cannot see

The owner guard (`qol-project:qol-arch-code`, "Enforcement: owner guard") reads these entries from `.qac/owners.json`; each has a lock test in its owning crate's `tests/owners.rs`:

- `window foreground`: the tokens the owner types to bring something to the front (the AX frontmost and raise names, the SkyLight symbols, `_NET_ACTIVE_WINDOW`, the Win32 foreground calls, `raise_to_foreground`, `post_activation_request`, `hand_front_back`).
- `foreground by other means`: spellings the owner never uses (xdotool and wmctrl verbs, AppKit selectors, `SwitchToThisWindow`, the `kAX*` constant names). Only the emu workflows type them, to drive a guest from outside.
- `popup focus retry`: `spawn_reassert_driver` stays in gpui. It keeps polling after its target is in front, which is right for a popup that must hold focus and wrong for a foreign window the user may leave.
- `desktop opener`: `/usr/bin/open` and Explorer's `/select,` belong to `qol_apps::desktop_integration`, whose reveal follows the file manager to the front.
- `press clock`: `CGEventSourceSecondsSinceLastEventType` belongs to `qol_platform::InputMark`.

An `allow` row names one file and one token. A caller that has not moved to the owner yet keeps its token in a file that holds nothing else, so its row cannot hide a second use.

The guard reads tokens, so it cannot see:

- `wmctrl` flags typed apart (`"-i", "-a"`), or `open` found on the search path or named in an argument list (always spell `/usr/bin/open`);
- an X11 client message built from an atom that was interned elsewhere;
- `cx.activate(true)` and other activation of our own app through gpui, which is the popup's business (`gpui-conventions`);
- a terminal told to focus one of its own windows (kitty `focus-window`).

A review has to catch those. When one slips through, add its spelling to the entry and to the lock test.

## Reading an activation in the trace

`qol_runtime::foreground_probe(who)` (`libs/runtime/src/foreground_probe.rs`) writes two probes per request, the same for every caller:

- `ACTIVATE_REQ who= ticket= target= lead= hazard= patience_ms= pid=`
- `ACTIVATE_END who= ticket= elapsed_ms= end= asserts= press= rival=`

Read `end` first. `settled asserts=1` is a clean switch; more asserts mean a restore was beaten. `yielded press=pointer` means the user clicked elsewhere and the owner let go; `superseded` means a newer pick. `rival` is who was in front at the last look that saw the target behind: `requester`, `displaced` (the app in front before the request), `third` or `unknown`.

Alt Tab adds its own tags to the same events (`ACTIVATE_WIN`, `ACTIVATE_TIMING`, `ACTIVATE_REASSERT`, `ACTIVATE_SETTLED`, and in debug builds the stack and key-focus samples), which `qol trace alt-tab` lays out. A popup's hand-back reports as `FOCUS_RETURN phase=handed`.

## Reproduce / verify a focus bug (method)

A focus bug is "sometimes" by nature. Make it deterministic:

1. Start from the trace above: the `ACTIVATE_END` of the bad switch names the end, the number of asserts and the rival. Never add stderr output: the daemon is supervised by qol-tray, which owns its streams (`qol-project:qol-arch-code`, "Output: log, trace, command output").
2. Drive real switches, then **isolate clean reads**: discard any request that a newer one superseded; fast spamming pollutes the rest.
3. Classify each clean request: the target app never in front → Mode A; right app, wrong window → Mode B. In a debug build the stack samples show which window was on top.
4. Turn the order of events into a row of the `Pursuit` table tests (`libs/windowing/src/focus/pursuit/tests.rs`) before changing a rule, and verify the fix by the same trace: every clean request must reach the requested window and stay there after teardown, including against a known focus-fighter, and a click elsewhere must end it `yielded`.

## See also

- `gpui-conventions` → "Eagerly stealing OS window focus" (focusing your *own* popup: `window.focus` + `window.activate_window`), "Blur fires immediately on PopUp windows".
- `qol-plugin-alt-tab:qol-plugin-alt-tab` → ghost-popup placement, AX stall/cache/parallel, daemon-backed picker.
- `qol-project:qol-plugin-gpui-surfaces` → focus priority, when two of our own popups re-assert focus against each other.
