---
name: macos-window-activation
description: Use when a qol plugin (alt-tab, launcher, window-actions) must bring ANOTHER app's window to the front on macOS, or make its own popup key. Covers why NSRunningApplication.activate is inert on macOS 14+, why SkyLight `_SLPSSetFrontProcessWithOptions` is necessary but silently ignored against actively-front apps, the `kAXFrontmost` app attribute that actually foregrounds a fighting app, the generation-guarded re-assert loop that beats the picker-teardown race, AXRaise/unminimize ordering, reading the true frontmost window via CGWindowList, dlopen-ing a private framework, and the click-gesture / modifier-drop focus pitfalls. Built from a reproduced alt-tab focus bug, not generic docs. For our own popup's focus use gpui-conventions ("Eagerly stealing OS window focus"); this skill is about foregrounding a foreign app.
---

# macOS Window Activation & Focus

Foregrounding another process's window on macOS is not `NSRunningApplication.activate`. That call is **non-authoritative** on modern macOS and loses to apps that re-assert frontmost. The reliable path talks to the WindowServer directly via private SkyLight symbols, the way AltTab.app does.

## The core gotcha: `activate(.ignoringOtherApps)` is inert on macOS 14+

`NSRunningApplication.activate(options: .activateIgnoringOtherApps)` (objc2: `activateWithOptions(NSApplicationActivationOptions::ActivateIgnoringOtherApps)`) is **deprecated and has no effect from macOS 14**. The Swift toolchain says so itself:

```
'activateIgnoringOtherApps' was deprecated in macOS 14.0: ignoringOtherApps is
deprecated in macOS 14 and will have no effect.
```

It can still **return `true`** while doing nothing forceful, so a `let ok = app.activate(...)` check is not success evidence. Reproduce against an app that re-asserts frontmost and classify failures by these durable shapes:

