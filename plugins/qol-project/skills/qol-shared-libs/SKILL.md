---
name: qol-shared-libs
description: Use when adding functionality, dependencies, native UI, runtime contracts, or platform-specific code to any qol plugin. Requires source-driven discovery of existing shared capability owners before adding plugin-local code.
---

# Shared library check

Before adding a capability to a plugin, prove whether the workspace already owns it and decide whether the new behavior is plugin-specific or reusable.

## Discover the maintained library set

The workspace `Cargo.toml` and `cargo metadata --no-deps` own Rust membership. Directories under `libs/` are candidates, not proof that a crate is active. JavaScript/shared-asset libraries are owned by their import graph and package metadata.

For the requested capability:

1. Search `libs/` and plugin consumers by behavior/type/function names.
2. Read candidate crate roots and public re-exports, not a prose module list.
3. Inspect `cargo metadata` plus consumer manifests to understand the dependency graph.
4. Read tests/examples to verify semantics rather than inferring them from a crate name.
5. Extend an existing owner when its abstraction and lifecycle match; do not create a near-duplicate helper.

Useful discovery commands:

```bash
cargo metadata --no-deps --format-version 1
find libs -maxdepth 2 -name Cargo.toml -print
rg -n '<capability|type|function>' libs plugins
```

## Placement decision

Put code in an existing shared library when it extends that library's established capability contract and does not introduce plugin-specific policy.

Create or expand a shared capability when independent consumers need the same semantics, lifecycle, error model, and platform behavior. Similar-looking call sites are insufficient; normalize the actual contract first.

Keep code plugin-local when it expresses one plugin's domain policy, transport protocol, UI composition, or lifecycle. A dependency used by one plugin also remains in that plugin unless the capability boundary itself belongs in shared code.

Bringing a window or app that is not ours to the front has one owner, `qol_windowing::foreground`: a plugin requests it and never types an activation call, and qac's `window foreground` owner entries refuse the tokens outside it (`qol-langs:macos-window-activation`, which also covers Linux and Windows). Opening and revealing files goes through `qol_apps::desktop_integration`, whose reveal asks that owner to follow the file manager to the front.

Observing the user's input presses has one owner, `qol_platform::presses` (`libs/platform/src/presses/`): one listen-only observer per process, started on first use, that reads pointer-button and key presses from the live event stream with their event times. `watch_presses()` returns a `PressSubscription` and a `Receiver<PressEvent>` (`press`, `at` as an `Instant`, and `escape`); dropping the subscription stops the events, and a refusal (`Unobservable`: no display, a Wayland session, an unsupported system, a failed start) disconnects every receiver. `InputMark::now()` then `presses()` answers when the user last pressed since the mark, and says it cannot (`PressClockUnreadable`) when the observer was not live for the whole span; `Presses::key` is that error on its own when the observer hears pointer presses but not keys. Its strategies are a listen-only `CGEventTap` at the session on macOS (keys only once listen or Accessibility access is granted, so it never prompts), XI 2.1+ raw button and key presses on X11 (2.1 and later deliver them even while another client grabs the device), and the shared low-level hooks of `qol_platform::native::hooks` on Windows, re-armed when Windows drops them. A plugin never taps, hooks or monitors presses itself: hit-test what it needs on its own thread, as the launcher's click-away does (`src/ui/click_away/`), and qac's `input presses` owner entry refuses the hand-rolled spellings. Tools that swallow or rewrite input (keyremap, the hotkey capture) are not observers and keep their own taps and hooks under `allow` rows. The lesson behind it, a polled idle clock that misses a fresh click, is in `qol-langs:macos-window-activation`, "Reading presses".

Where the cursor is has one owner on Linux X11, `qol_platform::native::cursor`. Input can give each mouse its own cursor, and X11's plain query then answers only for the main one, so a window placed by a hand read opens at the wrong mouse. `CursorInUse::on(&conn)` once, then `read(..)` and `warp(..)`, follow the cursor the user is using; `Pointer::of(..)` names the pointer a press came from. Input draws the added cursors and dots as windows, so a screen grab holds `qol_platform::native::drawn_cursors::ScreenPicture` while it reads, as qol-shot's `preview::grab_bgra` does. qac's `cursor position` and `screen picture` owner entries refuse the raw calls elsewhere. Residual: Cinnamon places its own new windows by the main cursor.

Focus hand-offs between windows (give focus back, pursue a window until it is in front) are focus machines in `qol_windowing::focus`, performed by each backend's `FocusOps`; `qol-desktop-sim` is the test-only desktop that runs them under every order of events (`qol-tray:qol-apps-testing`, desktop-sim.md). A new hand-off is a new machine there, not X11 calls in a plugin: qac's `focus requests` owner rule refuses `set_input_focus` outside a `FocusOps::perform`.

If no owner exists, name the capability and its expected consumers before creating a crate. Follow `standards-evolution` when the placement rule changes workspace policy.

## Dependency rules

