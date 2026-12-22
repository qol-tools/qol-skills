---
name: qol-shot
description: Use when working on the qol-shot screenshot and screen-recording plugin, including capture lifecycle, native overlays, retained GPUI surfaces, output, clipboard, config, and platform adapters.
---

# qol-shot

qol-shot coordinates capture/recording behavior while platform adapters own native selection, display, conversion, clipboard, and overlay details. Exact actions, daemon metadata, platform availability, and tools come from the checked-out manifest/source.

## Contract sources

Contract files follow `qol-project:qol-shared-libs`, section "Plugin contract ownership". `Cargo.toml` and the build script own native and tool dependencies, and plugin tests and `qol check` own validation.

Never keep a second action/platform/tool inventory in this skill.

## Source ownership

| Path | Responsibility |
|---|---|
| `src/main.rs`, `src/lib.rs`, `src/cli.rs` | Thin process and command boundary. |
| `src/app/` | Daemon/action orchestration. |
| `src/capture/` | Platform-neutral capture lifecycle, geometry, output, recording/screenshot operations, frozen-frame flow, and completion. |
| `src/config/` | Contract-backed capture settings. |
| `src/platform/` | Target-selected native capture, display, clipboard, selector, conversion, and system integration. |
| `src/platform/macos_swift/` | Swift implementation compiled as part of the macOS adapter. |
| `src/ui/` | GPUI selector, preview, editor, pinned image, capture-status adapter, settings fallback, and shortcuts. Shared transient-surface rendering lives in `qol-gpui`. |

Keep OS implementation files under `platform/<os>/`; keep cross-platform capture policy in `capture/` and UI behavior in `ui/`.

## Capture lifecycle invariants

- Screenshot and recording actions are idempotent and serialize ownership of native capture resources.
- The screenshot thumbnail is the primary post-selection response. Carry only bounded thumbnail pixels into GPUI, then release full-resolution crop/encoding from the preview-presented event; preview failure releases it immediately. Saved/status feedback remains asynchronous, while failures may replace the preview path with shared status UI.
- Preview copy and copy-path actions are gated on the saved PNG, so the full-resolution encode latency is user-visible copy latency. Keep the PNG codec dependency chain in the workspace dev profile's `opt-level = 2` list, which `tests/dev_profile_codecs.rs` checks; an unoptimized codec makes dev-build copies land hundreds of milliseconds late.
- The daemon record action remains a toggle during its visible countdown. A second invocation aborts the countdown before capture state, processes, or output exist, then reports cancellation through the shared capture-status surface.
- Cancellation, failure, daemon shutdown, and normal completion all remove overlays, release input grabs, and restore desktop state.
- Selection geometry is converted through explicit coordinate spaces; never mix logical, physical, desktop, and display-local coordinates implicitly.
- Actions that capture the active monitor skip region selection but not the lifecycle above. The monitor is qol's (`MonitorTracker` or the runtime state through `active_first_monitor`), never the selector's or a window's own display. Each platform adapter converts it into the space its own selector reports for a full-monitor target, so the same pixels come out whether the user picked the monitor or the action did; the capture layer never converts. They share the recording state and the screenshot flow of the region actions: the daemon drops a queued duplicate of any action that starts a screenshot, a recording is stopped by either recording action, and the countdown stays so its toast is out of the video.
- Output paths are validated and created atomically; clipboard/toast failures do not corrupt a successful capture.
- Recording state, the recording log and the capture lock live in the plugin's runtime dir (`platform::runtime_dir`, `qol_config::runtime_dir()/shot`), created owner-only and refused when another user owns it (`platform::ensure_runtime_dir`); the log and lock open with `O_NOFOLLOW` and mode 0600, and a symlinked or foreign-owned state file is ignored. When there is no qol data dir, so `qol_config::runtime_dir()` returns `None`, `platform::runtime_dir` falls back to `<temp dir>/qol-shot` with the same checks: `qol_fs::create_private_dir` refuses a symlink or non-directory at that path and makes it owner-only, and `ensure_runtime_dir` refuses it when the effective user does not own it (on Windows that owner check always passes). Apart from that owner-checked fallback, nothing of the recording lifecycle goes under a shared temp dir.
- External process arguments are structured and validated, never shell-concatenated.
- Missing permissions, capture APIs, codecs, or tools produce actionable errors.

