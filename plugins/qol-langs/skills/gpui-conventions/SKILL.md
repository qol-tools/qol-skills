---
name: gpui-conventions
description: Use when writing gpui UI code in this workspace. Verified workspace patterns and gotchas for the GPUI dependencies selected by Cargo, built through hands-on exploration, NOT a generic gpui reference. Covers views, input, lists, focus, window management, testing, and source-checking version-sensitive behavior.
---

# GPUI Knowledge Base

Workspace patterns and gotchas for the GPUI selected by Cargo, built through
hands-on exploration. For the generic API, read the selected gpui source and
its docs. Two workspace owners come first:

- Windows open through the `qol-gpui` kit (`Surface`, the ghost layer, toasts),
  never through `cx.open_window` or `Bounds::centered(None, ..)` in a plugin:
  `qol-project:qol-plugin-gpui-surfaces`, enforced by qol-arch-code's
  active-monitor guard.
- Every colour, size, spacing, text style, hover and shadow comes from the kit
  and the theme, never `rgb(0x..)`, rem helpers such as `.gap_2()` or
  `.text_size`: `qol-project:qol-gpui-theme`, enforced by the design guard.

## Resources

- [gpui.rs](https://www.gpui.rs/) - Official site
- [docs.rs/gpui](https://docs.rs/gpui) - API docs
- [Zed gpui crate](https://github.com/zed-industries/zed/tree/main/crates/gpui) - upstream source
- The workspace builds a patched copy: `[patch]` in the root `Cargo.toml` names it, and that copy is what to source-check.

## Project Setup

Copy the GPUI dependency declarations from the nearest maintained workspace
consumer, preferably `libs/gpui/Cargo.toml`. `Cargo.toml` and `Cargo.lock`
own the selected versions; do not pin a second copy in this skill. The Linux
system packages GPUI needs are the ones CI installs in
`.github/actions/rust-setup/action.yml`.

## Lists, focus and resizing

- Lists are gpui-native: a `div().id(..).overflow_y_scroll()` container with
  view-owned rows and selection. Keep the keyboard selection in view with
  `qol_gpui::scroll_list::SelectionScroll`; the scroll cue and bar are
  `kit.scroll_cue` (`qol-project:qol-gpui-theme`, component register).
  Keyboard navigation is an `on_key_down` handler on the focused view.
- Scrolling moves the content with the fingers and never moves the
  selection; the arrow keys move the selection and the view follows. Build a
  list with `SelectionScroll::scroller(id, frame, list, rows, ground)`: it
  renders every row as a child of a tracked `overflow_y_scroll` list inside
  `frame` and adds the scroll cue, so gpui scrolls by the pixel. A key that
  moves the selection calls `SelectionScroll::reveal(index)`; a new list
  calls `rewind()`. A settings page passes `settings_list()` as the frame and
  `settings_rows()` as the list. Never turn a `ScrollWheelEvent` into row or
  selection steps (`wheel_rows`, `wheel_by`, `scroll_by`, a rounded or
  sign-tested delta): a trackpad sends deltas smaller than a row, so the list
  sits still, then the selection jumps and the page snaps.
- `qac` rule `wheel-steps` (`plugins/qol-project/bin/wheel-steps.cjs`, run by
  the design guard) denies that outside `libs/gpui/src/scroll_list.rs`. It
  follows the delta through locals, through helpers in the same file and in
  other files of the same crate, and through `cx.listener(Self::name)`. A
  wheel that changes a stepped value (zoom, resize, the next picture, the
  launcher flow trail's focus) accumulates notches with
  `scroll_list::accumulate_steps` and is listed with its reason in `CONTROLS`
  in that file. Residuals: helpers in another crate, a delta stored in a field
  and read on a later frame, and calls deeper than four levels are not
  followed. The launcher results stage still windows by whole rows and is
  reported until it moves to a virtualized native scroller.
- A view that takes focus owns its `FocusHandle`, implements `Focusable`, and
  calls `.track_focus(&self.focus_handle)` on its root element (Low-Level
  Patterns below).
- A panel resizes itself only through the surface kit, never a bare
  `window.resize`: `qol-project:qol-plugin-gpui-surfaces`, the paragraph on
  sizes the panel did not ask for.

## State Updates

Use `cx.notify()` to trigger a re-render of the current view.
When updating another `Entity`'s state, use `.update()` and notify inside it:

```rust
self.results.update(cx, |results, cx| {
    results.items = new_items;
    cx.notify();
});
```

## Testing

Enable GPUI's `test-support` feature at the version the workspace selects;
`Cargo.toml` and `Cargo.lock` own versions. Builds and tests run in CI
(`qol-workflow:qol-monorepo-rules`, "CI builds and tests").

Test shape (property tests first, tables for exact outputs, no smoke tests) is
`qol-tray:qol-apps-testing`. Keep GPUI logic testable without GPUI: filters,
navigation state and height caps are pure functions with property tests.

### Headless UI Testing (Minimal)

Use `#[gpui::test]` only for testing actual gpui integration (focus, blur, keystrokes). Keep these minimal as they're
expensive.

```rust
#[gpui::test]
fn test_blur_callback_fires(cx: &mut TestAppContext) {
    let blur_fired = Rc::new(RefCell::new(false));
    let flag = blur_fired.clone();

    let window_handle = cx.update(|cx| {
        cx.open_window(WindowOptions::default(), |window, cx| {
            let view = cx.new(|cx| BlurTestView::new(cx, flag));
            window.focus(&view.focus_handle(cx));
            view
        }).unwrap()
    });

    let mut cx = VisualTestContext::from_window(window_handle.into(), cx);
    cx.update(|window, _| { window.blur(); });

    assert!(*blur_fired.borrow());
}

#[gpui::test]
fn test_keystrokes_captured(cx: &mut TestAppContext) {
    // ... setup ...
    cx.simulate_keystrokes("a b c up down enter escape");
    assert_eq!(captured_keys, vec!["a", "b", "c", "up", "down", "enter", "escape"]);
}
```

Test code may open windows directly; the active-monitor guard reads production
code under `src/` only.

## Shared plugin surfaces

Toasts, settings panels, and dropdowns for qol plugins come from the shared
kit in `libs/gpui` - do not hand-roll windows per plugin. Normal
contract-driven settings actions are hosted by qol-tray through one retained
`SettingsWindowHost`; plugin-owned GPUI applications are for custom surfaces
and explicit fallbacks. Ownership, routing, and verification live in
`qol-project:qol-plugin-gpui-surfaces`.

Use the shared `qol_gpui::Busy` (`Busy::ring`, or `Busy::new` with a label)
rather than depending directly on the spinner or animation surface of the
selected GPUI version. Never draw plugin-local spinners or drive them with view-owned timers and frame state.
This keeps plugin code independent of dependency churn, host assets, and
rendering backends. Source-check the selected crate before changing the shared
wrapper.

Text input is `qol_gpui::text_edit::{TextField, TextFieldElement}`. One field
owns cursor, anchor, motion, delete and paste; the element renders the caret,
selection, placeholder and horizontal window, shows the text pointer and reads the
mouse: `.render(on_press, shell)`, where `on_press` gives its `&TextPress` to
`TextField::press_text`, which places the cursor and selects. Editable settings fields compose
`SettingsTextField::live` so the chrome stays in the shared component.
Never write a second cursor or selection model in a plugin.

## Ghost popup architecture (per-monitor, never cross-monitor move)

The alt-tab picker and the launcher each keep a hidden "ghost" window warm so the
next show is instant. The active-monitor decision is owned by `qol_gpui::monitor`:
one cache and three named precedence policies (active-first, focus-first,
cached-first). Plugins hold zero monitor state and must not re-derive it; name
the policy you want at the call site.

The hard rule: a warm ghost is **one pre-placed hidden window per monitor**, and
following the active monitor is a **visibility choice** (show the target, hide
the rest), **never a geometry move**. Both plugins go through the shared `ghost`
layer (`reconcile`, `reconcile_active`, `show_ghost_window`, `dismiss_to_ghost`)
so the mechanism is identical.

Topology changes invalidate the set. On `RuntimeEvent::MonitorsChanged`
(resolution change, monitor added/removed) the shared `ghost::rebuild_on_topology`
flushes the cached active monitor (`refresh_active_monitor_from_state`), destroys
the plugin's hidden ghost set (`ActiveWindows::destroy_all`), and invokes the
plugin's boot pre-create. The ordering lives in the lib; plugins pass only their
visibility bool and pre-create closure. Keys are geometry (`MonitorKey`), so any
geometry change is a new key, and stale ghosts the OS displaced during
reconfiguration must never be shown again. Rebuilds are skipped while the popup
is visible (the next `MonitorsChanged` or a fresh-key show self-heals).

`MonitorsChanged` needs its **own** event-router subscription. The router
coalesces a burst to the latest event, and the server batches
`ActiveMonitorChanged` after `MonitorsChanged` in the same tick, so sharing one
subscription would swallow the rebuild.

### Why, not preference

Chasing a single window across monitors with an X11 `ConfigureWindow`
(move/resize) on a WM-managed `_NET_WM_WINDOW_TYPE_DOCK` window is unreliable.
Muffin (Cinnamon) intermittently drops the cross-monitor move: the X server acks
`ok=true` but the window does not move. Because repositioning is event-driven with
no reconciliation, a dropped move is never corrected until the next
`ActiveMonitorChanged`, so the ghost freezes on the wrong monitor for seconds.
Same-monitor map/opacity show-hide has nothing for the WM to drop. Retrying the
move only raises the odds one attempt lands; it does not make placement
deterministic.

Do not reintroduce a cross-monitor move path (for example a single shared window
with `reuse_picker_across_targets`).

Related gotcha: a ghost created `is_movable: false` makes Muffin refuse **all**
moves of it, a separate total-failure mode. Keep ghost windows `is_movable: true`.

### Verifying popup / ghost window behavior

Popup hide/show/configure drive live X11 / `NSWindow` state, so do NOT verify them
by creating windows on the running session. A test that calls
`configure_popup_window` (makes a window an always-on-top dock) or
`show_window_by_title` (forces activation via `_NET_ACTIVE_WINDOW`) wedges a live
Cinnamon/Muffin session (work-area struts, focus, panel layer) until
`cinnamon --replace`. There is no safe live-session integration test for these
paths, and a previous one had to be removed after it broke a running desktop.

Verify these paths through the runtime tracer (`qol trace`) instead: it reads the
real `_NET_WM_WINDOW_OPACITY`, map state, and ghost role of every popup window
without mutating session state. Pure geometry (placement, monitor math) stays in
ordinary unit tests like `libs/gpui/tests/placement.rs`.

## Gotchas (learned the hard way)

### `gpui::*` glob hijacks `#[test]`

`use gpui::*` exports a `test` attribute macro. A `#[cfg(test)] mod tests`
doing `use super::*` inherits it and every `#[test]` explodes with
"recursion limit reached while expanding `#[test]`". Import test-module
items explicitly instead of `use super::*`.

### Re-entrant `WindowHandle::update` fails silently

Calling `handle.update(cx, |_, window, _| window.remove_window())` from
inside that window's own event dispatch (e.g. an `on_key_down` listener)
hits gpui's re-entrancy guard and returns an `Err` that is easy to drop.
Defer the close: `cx.defer(move |cx| { let _ = handle.update(...); })`.
`SurfaceDismisser` in qol-gpui already does this.

### Overlays: `deferred(anchored().child(...))`

An absolutely-positioned child paints in tree order, so later siblings
draw over it. Wrap popover-like overlays (dropdowns, menus) in
`deferred(anchored() ...)` - deferred paints after everything else and
anchored keeps it inside the window (`snap_to_window_with_margin`).

### The WM owns Normal-window placement on X11

Muffin ignores requested origins for `WindowKind::Normal` windows and
places them itself; moving after map produces a visible jump. Either use
per-monitor pre-created ghosts (launcher/alt-tab) or use qol-gpui `Surface`,
which draws the real root and asserts the origin behind a native visibility
gate. Never gate reveal by omitting the root from a transparent mapped window:
the compositor exposes whatever is underneath as false first-frame content.
Treat `WindowOptions::show` as a non-portable visibility hint. The shared Linux
path must synchronously map the native window with zero opacity and input
passthrough before yielding to the event loop.

Do not treat an `on_next_frame` callback or `refresh()` request as proof that
new content was presented. On X11, `Window::resize` only sends
`ConfigureWindow`; GPUI updates the renderer's drawable size later when it
processes `ConfigureNotify`. A retained window can therefore report a root
render and frame callback for the old drawable while Muffin keeps showing a
transparent texture. Moving the window repairs this by triggering the missing
configure path.

The shared Linux reveal path must observe a new GPUI bounds epoch, require the
observed and rendered viewport to match the target size, render the root at
that bounds epoch, and observe an `on_next_frame` marker covering that render
before restoring native opacity. Keep requesting frames while waiting for
those states; keep the wait bounded and fail closed. A post-reveal repaint is
useful but is not readiness evidence. The `SURFACE_REVEAL` evidence that
proves a reveal, and where to run it, is `qol-project:qol-plugin-gpui-surfaces`,
"Verifying". Whenever the selected GPUI revision changes, source-check its X11
`ConfigureNotify` path and repeat that verification before trusting reveal
behavior.

### Multi-monitor is broken on Linux

gpui reports one merged virtual screen for several monitors. Never read gpui's
displays for placement: take the monitor from `qol_gpui::monitor`
(`MonitorTracker`), as the active-monitor invariant in
`qol-project:qol-plugin-gpui-surfaces` says.

### Blur fires immediately on PopUp windows

`cx.on_blur` triggers the instant a PopUp opens. Add a delay guard (e.g. skip blur events within 100ms of window
creation) before subscribing.

### Set full window size at creation

Don't create a tiny window and resize in `render()`: you get a glitched square. Set the final size in
`WindowOptions::window_bounds` upfront.

### `Pixels` and `DisplayId` fields are private

Can't access `.0` on these types. Use `{:?}` Debug formatting or accessor methods like `.to_f64()`.

### `Context<Self>` has `.quit()` directly

No need for `cx.app_mut()`. Call `cx.quit()` from any view context.

### Event handlers: use method references

`cx.listener(Self::handle_key)` is cleaner than inline closures, and the method gets `&mut self` automatically.

### `on_click` or `overflow_y_scroll` not found on Div

If you get a compiler error that `.on_click()` or `.overflow_y_scroll()` doesn't exist on `div()`, it is because they require the element to preserve state (i.e. implement `StatefulInteractiveElement`). You MUST give the div an element ID first via `.id("some-id")` to unlock these methods.

### `.hover()` closure argument is a `StyleRefinement`

The `.hover(|h| ...)` closure on elements does not pass a `Div`, it passes a blank `StyleRefinement`. You cannot use builder methods like `.bg()`. You must modify the properties directly:
```rust
.hover(|mut h| {
    h.background = Some(rgb(0x1e2640).into());
    h
})
```

### Eagerly stealing OS window focus

If you launch a popup window and it doesn't immediately receive input (you have to click it first), ensure you are calling BOTH `window.focus(handle)` AND `window.activate_window()` when opening it. `activate_window` tells the GPUI platform layer to physically raise and steal focus from the compositor.

This is about your OWN window. To bring ANOTHER app's window or app to the front (an alt-tab pick, a reveal, a restore), `window.activate_window()` does not apply: request it from `qol_windowing::foreground`, on every OS (the `macos-window-activation` skill). A popup's own focus stays in gpui, with two calls into that owner: `front_self()` to front our own process on macOS, and `hand_front_back(pid, ..)` when a popup closes without a pick and gives the front back to the app it took it from.

### Shared image / atlas refcount lifecycle (Metal backend)

`MetalAtlas::remove` **double-decrements** a texture's refcount if called twice for the same `ImageId`. Every cache that holds an `Arc<RenderImage>` must route inserts/removals through ONE registry that guarantees `App::drop_image` runs exactly once per `ImageId` on last release. Two rules fall out:

- A view that owns `Arc<RenderImage>`s must **drain them back to the registry in `Context::on_release`**, or refcounts stay inflated and `drop_image` never fires for successor windows. The dying window's GPU atlas is GC'd by the platform regardless, so passing `window = None` to the release path during teardown is correct.
- During a `WindowHandle::update` lease the leased window is **`None` in `App::windows`**. Any `&mut App` op that walks platform windows (e.g. `drop_image`) must run with the right context: pass `None` at the App level (no window leased), `Some(window)` inside `handle.update`.

### `window_bounds()` can report a stale tiny size during warmup

Beyond "set full size at creation": a pre-created / ghost window can have `window.window_bounds()` return a stale tiny size (e.g. 720x321) during the warmup render *before* a programmatic resize lands. Never feed `window_bounds()` into layout math on the first frames; use your intended size, not the reported one.

### Blocking work must not occupy GPUI executor workers

Treat GPUI's background executor as bounded. Never park its workers on `std::sync::mpsc::Receiver::recv` or slow runtime I/O: one blocked query can starve a socket activation for seconds. Bridge resident blocking receivers from a dedicated idle-blocking thread into an async channel, and load live option/query data after the first frame. Keep first-frame construction limited to cached, contract, and local state. Source-check the selected executor implementation before relying on capacity or scheduling details.

### Backing scale drifts across monitors

GPUI caches a window's backing scale factor. When the window moves to a monitor with a different DPI the cache drifts (blurry / mis-scaled render). Query the real `NSWindow.backingScaleFactor` and re-sync when a reposition crosses monitors.

### Fraction heights on absolutely-positioned elements resolve to zero

`.h(fraction(0.20))` (or any percentage height) on an `absolute` div inside a
`relative().size_full()` parent lays out at height 0 in this GPUI revision:
the element keeps its x/width but collapses vertically (verified live: a
recording canvas inside such a band received 960x0). Percentage `top`, `left`,
and `width` resolve fine; only height fails on absolute elements. Use pixel
heights for absolute elements: compute `px(pane_height * FRACTION)` yourself.

### Canvas paths are window-space: always offset by `bounds.origin`

`window.paint_path` inserts a path at its raw coordinates. A canvas's paint
closure receives the element's `bounds`, and paths built from only
`bounds.size` land at the window's top-left (under the title bar / other UI),
invisible. The workspace convention is to build every point in window
coordinates by adding `bounds.origin` (qol-shot `display_point`,
qol-gpui gamepad `at(bounds, x, y)`). Do local math against
`bounds.size`, then add `bounds.origin` to the final geometry before building
the `Path`.

## Low-Level Patterns (verified)

### Borderless Popup Window

Popup window options and native chrome belong to the kit (`qol_gpui::popup_window`,
`SurfaceKind`); a plugin never builds them. A `WindowKind::PopUp` cannot take
keys on Linux, which is why interactive surfaces are `Normal` there
(`qol-project:qol-plugin-gpui-surfaces`, invariants).

### Focusable Trait

Views that need focus must implement `Focusable`:

```rust
impl Focusable for MyView {
    fn focus_handle(&self, _cx: &App) -> FocusHandle {
        self.focus_handle.clone()
    }
}
```

### Manual Focus

```rust
window.focus(&view.focus_handle(cx));  // 1 arg only
```

### Key Handling on Elements

```rust
div()
    .id("my-element")
    .track_focus(&self.focus_handle)
    .on_key_down(cx.listener(|this, event: &KeyDownEvent, _window, cx| {
        match event.keystroke.key.as_str() {
            "backspace" => { this.query.pop(); cx.notify(); }
            "a" => { this.query.push('a'); cx.notify(); }
            _ => {}
        }
    }))
```