- **Mode A**: target app never comes forward (the user's "selected app didn't focus").
- **Mode B**: right app, wrong window (a floating window like Teams' "Sharing Indicator" wins).

## The fix: authoritative activation via SkyLight

Bring the process **and** a specific window to the front through the WindowServer. `_SLPSSetFrontProcessWithOptions` is authoritative; two synthetic event records then make the chosen window key (AltTab's makeKeyWindow layout).

The workspace owner is `qol_windowing::platform::macos::activation` (`libs/windowing/src/platform/macos/activation.rs`): `set_front(pid, wid)`, `ax_app_frontmost(pid)` and `ns_activate_app(pid)`. Call it; never copy the FFI into a plugin. Traps it encodes:

- SkyLight lives in `/System/Library/PrivateFrameworks`, which the linker does not search. Reach it with `dlopen`/`dlsym` from libSystem (always linked): no `#[link]`, no `build.rs`, no framework search path. Resolve the symbols once.
- `GetProcessForPID` is deprecated but still turns a pid into the `ProcessSerialNumber` SkyLight takes.

`set_front` foregrounds the **process** and is necessary, but it is **not sufficient on its own**. `_SLPSSetFrontProcessWithOptions` may return `0` (accepted) while an actively-front Regular app keeps focus. The authoritative foregrounder against a fighting app is the target **application's `kAXFrontmost` attribute** (next section). The synthetic events are best-effort (a malformed record is ignored, so they layer safely on top). `NSRunningApplication.activate` (`ns_activate_app`) is never the foregrounder on its own. Alt Tab's first attempt calls it only when `set_front` returns false (SkyLight failed to `dlopen` or `GetProcessForPID` failed); every re-assert pass (below) calls it beside `ax_app_frontmost`.

## `kAXFrontmost` on the app is the authoritative foregrounder

`AXUIElementPerformAction(win, kAXRaiseAction)` reorders a window **within its own app's z-stack**; it does **not** make the app frontmost, so AXRaise alone produces Mode A. And **AXRaise does not restore a minimized window** - clear `AXMinimized` (set false) *before* AXRaise or the raise is a no-op.

To foreground a **fighting** app where `set_front` is ignored, set the target application element's `kAXFrontmost` attribute (`ax_app_frontmost`). This goes through the accessibility activation path, honored even when `set_front` is not.

It can transiently return `kAXErrorCannotComplete` (-25204) if the app is momentarily busy; the re-assert loop (below) covers that.

Full order: unminimize → AXRaise (window) → `set_front` + synthetic key events (process + window) → `ax_app_frontmost` (app).

## Re-assert until it sticks (the teardown race)

A one-shot activation can still lose even with `set_front` + `AXFrontmost`. Root cause: the picker is a key-holding window owned by an Accessory daemon; on commit the daemon deactivates and the WindowServer **restores the previously-active app** (the source), clobbering the activation. Re-assert on a short, generation-guarded background loop until the target is actually frontmost:

- Poll the CG-frontmost pid on the bounded retry schedule owned by the activation helper; while it is not the target, re-issue `ns_activate_app` + `ax_app_frontmost`, plus `set_front` when the first attempt's `set_front` succeeded.
- Guard with an `AtomicU64` generation bumped on every activation; a stale loop bails the instant a newer commit supersedes it, so it never fights the user's next pick.
- Alt Tab's loop (`ACTIVATE_GEN` in its macOS actions platform module) is the reference.
- Verify with heterogeneous sources/targets, including an app that re-asserts frontmost, and require the target to remain frontmost after picker teardown.

## Reading the TRUE frontmost window (telemetry / verification)

To check whether activation actually worked, read the user-perceived frontmost window from CoreGraphics, not `NSWorkspace.frontmostApplication` alone (that's app-level and async-settling):

- Enumerate `CGWindowListCopyWindowInfo(onScreenOnly | excludeDesktopElements, ...)`. The list is front-to-back.
- The **first window with `kCGWindowLayer == 0`** is the frontmost *normal* window. Popups/ghosts sit at `NSPopUpMenuWindowLevel` (layer != 0) and are correctly skipped.
- `kCGWindowOwnerPID`, `kCGWindowNumber`, `kCGWindowOwnerName`, `kCGWindowLayer` need **no** Screen Recording grant. Only `kCGWindowName` (the title) does.

This is callable from any thread (no `MainThreadMarker`), so it works from a background-thread deferred check.

## Accessory-app + key-ghost pitfall

An `Accessory` (`LSUIElement`) app that shows a key popup it never `orderOut`s / `resignKey`s does **not cleanly yield activation**: it stays the active app holding key. The authoritative SkyLight call sidesteps this. But if you are stuck on the public API, `orderOut` / resign your popup *before* activating the target so the WindowServer can hand off. Dropping the `orderOut` on dismiss in favour of an alpha=0 keep-alive ghost once left the app holding key.

## Click-gesture pitfall (focus-related)

Native gestures fire **before** your app reacts, e.g. Option+Click on the Dock = "hide others". A click-to-dismiss popup **cannot** intercept them. To prevent a stray modifier-click from triggering an OS gesture while your picker is up, lay a **full-monitor backdrop overlay that swallows mouse-down** (`stop_propagation`); clicks that miss your panel dismiss the picker instead of reaching the OS.

## Modifier-event pitfall (hold-to-switch)

`on_modifiers_changed` can be **silently dropped while your window is not yet `keyWindow`** (notably right after window reuse). For reliable alt/modifier-**release** detection, poll `CGEventSourceFlagsState(.combinedSessionState)` on a short timer as a ground-truth fallback; don't trust the event alone.

## Cross-platform contrast

Linux has no equivalent reliability problem: send an EWMH `_NET_ACTIVE_WINDOW` client message to the root window and the **window manager** performs the activation atomically. There is no userspace "activate" race because the WM owns focus policy. macOS has no public equivalent, hence SkyLight.

## Reproduce / verify a focus bug (method)

A focus bug is "sometimes" by nature. Make it deterministic:

1. Instrument the activation with `qol_runtime::probe!` events (see `qol-project:qol-arch-code`, "Output: log, trace, command output") that record the CG-frontmost window (pid + window id) at three checkpoints: **BEFORE**, **AFTER-SYNC** (same tick), **AFTER-250ms** (background thread). Never stderr: the daemon is supervised by qol-tray, which owns its streams.
2. Drive real switches, then **isolate clean reads**: discard any commit whose 250ms read overlaps the next commit (timestamp filter); fast spamming pollutes deferred reads.
3. Classify each clean commit: `app_match=false` → Mode A; `app_match=true, win_match=false` → Mode B; capture `ax_found` and the activate return to refute alternative theories (e.g. an AX-timeout hypothesis dies the moment `ax_found=true` on every failure).
4. Verify the fix by the same probe: every clean commit must reach the requested app/window and remain there after teardown, including against a known focus-fighter.

## See also

- `gpui-conventions` → "Eagerly stealing OS window focus" (focusing your *own* popup: `window.focus` + `window.activate_window`), "Blur fires immediately on PopUp windows".
- `qol-plugin-alt-tab:qol-plugin-alt-tab` → ghost-popup placement, AX stall/cache/parallel, daemon-backed picker.
- `qol-project:qol-plugin-gpui-surfaces` → focus priority, when two of our own popups re-assert focus against each other.