## Incident flows and self-heal

`src/capture/flow.rs` owns the `qol_log::incident` flows that catch a frozen daemon in prod builds (see "Incidents" in `qol-arch-code`).

- The `screenshot` and `recording` flows start once the frozen frame is captured. A selection expects `selector-drawn` within `SELECTOR_BUDGET`, which the region selector marks on its first draw of the new generation. A presented screenshot preview expects `preview-drawn` within `PREVIEW_BUDGET` of `present`, after the capture is done. `area-chosen` and `file-saved` are reached but never budgeted, so a slow capture, encode or disk is never a miss.
- The `ui-thread` flow beats every `BEAT_INTERVAL` from a gpui task and misses after `BEAT_BUDGET` without a beat.
- The same task raises the `render` incident, step `frame-shown`, with the restart heal when `gpui::unpresented_frames()` grew since the last beat, at most once per `RENDER_RAISE_EVERY`. The renderer rebuilds a swapchain that went out of date and counts a frame only after a second rebuild failed too (`qol_frame_pacing::SurfaceRebuild`), so the count stays at zero while windows draw. `selector-drawn` and `preview-drawn` mean gpui drew the frame, not that it reached the screen: a selector that is mapped but blank misses neither, and this incident is what reports it.
- A miss writes an incident and heals by restarting the daemon, with the cooldown and exit code `qol-project:qol-arch-code` sets ("Incidents: prod evidence and self-heal"). Before it exits, the heal waits up to `SAVE_GRACE` for a screenshot whose area was chosen to save, and stops and finalizes an active recording through `stop_recording_for_daemon_exit`.
- A new path that cancels or fails a capture calls `cancel()` on its flow, or the watchdog reports a miss for a flow that ended on purpose.

## GPUI surface rules

Preview, editor, pinned, and selector surfaces share the qol-gpui surface boundary.
The frame around a selection is `qol_gpui::selection_frame`, which the settings monitor frame draws too, so its look changes there and never in qol-shot.
Preview, editor, and pinned actions are `Kit::action_circle` rows; the editor chrome
is `Kit::heading`, `Kit::segmented_group` with `Kit::segment`, and `Kit::hint_bar`,
never a local button, header, or hint recipe. The preview and the pin keep one key
table (`c` copy, `p` copy path, `o` open folder, Esc closes), and the editor keeps
the same letters for the actions it shares.
Every window that shows a capture (preview, pin, a pin made from the editor) is
placed by `capture_window_token(tracker, size, area)`, which leans it from the
cursor toward the captured area and flips it only at a monitor edge. The area
travels with the preview, the pin and the editor; a new capture window takes the
area and calls it, and never places itself.
Only the editor is user-resizable: it remembers its size under the `qol-shot-editor`
window key, its minimum is the action row width by the chrome plus a 160 px image,
and the screenshot is refitted to the live viewport each render while strokes stay
in normalized image space.

### Editor commands, tools and sizes

