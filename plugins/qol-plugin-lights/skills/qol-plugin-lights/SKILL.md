---
name: qol-plugin-lights
description: Use when working on the qol-tray lights plugin. Covers backend adapters, Zigbee coordinator control, live color transport, daemon lifecycle, contract wiring, and native settings integration.
---

# qol-plugin-lights

Lights is a daemon-driven plugin with transport-independent light commands and backend-specific device control. Treat the checked-out source as authoritative; do not infer backend readiness, action availability, or platform support from this skill.

## Contract sources

Contract files follow `qol-project:qol-shared-libs`, section "Plugin contract ownership". Change referenced names across all contract files and their Rust dispatchers in one patch. Run the plugin contract tests and `qol check`; never copy a manifest inventory into prose.

## Source ownership

| Path | Responsibility |
|---|---|
| `src/main.rs`, `src/lib.rs`, `src/cli.rs` | Thin executable boundary, crate exports, and the headless command surface. |
| `src/runtime/` | Public action dispatch and client-side daemon communication. |
| `src/daemon/` | Long-lived process state, socket handling, the live color websocket (`ws/`), and query responses. |
| `src/service/` | Orchestration between public light commands and a selected backend. |
| `src/backend/` | `LightBackend` plus concrete backend adapters. Adapter availability comes from implementations and tests under this directory. |
| `libs/zigbee` (package `qol-zigbee`) | Zigbee Network Processor framing, coordinator lifecycle, device discovery, and cluster commands; `src/znp/` holds dongle detection and re-exports the shared API for the plugin. |
| `src/domain/` | Transport-independent targets, capabilities, state, colors, and commands. |
| `src/config/` | Config model, validation, persistence, and source-contract translation. |
| `src/platform/` | OS-specific serial-port discovery, description, and access checks selected at one cfg wiring boundary, plus the settings handoff to qol-tray. |
| `src/doctor/` | Read-only coordinator and serial-access checks. |

Do not move backend or protocol details into runtime dispatch. A new adapter implements the backend trait and is selected by service/config wiring; public action identities remain independent of the adapter.

## Contract stability

Every action ID declared by `plugin.toml` is an external contract consumed by hotkeys, launcher entries, settings fields, or automation. Rename one only with an intentional contract migration.

For an action referenced by `qol-config.toml`, require a matching runnable declaration and dispatcher. For a query or stream, require both the runtime declaration and a daemon response path. Payload-carrying actions must use the daemon transport rather than smuggling values through action names.

The live color boundary is owned by `src/daemon/` and the corresponding runtime stream. Keep throttling, latest-value coalescing, inherited-listener adoption, and daemon handoff behavior together. The websocket admits only a client that sends, in `x-qol-token`, the credential `qol_runtime::local_http::stream_token(tray token, port)` derives from the tray HTTP token and the port (the daemon reads the token from `QOL_TRAY_HTTP_TOKEN` (`qol_conventions::ENV_HTTP_TOKEN`), the settings panel sends the derived value, never the token, so a squatter on the port learns nothing that reaches the tray) and no Origin header, within one total handshake deadline and up to a client cap (`HANDSHAKE_TIMEOUT` and `MAX_CLIENTS` in `src/daemon/ws/mod.rs`); without the token in its environment the daemon refuses every client.

## Settings page

The page follows the Bluetooth plugin's layout; treat Bluetooth's `qol-config.toml` as the model when changing it. The top level is short: Lights (`find_lights`, a list led by a search row, then a link to the Dongle page) and Saved lights (the `lights` list). Everything else sits one level down.

- Each row of `lights` is one paired light and is controlled on its own: its switch turns that light on or off (`light_on`, `light_off`), `row_swatch` shows its colour, and its page holds `row_controls` for colour, brightness and colour temperature (`set_light_color`, `set_light_brightness`, `set_light_colortemp`), a link to its presets, `add_preset` and `remove_light`.
- `remove_light` makes the light leave the Zigbee network and forgets it; the daemon drops it from the stored `devices` and clears `main_target_id` when it named that light.
- `presets` is `detached`: it draws only on a light's page, never on the top level. A preset's page edits its name, power, colour, brightness and colour temperature and removes it.
- A bounded number control names a slider variant: `qol-project:qol-gpui-theme`, section "Row endings".
- The daemon owns the stored `devices`, `presets` and `main_target_id` keys and writes them through one queued writer (`src/daemon/persist.rs`), which waits out its `SETTLE` window and writes the batch; a config reload flushes that queue first so a queued edit is not lost.
- `lights` marks the main light with a badge; an empty main target means the sole paired light.
- `find_lights` reads the daemon's pairing session (`src/daemon/pairing.rs`): `pair` and `stop_pair` start and end it, and only a light the config did not know, joining while the window is open, is counted and closes permit-join. A known light rejoining after a power cycle sends the same announce and must not end a search.
- `dongle` and the find lead offer `reload` (Find dongle) only while the coordinator is missing or offline; once ready, `reload` only rereads config.
- Payload builders live in `src/daemon/payloads.rs` as pure functions with table tests; the daemon dispatch only gathers state. A list `card_description` is capped by contract validation (`CARD_DESCRIPTION_MAX` in `libs/config/src/contract/pictures.rs`).

## Common changes

**Add a backend:** implement `LightBackend` under `src/backend/`, add explicit configuration and selection, preserve transport-independent domain commands, and test backend errors without hardware where possible.

**Add a public action:** declare it in `plugin.toml` and `qol-runtime.toml`, dispatch it through `src/runtime/`, implement it through service/backend layers, and add any settings reference only after the runnable path exists.

**Add a query or stream:** define it in `qol-runtime.toml`, reference it from `qol-config.toml`, and implement the daemon response with the exact declared shape.

**Change Zigbee behavior:** keep serial framing and cluster protocol inside the shared `libs/zigbee` crate; expose device-level behavior through the backend rather than leaking coordinator primitives into service code.

**Change configuration:** update the TOML contract, Rust model, validation, and persistence together. The contract defaults are authoritative; do not restate them here.

## Invariants

- Runtime dispatch depends on domain/service abstractions, not a concrete coordinator implementation.
- Backend health and device discovery failures are visible through declared queries or clear errors.
- Serial and other platform-only dependencies stay target-scoped in `Cargo.toml`.
- Dependencies are justified by live source references. Remove an unused dependency instead of preserving it for a prose roadmap.
- Settings are rendered by qol-tray as a native GPUI panel from the contract (`qol-project:qol-plugin-gpui-surfaces`, section "Contract settings are host-owned"); the plugin only asks the tray to open it.
- Daemon start, reload, and reconnect paths remain idempotent.

## Verification

The checks in `qol-project:qol-arch-code`, section "Verification matrix", plugin tests and `qol check` run in CI (`qol-workflow:qol-monorepo-rules`, section "CI builds and tests"). Hardware-independent protocol and config tests cover every change; hardware claims require live coordinator evidence.
