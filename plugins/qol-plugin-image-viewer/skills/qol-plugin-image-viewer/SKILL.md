---
name: qol-plugin-image-viewer
description: Use when working on the qol-tray Image Viewer plugin (qol-image-viewer), when a plugin or the CLI must open a picture in it, or when Explorer's picture hand-off changes. Covers the resident daemon and its view action, OpenRequest, folder stepping and album order, decode and decode-ahead, zoom, pan and wheel, keys and wheel settings, the retained window and its monitor, and the fallback to the default app. Triggers on "image viewer", "qol-image-viewer", "view action", "OpenRequest", opening a picture from Explorer, or xviewer.
---

# qol-plugin-image-viewer

Image Viewer is a resident picture window. A picture opens without a cold start because the daemon keeps one retained, framed window and replaces what it shows. It has no hotkey of its own: it always needs a picture, so callers hand it one.

## Contract sources

Contract files follow `qol-project:qol-shared-libs`, section "Plugin contract ownership". The plugin's README owns the default keys, the mouse table and the settings list; `qol-image-viewer help` and `help view` own the commands and exit codes. Never copy them here.

## Source ownership

| Path | Responsibility |
|---|---|
| `src/cli.rs` | Headless boundary: `view`, `settings`, `doctor`. `view` validates the path, builds the `OpenRequest` and sends it through `invoke_plugin_action`. |
| `src/app/` | Daemon: the request listener (`daemon.rs`) parses and re-checks every action, `mod.rs` runs the gpui loop. |
| `src/album/` | The ordered list of pictures to step through, and `images_beside` for a folder. |
| `src/config/` | Typed keys, wheel and title bar settings; `inspect` backs the doctor check. |
| `src/ui/` | The retained window (`mod.rs`), the view (`view.rs`), key and wheel dispatch (`keys.rs`, `wheel.rs`), decoded pictures and their cache (`pictures.rs`). |
| `libs/conventions/src/image_viewer/` | `VIEW_ACTION`, `OpenRequest`, `MonitorArea`: the one request shape every caller sends. |

Fit, zoom, pan, the wheel math and the checkerboard are the shared `qol_gpui::picture` module, and decoding is `qol_gpui::image::decode`; this plugin holds no copy of either (`qol-project:qol-gpui-theme` register rows "Picture area" and "Hint readout", `qol-project:qol-shared-libs` for the decode path).

## Opening a picture

- Every caller goes through the tray's action route with the `view` action and an `OpenRequest` `{path, images, monitor}`, sent by `qol_plugin_api::host_exec::invoke_plugin_action`. Nothing opens the daemon's socket directly, and `qol-image-viewer view` needs qol-tray running for the same reason.
- `OpenRequest::new` always keeps the opened path in `images`, drops entries that cannot be read as text, and trims the list around the opened picture to fit `MAX_OPEN_REQUEST_BYTES`, so a huge folder still opens: the viewer steps through the window of the folder the request carried.
- The daemon trusts nothing the sender built. It refuses a relative path, a type outside the viewable list, a path that is not a file, and a request with no path, each with a message; it filters the list to absolute viewable entries. A refusal comes back as an HTTP 4xx, which is how a caller learns the action never ran.
- Order is the sender's. `qol-image-viewer view` sends the folder in natural file-name order (case-insensitive, digit runs by value); Explorer sends the order it displays, so the viewer follows what the user sees.
- The monitor is the sender's too: Explorer reads the monitor its own window sits on with `ActiveMonitor::holding` and sends it as a `MonitorArea`; the daemon resolves it through the tracker and falls back to the tracker's snapshot monitor when none was sent.

## Explorer hand-off

Explorer owns the fallback policy, not this plugin. It opens the default app only when the call surely never ran (`InvokeError::may_have_run` is false: viewer not installed, tray absent, a 4xx refusal, a 5xx not-ready). When the outcome is unsure it does nothing more, because a second open would show the picture twice. A change to the `view` action's input or refusals changes that policy, so read Explorer's `src/ui/view/viewer.rs` with it.

## Window and pictures

- The window is one `SurfaceKind::Panel` with `retain_on_dismiss`, so closing hides it and the next `view` reuses it: `show_album` swaps the list in the live view, then `OpenedSurface::present_on(monitor)` moves it to the sender's monitor. A failed update or present falls through to creating a new window. A list that does not hold the opened path gets it appended, so the shown picture is always in the album. Size and place are remembered under one key.
- The system title bar is a creation-time property, so a changed setting closes the window and makes a new one on the next picture. Every other setting reaches an open window through the `reload` action.
- Each `view` decodes afresh and a failed decode is forgotten when the user steps back to it, because a file can change or be fixed between opens. Only the shown picture and the one on each side are kept (`Pictures::keep_only`), and the neighbours start decoding only once the shown picture is ready, so the first paint never waits on them; anything else is released through `qol_gpui::image_registry`, which every `Arc<RenderImage>` must pass through.
- A picture wider or taller than `MAX_DECODE_EDGE` is decoded at a reduced size, but zoom, the readout and pan all use the source size, never the decoded one. A mix-up shows as a wrong percentage on a huge picture.
- A broken picture shows its message in the picture area and stepping keeps working; the viewer never closes on a decode error.

## Keys and wheel

- Keys are strings the kit parses (`qol_gpui::Key::parse`) and matches against the keystroke (`Key::matches`); an unreadable name does nothing and `doctor` lists it. `+` is spelled `Plus`.
- The hint bar names the first key of each command and holds keys only. A wheel binding is never drawn there; the README and the settings page describe it.
- Each of three wheels (plain, Ctrl or Cmd, Shift) takes one of scroll, scroll sideways, zoom at the pointer, step, or nothing. Alt, or Ctrl and Shift together, does nothing. A scroll over a picture that fits the window does nothing, and stepping returns to fit.

## Adding behavior

- A new key or wheel action is a settings field in `qol-config.toml`, a `ViewerConfig` entry and a dispatch arm; the hint bar and README follow the setting, not the other way round.
- Picture math (fit, zoom stops, pan clamp, wheel notches) goes in `libs/gpui/src/picture/`, where its tests live, and qol-shot shares it. Never write fit math in this plugin.
- Anything that names an image type goes through `VIEWABLE_EXTENSIONS` and `is_viewable`; the CLI, the daemon, the album and Explorer all read that one list.