- `EDITOR_KEYS` (`src/ui/editor/keys/`) is the one table of the editor's commands on `qol_gpui::keymap`: a row holds the id, action, default keys, hint and the mode it is live in. Key dispatch, the key bar and rebinding all read it, so a new command is a row, never a key match in the view.
- `EditorCommand::enabled(mode)` is the one rule for whether a command may run. Keys, hints, buttons and the size slider ask it, so a hint never shows a command its button has disabled.
- Every rebindable row has an `editor_keys.<id>` string list in `qol-config.toml`, and a test pins the two. An empty list unbinds the command, a list without a readable key keeps the defaults, and two commands on one key are logged. A mode that takes typed input answers the rows its key bar shows, never a hardcoded Enter or Escape.
- Rows that share one drawn key (left and right) both name it in `shown`, so it goes as soon as either is rebound.
- Each tool states in `falls_back_to_select` whether it returns to Select after one use: Text does, Draw does not, because a series of strokes would stall.
- Line thickness and font size are one `CompactSlider` in the header, never presets: thickness for Draw, font size for Text, and the size of the selected drawing or text, whose resize is one undo step. `src/ui/editor/size.rs` owns the ranges. An object can sit outside its range because sizes are normalized to the image, so a step goes through `SizeRange::stepped`, which never moves it the other way.
- The pen's thickness, font size and color persist through the window's view state (`SurfaceDismisser::view_state`), the owner explorer uses too. Only a color the user picked is stored; without one the pen follows the theme.
- Anything that can disable the focused button (a tool change, undo, a selection change) calls `resettle_selection` after the state changed.

Capture and recording status messages use the shared `Toast` and `ToastHost`;
qol-shot owns only stage policy, semantic tone, safety-barrier invocation, and
trace context. A retained or keepalive window must be compositor-safe,
non-focusable when hidden, absent from Alt-Tab, and never appear as an empty
black/transparent desktop window.

Warm windows come from one pool keyed by window kind plus monitor topology plus
size. An entry whose topology no longer matches the live set is dropped, never
reused; do not add a second warm-window cache beside the pool.

gpui keeps a painted `Arc<RenderImage>`'s GPU texture until `Window::drop_image`
runs or the window closes, so a warm window passes every image it lets go of
(finish, recycle, reuse, upgrade) to `ui::release_image`. Without it the
reused selector kept each screenshot's frozen full-screen frame in GPU memory
until NVENC could no longer start beside a game.

Selector viewport bounds and physical monitor bounds are distinct coordinate
spaces. Every monitor-relative transient uses the shared `qol-gpui` placement
contract with physical monitor bounds, then converts the result to window-local
coordinates when rendering inside an overlay. A spanning selector viewport is
never a monitor.

Once a drag starts, the selector draws only the dimmed backdrop and the selection frame: the guide, the capture chip and the selection label leave so nothing covers what is being selected.

A press is a region selection only when both sides of the dragged rectangle reach `MIN_SELECTION_SIDE_PX`; anything thinner is a click and captures the highlighted target, which the selector keeps highlighting while such a drag is held. Size alone decides: a click whose pointer slipped sideways once saved a 13 by 1 pixel screenshot, and a rule that read a short press as a click was rejected because the user drags regions fast on purpose, so never add a hold-time or speed rule. The `SHOT_SELECT_RELEASE` trace step records the dragged rectangle and `held_ms`; change the threshold only from cases read there.

A drag follows the global pointer from a frame callback (`Window::on_next_frame`), once per display frame, never from a timer: on a 120 Hz MacBook display a timer path moved the rectangle a fraction as often as the window presented frames, so the drag looked choppy. The timer drag poll stays for release detection and as the fallback writer, and both writers go through `SelectionState::follow_global_pointer`, which reports a move only when the pointer moved. The hover poll stops once a drag starts where a global pointer exists, because a press always ends the selection; it keeps running only where a platform has a global cancel signal. Measure a drag by how often the rectangle changes on screen, not by presented frames: gpui re-presents the last frame for a second after input.

The capture chip and the selector guide form one top-center stack. Both pass the
monitor's `qol_gpui::dead_zone` report to their placement, and the guide is
placed inside the chip's clear area, so on a notched MacBook display the chip
moves below the notch and the guide keeps its gap below the chip. A display that
reports no dead zone keeps the original positions.

Use `qol-project:qol-plugin-gpui-surfaces` and `qol-langs:gpui-conventions`; verify cold and retained reveal in the compositor-backed environment (`qol-project:qol-dev-environments`).

## Platform work

Source-check the selected adapter before proposing display-server alternatives. Add support by implementing the platform capability and cleanup semantics first, then update `plugin.toml`. Record unsupported substrate work in issues/specs, not a skill TODO section.

