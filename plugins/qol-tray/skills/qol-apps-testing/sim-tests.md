# Simulation tests

A simulation test runs the real decision code against a simulated world in a plain unit test: time is a counter, the outside world is a fake behind a seam, and nothing waits, so the test is exact, repeatable and runs in milliseconds.
It replaces a test that sleeps, polls a wall clock, shortens a production deadline, or passes only in the order the scheduler happened to pick.

The primitives are in `libs/sim` (`qol-sim`) in qol-monorepo: `Clock`, `SystemClock`, `SimClock` and `explore`.
The worked example for time: `stale_token_is_pruned_while_an_open_round_still_wakes` in `libs/sessions-engine/src/watch/mod.rs`.
It was the slowest test in CI at 29 s on every OS, because the watch loop slept for real through 29 wake polls one second apart; on a `SimClock` it runs the same polls in 0.02 s to 0.2 s (PR #730).
The worked example for order: [desktop-sim.md](desktop-sim.md).

## What makes a test a simulation test

1. **The real code decides.** The test runs the production function or machine, never a copy of its logic.
2. **Time and the outside world come through a seam.** The code takes a `&dyn Clock` and the trait of its world (a terminal backend, `FocusOps`), and never calls `Instant::now`, `thread::sleep` or the OS itself.
3. **Time is a counter.** One `SimClock` serves both `now` and `sleep`, so a sleep moves the same time a deadline reads. A test that fakes the sleep while its deadlines read the real clock is not a simulation.
4. **Production constants.** The test passes the production config (`WatchConfig::default()`, `STALL_AFTER`), not shortened test intervals: waiting costs nothing, so the real values are what gets tested.
5. **It is deterministic.** No threads, no real sleeps, no wall-clock reads, no random order. Where order matters, `explore` runs every order.
6. **It cannot hang.** `SimClock::new(limit)` fails the test once simulated time passes the limit, and `explore` fails past `max_states`. Set both near what the scenario needs.
7. **Rules of the simulated world enter with evidence**: [desktop-sim.md](desktop-sim.md), "Rules enter with evidence".

## Putting code on the clock

- Replace a `sleep` parameter, a direct `thread::sleep` and every `Instant::now` with `clock: &dyn Clock`, passed down from the entry point. The entry point passes `&SystemClock`.
- Constructors and state updates take `now` as an argument (`WatchedRound::new(round, now)`), read from `clock.now()` at the call site.
- Move every reader of time in the path at once. One leftover `Instant::now()` makes simulated and real time disagree, and a window then never passes or passes at once.
- Search the whole crate for callers before pushing: PR #730 first failed to compile on two callers outside the module that changed.
- A dependency that still reads the real clock stays on real time: name it in the pull request and keep it out of the simulated path.

## Writing the test

- Run the code to its end on `SimClock::new(limit)`, then assert the outcome and the timeline: `clock.sleeps()` is every wait in order, `clock.elapsed()` their sum. An exact timeline catches a changed interval, an extra poll and a lost backoff.
- For a deadline, `clock.advance` to one millisecond before it and assert nothing happened, then to the deadline and assert it did.
- To act in the middle of a run (another program writes a file between two polls), wrap the clock: a `Clock` whose `sleep` calls the inner `SimClock` and then runs the step for that sleep, as `ActingClock` in the watch tests does.

## When it is not the tool

- Pure input to output: a table or a property test.
- The thing under test is the OS, a real process, a socket or the filesystem: an integration test, with waits as "Never let a passing test race a short clock" in [SKILL.md](SKILL.md) says.
- A test that needs real threads to meet stays on `SystemClock`.
