# Desktop simulation tests

A desktop simulation test is a simulation test ([sim-tests.md](sim-tests.md)) whose simulated world is the desktop.
Behavior that depends on what other programs on the desktop do, and in which order (focus, activation, a window manager that answers late, an app that grabs focus back), is tested by running our real code against a simulated desktop under every order of events.
A guest or a live test sees one order per run; the bug in PR #700 (Alt-Tab out of fullscreen WoW landing back in the game) needed one order in a few hundred.

The design, the X11 rules and the guest evidence behind them: `docs/specs/2026-12-10-desktop-sim-design.md` in qol-monorepo.
The worked example: `plugins/alt-tab/src/picker/view/focus_sim.rs`.

## The shape

1. The code under test is a focus machine in `libs/windowing/src/focus/`: a `FocusMachine` whose `resume` takes the reply to its last call and returns the next `FocusCall` or its end.
   It decides; it never calls the desktop.
2. The real backend implements `FocusOps::perform` for the calls it makes and runs the machine with `focus::run`.
   A call the backend cannot make returns `FocusReply::Unsupported`.
3. The test builds a `qol_desktop_sim::World` (windows with their `FocusModel`, who holds focus, the active window, the focus return, clock ticks), lists `OurAction`s in the order the real code runs them, and runs `explore(Sim::<LinuxX11>::new(world, actions), max_states)`.
4. It asserts over `exploration.ends` (every end state reached) and prints `exploration.order_to(end)` for a bad one, so the failure names the order that broke.

A new focus hand-off follows the same path: write it as a machine in `libs/windowing/src/focus/`, give its backend a `FocusOps` impl, add a `Machine` variant in `libs/desktop-sim/src/sim.rs`, then the scenario.
qac's `focus requests` owner rule refuses a raw `set_input_focus` outside a `FocusOps::perform`.

Bringing another app's window to the front is not a new hand-off.
It is `qol_windowing::foreground`, and its decisions are the `Pursuit` machine in the same folder (`qol-langs:macos-window-activation`, "When the watch stops").
`Activation` adapts `Pursuit` to the X11 calls the simulated desktop answers, so the Alt-Tab scenario runs the decisions the owner makes; a rule change in `Pursuit` is a row in `libs/windowing/src/focus/pursuit/tests.rs` first.

## Rules enter with evidence

`libs/desktop-sim/src/platform/<os>/` holds only rules a bug or a guest run proved our code depends on, each with a table test in that folder.
A rule written from how the platform is believed to work is a guess: the first simulation of the WoW bug blamed a lagging clock, and the guest run showed the real cause was two requests sharing a millisecond.
Before a scenario's verdict is trusted, check it against a guest once:

- Use the released builds before and after the change (plugin registry blobs, `qol-project:qol-dev-environments` and the "Guest plugin outside PR build" recipe), or the pull request's CI build served to the guest, never a local compile.
- Stand in for the other program with a small X11 client (Python with `ctypes` on `libX11` runs in the Mint image with nothing installed) that behaves as the rule says, and log what the window manager saw: `_NET_ACTIVE_WINDOW` requests with their timestamps (select `SubstructureNotify` on the root window) and active window changes.
- Run enough trials to see the rare order, compare per trial against the rule (not only the totals), and write the counts into the spec.
- Close Mint's Update Manager first in an online guest: it opens mid-run and becomes the window Alt-Tab picks.

## Cost

Each exploration skips states it already reached, so it costs the distinct states, not the orders; the Alt-Tab scenarios run in under 0.3 s in CI.
Keep `max_states` low enough that a scenario that grows fails loudly instead of slowing CI, and add clock ticks or actors only when a rule needs them.
A bin-only plugin keeps its scenarios in a `#[cfg(test)]` module in the crate; a crate with a library target uses one `tests/sim/main.rs`, since each test file is its own binary to link.