Linux recording prefers NVIDIA frame capture (NvFBC) piped into ffmpeg's `h264_nvenc` whenever a one-frame NVENC probe succeeds (`platform/linux/recording.rs`, `platform/linux/nvfbc/`):

- A helper process loads `libnvidia-fbc.so.1` at run time, sends gpu-screen-recorder's interoperability key because GeForce drivers refuse NvFBC without it, and writes whole frames to ffmpeg's stdin.
- Frames are NV12 (BT.709, tagged limited range): NvFBC converts while it copies each frame to system memory, which it does for BGRA anyway, so frames are far smaller and NVENC skips the RGB to YUV pass it would run on the GPU beside the game. NV12 needs a width that is a multiple of 4, so other regions stay BGRA, and a driver that refuses NV12 makes the helper reopen the capture as BGRA, not fall back to x11grab.
- A region sets the session's frame size to its capture box: with a zero frame size NvFBC scales the box up to the whole output, and ffmpeg saved files with no video. Opening the capture grabs one frame, so a size the driver will not give ends the helper before ffmpeg starts and x11grab records instead; a file with only ffmpeg's header would otherwise pass the readiness check.
- The driver refreshes the captured frame once per frame interval of the recording's frame rate (NVIDIA's own default); refreshing every millisecond copied every game frame and cost the game frames.
- ffmpeg queues at most `NVFBC_FRAME_QUEUE` raw frames, so a slow encoder pushes back on the helper instead of filling RAM, and the frame pipe is enlarged to `NVFBC_PIPE_BYTES` so a frame takes few writes.
- x11grab reads the screen in row chunks, so a fullscreen game's flip landing between chunks tears the top rows; NvFBC frames never tear.
- When NvFBC fails to start or writes no file within `HELPER_READY_TIMEOUT`, the helper is killed and x11grab with NVENC records instead. `Cinnamon.Recorder` reads every frame back inside the compositor and turns off fullscreen unredirection, which roughly halved a game's frame rate; it stays the path without a working NVENC, and libx264 x11grab is the last resort.
- The probe runs only when the NVIDIA driver's `/proc` version file exists, caches only success, and logs ffmpeg's error on failure, so a failure from a full GPU is retried on the next recording.
- A game that already uses the whole GPU still loses some frames to capture; check `nvidia-smi` without recording before blaming the capture.

Linux app-only audio (`platform/linux/app_audio/`) needs PipeWire. With System audio off and `audio.on_screen_app` or `audio.apps` set, starting a recording creates a null sink `qol_shot_apps` through `pw-cli`, links the chosen streams' output ports into it with `pw-link`, and records `qol_shot_apps.monitor` through the same pulse input; the streams keep playing to the user's output. `pw-dump` is the graph source. A keeper helper (`QOL_SHOT_APP_AUDIO_REQUEST`) relinks every `KEEP_INTERVAL`, so a closed app records silence and a reopened one is picked up again, and it removes the sink by `object.serial` once no recording process is alive or every one is a zombie; stale sinks are removed before each new one. System audio wins over both options. `audio.apps` matches `application.name`, falling back to `node.name`. The on-screen app is the window at the centre of the recorded rect: its `_NET_WM_PID` process is pinned by start time, and a stream counts only when its `application.process.id` is that pid and its `application.process.binary` is the process's exe or argv0 basename, never a child process, because pipewire-pulse reports its own pid as `pipewire.sec.pid` for every pulse client and so no kernel-attested stream pid exists. Browsers play through a child process, so they belong in `audio.apps`. A failed `pw-link` is logged and skipped, never fatal.

## Verification

The checks in `qol-project:qol-arch-code`, section "Verification matrix", and `qol check` run in CI for every target `plugin.toml` declares (`qol-workflow:qol-monorepo-rules`, section "CI builds and tests"). Capture, overlay, pin, and cleanup claims require live platform evidence from the pull request's CI build or a guest; a compile check is not runtime support.