- Add a crate to the narrowest owning manifest.
- Scope platform-only dependencies under target-specific Cargo tables.
- Reuse workspace dependency declarations when the root manifest owns a shared version.
- Do not add a dependency merely because another plugin happens to use it; confirm the same purpose and boundary.
- Keep plugins independent: a plugin must not depend on or query another plugin for reusable domain facts or operations. Put the neutral capability contract in `libs/`, make each plugin consume it directly, and keep each plugin's selection, lifecycle, presentation, and product policy local.
- Remove unused dependencies rather than preserving future intent in prose.

Crates depend inward only. A crate under `libs/` path-depends on `libs/` and `vendor/`, never on `plugins/`, `apps/` or `tools/`; a plugin never depends on another plugin, on `apps/` or on `tools/`, in any dependency table (`[dependencies]`, `[build-dependencies]`, `[dev-dependencies]`, and their `[target.*]` forms). A plugin's own sub-crates may depend on that plugin. `bin/crate-direction.cjs`, run by the qol-arch-cicd hook on every `Cargo.toml`, resolves each path and `workspace = true` dependency through the root `[workspace.dependencies]` and denies an outward one. It is a rule about the code as it stands, so `qac lint` holds it on every manifest. Residual: the tray and the tools may depend on anything, and a plugin reaching another plugin at runtime (its socket, its CLI) is not a dependency the manifest shows.

Shared libraries and consumers land atomically in the monorepo. Do not invent a publish/push sequence for workspace path dependencies.

`qol-terminal-sessions` owns backend-neutral live terminal identity, discovery, screen reading, focus, text input, and extensible CLI-session interpretation. Interpretation must have a generic fallback and registered tool-specific enrichers so consumers do not branch independently on Codex, Claude, or future CLI tools. When a tool exposes a stable metadata event source, its strategy must also expose changes through a shared subscription; consumers must not add independent polling loops. Generic sessions may remain query-only when no stable event source exists. Terminal dashboard/attention policy remains local to CLI Sessions; recognition, routing, and conversation policy remain local to Voice. Neither plugin may become the other's runtime broker.

`qol_gpui::image::decode` is the one decode path for showing a picture file: `decode_file(path, max_edge)` applies the EXIF orientation, caps the longest edge (`MAX_DECODE_EDGE`) while returning the source size for zoom, and reports whether the picture has see-through pixels. `VIEWABLE_EXTENSIONS` and `is_viewable` are the one list of picture types any plugin opens. A plugin never calls the `image` crate's decoder or keeps a second extension list, and it passes decoded pictures through `qol_gpui::image_registry`.

`qol_plugin_api::host_exec::invoke_plugin_action(plugin_id, action, input, timeout)` is the one way a plugin calls another plugin's action: it goes through the tray's action route, validates both ids, and returns an `InvokeError` whose `may_have_run()` says whether the action might still have run. A caller falls back (as Explorer opens the default app when the Image Viewer is absent) only when `may_have_run()` is false, since a fallback after an unsure call can do the work twice. The input is a neutral contract type in `libs/conventions` (`image_viewer::OpenRequest`), so caller and callee share it without depending on each other. This is an action hand-off, not a way to borrow another plugin's domain facts, which still belong in a library.

`qol-connection-health` owns the connection health signal: the `ConnectionHealth` wire type (a level and its cause) and the `Tracker` that grades it. qol-tray holds the only tracker. Every tray HTTP request goes through `SendObserved::send_observed` (the tray's `clippy.toml` refuses a plain `RequestBuilder::send`) and every long body read through `observe_body`; the thresholds and probing live in the tray's `features/connection_health` service. Plugins read the signal by subscribing to `RuntimeEventKind::ConnectionHealthChanged`, which replays the health the tray last published, and core settings pages read a `connection` field in their own query payload; there is no standalone connection query until a consumer needs one. Surfaces colour busy state with `Kit::connection_hue` or `settings_connection_spinner`, where `unknown` is neutral. No consumer times its own requests, runs its own reachability check, or decides offline on its own.

## Plugin contract ownership

Which contract file owns what is in "Contract rules" of `qol-project:qol-plugin-template`; the formats are in "Plugin contracts (two-file pattern)" of `qol-tray:qol-tray-core`. In code:

- `qol-config` source owns supported field kinds, normalization, validation, and cross-validation behavior. Inspect its contract modules instead of copying the enum inventory.
- Daemon response types and host query dispatch own payload shape. Verify both sides in source and tests.

When contract files reference each other, change them with their runtime handlers and run the canonical validator. Do not document how many validation layers happen to call it.

## Native UI and process boundaries

Before creating plugin-local GPUI components, surfaces, settings rows, app discovery, hotkey parsing, process lifecycle, daemon transport, state protocol, search, color, or other infrastructure, search the shared library set by capability. Use the library's public boundary when it exists; extend it there when multiple consumers need the same semantics.

Follow `qol-plugin-gpui-surfaces` for native settings/surface ownership and `qol-arch-code` for feature-owned platform adapters.

## Verification

The shared library's full tests, every affected consumer's tests, clippy with warnings denied and the target checks implied by consumer manifests must pass; in qol-monorepo CI runs them on the pull request ("CI builds and tests" in `qol-workflow:qol-monorepo-rules`). A new shared API is complete only when at least one real consumer uses it and duplicate plugin-local code is removed within the scoped change.
