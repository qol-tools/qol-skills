---
name: qol-apps-testing
description: Use when adding, updating, or reviewing tests for qol apps and plugins in this workspace. Covers when a property test wins, when to use parameterized tests with dense case sets, simulation tests that run real code on a simulated clock and under every order of events instead of sleeping (qol-sim, qol-desktop-sim), and how to avoid low-value tests.
---

# qol-apps-testing

## When to use

Use this skill when the user asks to:
- add tests
- improve or expand test coverage
- review whether tests are meaningful
- convert weak example tests into stronger property or parameterized tests
- design tests for a bug fix or regression guard

## Defaults

- When the task changes code or tests, run the relevant tests by default unless the user explicitly says not to. In qol-monorepo they run in CI on the pull request, never on the user's machine (`qol-workflow:qol-monorepo-rules`, "CI builds and tests").
- Prefer repo-native validation commands first when the project defines them.
- Prefer testing pure helpers, reducers, validators, parsers, and planners over UI shells or thin wrappers.
- For bug fixes, write the test for the expected behavior before changing implementation when practical.
- A test must fail on a plausible regression. If it would keep passing after the bug comes back, it is not good enough.

## Before claiming a seam is missing

Verdicts like "this isn't testable without a refactor", "we'd need to inject the path", "the seam doesn't exist" must be backed by `path:line` evidence from a survey of the relevant modules. Without that, the verdict is a guess. qol-tools modules already carry test seams that are not obvious from the function signature, so the guess is wrong often enough that you cannot trust it.

**Mandatory search before declaring a seam absent:**

```
rg "test_path_root|TestPathRootGuard|push_test_path_root|TEST_.*ENV|cfg(test)" src/
rg "QOL_.*TEST|_TEST_PATH" src/
```

Also: read `paths/mod.rs` (or whatever owns config/data path resolution) end-to-end. Functions with no path parameter often resolve through a `cfg`-gated override and look hardcoded only at first glance.

**Two-tier path-override pattern in qol-tray (verify, do not trust this table blindly, code may have moved):**

| Tier | Mechanism | Visible to | File / Line |
| --- | --- | --- | --- |
| Unit tests (`#[cfg(test)]`) | `paths::push_test_path_root(&Path) -> TestPathRootGuard` (thread_local) | tests inside `src/` | `src/paths/mod.rs` |
| Integration tests (`tests/*.rs`) | `QOL_TRAY_TEST_PATH_ROOT` env var | external test crate, debug builds | `src/paths/mod.rs` |

Both routes redirect every `paths::*` call (`legacy_config_dir`, `base_data_dir`, etc.) under the override. A service whose I/O goes through `crate::paths::*` is therefore e2e-testable from `tests/<feature>_e2e.rs` without a signature change, even when the function appears to take "no path parameter". Verify the path seam in source because names and locations may move.

**Recorded miss:** a survey claimed `SyncService` needed a `config_root` injection because its storage helpers take no path argument, while the path-root override already covered those calls.

**Rule:** if you cannot quote `path:line` for the missing seam, you have not finished the survey. Keep searching with `rg`. Do not generalise from "this function takes no path parameter" to "this code is coupled to global paths". Architecture verdicts without `path:line` citations are inadmissible.

## Test Triage Template (apply every time)

Run this template at every "should I test this, and how" decision. It pairs the established workspace style with Right-BICEP and Test-Trophy framing into one repeatable flow.

### Step 1 - classify the thing under test

```
WHAT IS IT?
├─ pure function (input -> output, no I/O)
│   -> property test for invariants + table test for the branches
├─ stateful decision / dispatcher (state in -> outcome out)
│   -> extract a pure decision fn, table-test all branches
├─ I/O orchestrator (reads/writes disk, network, daemon)
│   -> integration test with TempDir + fake provider
├─ code that waits (polls, deadlines, backoff, retries) or depends on order
│   -> simulation test on a simulated clock (sim-tests.md)
└─ thin wrapper (just delegates)
    -> no test (the inner thing is tested)
```

### Step 2 - risk check (override "no test" if any answer is yes)

- Would silent failure lose user data, settings, or time?
- Is this a published API surface or wire format?
- Did this just break in production / for the user?
- Does it gate cross-platform CI under `RUSTFLAGS=-D warnings`?

If yes to any of the above, the change ships with a test even when Step 1 said "skip".

### Step 3 - pick the test SHAPE

Use the picker in "When to pick which" below. An end-to-end behavioural contract is an integration test (TempDir + fake provider).

### Step 4 - grade the suite, then lift to STATIC where possible

- After tests are green, run `cargo mutants --in-diff git.diff` (PR-scoped) to grade. A surviving mutation is a missing test.
- The most powerful test is the one you delete because a type made the bad state unrepresentable. If you find yourself table-testing the edge cases of a free-string field (case-sensitivity, trailing whitespace, unknown values), the field probably wants to be an enum. Lift to static, delete the runtime test, ship.

### Test-Trophy lens (Kent C. Dodds)

The trophy hierarchy is, biggest to smallest investment:

1. **Static** - types, exhaustive matches, lints, `-D warnings`. Cheapest, hardest to bypass.
2. **Unit** - pure helpers, decision fns, validators.
3. **Integration** - multiple units interacting on real disk / in-memory fakes.
4. **E2E** - full system. Use only when nothing below the view layer can validate the behaviour.

The right shape for THIS workspace is heavier on integration than the classic pyramid. Most qol-tools bugs are wiring bugs across the daemon / sync / config / UI boundary. Push tests to the integration tier where reasonable; never let "static" stay weak when a stronger type would make tests unnecessary.

## Test selection

### Prefer property tests when the behavior is defined by invariants

Good fits:
- parsing and normalization
- filtering and matching
- sorting and ranking invariants
- bounds and clamping behavior
- reversible operations
- escaping and sanitization rules
- validation logic
- path and command safety constraints

Standard Rust pattern:

```rust
proptest! {
    #![proptest_config(ProptestConfig::with_cases(200))]

    #[test]
    fn prop_invariant(...) {
        ...
    }
}
```

Use enough generated cases to make the test worth having. `200` is the default expectation in this workspace unless there is a reason to use more or less.

### Use parameterized tests when exact outputs matter

Good fits:
- exact serialized output
- generated shell scripts or command args
- MIME/content-type mapping
- OS-specific path handling
- exact error classification
- fallback order and precedence rules
- known regression matrices

Use dense case tables, not one-off examples. Each row should cover a distinct branch, edge, or encoding concern.

## What good tests look like here

- Assert behavior, not just that code runs.
- Use abundant edge data: empty values, duplicates, unicode, quotes, spaces, control characters, boundaries, disabled flags, invalid inputs.
- Check exact contracts when output format is user-facing or shell-facing.
- Prefer one strong property test over many repetitive examples.
- If using example tests, make them table-driven unless there is only one truly unique case.

## Test mechanics

### Workspace test execution

Prefer Nextest for unit and integration execution when it is installed, followed
by `cargo test --doc` with the same affected-package, feature, and `--locked`
arguments. Cargo remains the local fallback only when the Nextest executable is
absent. An installed runner that fails discovery or execution must fail the gate;
never retry through Cargo to hide that failure.

Keep automatic retries disabled, ignore configured default filters, preserve
the existing ignored-test selection, and allow selected packages with no tests.
Run both phases through the check command's existing cancellation and process
containment owner, with separate report entries. CI installs the version pinned
in its owning workflow; revalidate CLI compatibility and test inventory when
that pin or the runner commands change.

Before adopting a runner change, compare complete gates on the same source,
package selection, features, and warm Cargo cache. Verify discovered test names,
ignored tests, documentation tests, and nonzero failure propagation. Process
isolation can remove unnecessary fixture serialization, but shared filesystem
resources must still be isolated by each test's actual ownership contract.

References: [Cargo execution model](https://doc.rust-lang.org/cargo/commands/cargo-test.html),
[Nextest scheduling](https://nexte.st/docs/design/how-it-works/),
[Nextest options](https://nexte.st/docs/running/), and
[separate documentation tests](https://nexte.st/).

- **Table-driven shape.** Consolidate similar cases into one test with a cases array:

  ```rust
  let cases = [("input1", expected1), ("input2", expected2)];
  for (input, expected) in cases {
      assert_eq!(func(input), expected, "input: {}", input);
  }
  ```

- **Context in assertions.** Every assertion in a loop carries the identifying
  values, so a failed iteration is debuggable without adding a `println!` and
  re-running. `"input: {input} width: {width}"` beats a bare `assert_eq!`.
- **AAA comments for large tests only.** Arrange/Act/Assert comments belong in
  long, multi-stage tests. Omit them for table-driven and one-liner tests, where
  they are noise.
- **Generic test data.** Use abstract paths (`/a/b/c/foo`) and names (`foo`,
  `bar`). Never real app names or the developer's personal paths: they date the
  test, leak the machine layout, and break on another checkout.
- **Descriptive snake_case names** that say what is tested and what is expected:
  `version_parsing_extracts_parts`, not `test_parse`. The name is the failure
  report a future reader sees first.

## What to avoid

- smoke tests that only assert `is_ok()`
- tests that mirror implementation line by line
- tests for trivial getters, constructors, or pass-through wrappers
- a single happy-path example when a table or property would cover the real risk
- large integration tests when the logic can be extracted into a pure helper

## Never weaken tests to make them pass

When a previously-green test starts failing after a code change, the default
assumption is that the implementation is wrong, not the test. Do not loosen
assertions, change expected values, or remove cases just to get green again.

Steps:
1. Re-read the test. What invariant did the original author encode?
2. Decide whether that invariant is still desired. If yes, fix the code. If
   no, change the test only after stating in plain words why the contract
   itself moved.
3. Never silently flip an expected value to match observed output.

This is a repeat-offender rule. The user has called it out explicitly.

## Never let a passing test race a short clock

A test must never pass only when the code finishes inside a short wall-clock deadline.
Code that waits on its own clock is better tested with no wall clock at all: [sim-tests.md](sim-tests.md).
CI runs thousands of tests at once and can stall any step for over a second, so a deadline that holds on a desktop fails there at random.
PR #72 failed in the merge queue on 2026-10-07 this way: `a_working_modinfo_probe_returns_the_version` took 563 ms against a test-only 300 ms probe timeout.

- Wait at least 5 s for anything the test expects to happen: `recv_timeout(..).unwrap()`, a `tokio::time::timeout(..).await.unwrap()`, a polling loop that panics at its deadline, a socket read timeout before reading a reply. The wait ends as soon as the event arrives, so a passing test pays nothing.
- An elapsed-time upper bound (`started.elapsed() < ..`) is at least 5 s, and the fixture it guards against hangs far longer (`sleep 30`, a never-released gate). Lengthen the fixture rather than shrink the bound. When the bound must stay below a production deadline to mean anything, compare against that production constant.
- Never give a production deadline a shorter value under `#[cfg(test)]`; it shortens the deadline for every test that expects success too. Take the deadline as a parameter: the test that expects the timeout passes a short one, every other caller passes the production value or at least 5 s.
- Short waits stay fine when the test expects nothing to happen (`recv_timeout(50ms).is_err()`) or expects the timeout itself; load only makes those outcomes more certain.

Enforced at write time by `check-qol-arch-code.cjs` in qol-project (its short-clock filter), on test modules, `tests.rs` files and `tests/` paths, for new violations only.
Residual: deadlines passed through helper arguments or named constants other than a `#[cfg(test)]` twin, polling loops, `sleep`-then-assert checks and `wait_timeout` calls pass the guard; review catches those.

## Property tests must exercise production parameters

A property test that uses default / zeroed parameters will not catch bugs
that only trigger at production values. Examples:

- A floor-redistribution bug only triggers when `minSlotPx > 0`. A property
  test with `minSlotPx: 0` will pass while the real bug ships.
- A scaling bug only triggers when zoom ≠ 1. A property test pinned to
  `zoom: 1` will pass while wide ranges break.

When writing a property test:
- Generate over the full realistic range of every parameter that affects the
  invariant being tested, not just the easy ones.
- If a parameter has a meaningful production default, include that exact value
  in the case set.
- A property test that holds a key parameter constant is really an example
  test in disguise - say so or expand the generation.

## UI and app guidance

- For GPUI flows, extract decision logic into pure functions and test those.
- Avoid expensive UI integration tests unless the behavior cannot be validated below the view layer.
- For platform-specific bugs, add tests to the platform module rather than broad shared-code tests.
- Behavior that depends on the order other programs act in (focus, activation, a late window manager or app) gets a desktop simulation test that runs every order: [desktop-sim.md](desktop-sim.md).

## Review checklist

Before finishing test work, check:
- Would this fail if the bug returned?
- Does it cover the real boundary conditions?
- Is the data set dense enough?
- Does it test the contract rather than the current implementation shape?
- Could this be a property test instead?
- If not a property test, should it be a parameterized table?

## Output expectation

When adding tests in this workspace, default to:
1. property tests for invariants
2. parameterized tests with abundant cases for exact-output behavior
3. minimal integration tests only when unavoidable

Before declaring test work complete:
- Run the narrow test slice you changed first (in qol-monorepo, read it from the CI run of the pull request).
- Then run the project-required verification stack if the repo skill defines one.
- Do not claim a Rust repo is green from `cargo test` alone when clippy or repo-native build commands are part of the normal workflow.

## Modern Rust testing toolkit

Use the right tool for the assertion shape, not just the old habit. The crates below supersede ad-hoc patterns:

### `insta` for snapshot tests

Use when expected output is rich/structured and likely to evolve: serialized JSON / YAML, formatted strings, error messages, ASTs, generated code, multi-line debug output. Replaces brittle `assert_eq!(actual, "{ ... }")` with reviewable diffs.

```rust
insta::assert_snapshot!(rendered_diff);            // Display
insta::assert_json_snapshot!(state);                // serde_json
insta::assert_snapshot!(tag, value, @"inline");     // inline snapshot in source
```

Workflow: edit code, run tests (snapshots written as `.snap.new`), `cargo insta review` to interactively accept/reject diffs, commit accepted `.snap`. For inline snapshots the `@"..."` literal is updated in-place by `cargo insta accept`. Use snapshots for `SyncStateFile` round-trips, profile-bundle exports, error-message contracts.

### `proptest` regression files for shrunk failures

When a property test fails, `proptest` writes the minimal counterexample to `proptest-regressions/<module>.txt`. Commit that file. Future runs replay regressions before fresh inputs - so a once-found bug stays caught even if the strategy stops generating it.

### `cargo-mutants` for grading the test suite

Periodically (or in CI on PR diffs via `cargo mutants --in-diff git.diff`) run mutation testing. It rewrites operators / return values in your code and reports which mutations no test catches. The output names *exactly* which untested branches need a case. Cheap on PR diffs, expensive whole-repo - run incremental on every PR, full sweep on a schedule.

### `rstest` for attribute-style parameterized tests

Reach for `rstest` when an inline `let cases = [...]; for ...` table grows past ~10 rows or needs fixtures. Each case becomes its own named test, so a failure points to the exact row by name without a `cases` index lookup. Inline tables remain the right default for short grids - use `rstest` when the grid earns it.

### When to pick which

| Assertion shape | Pick |
| --- | --- |
| Single invariant, wide input space | `proptest` (commit regressions) |
| 2-10 small exact-output rows | inline `let cases = [...]` table |
| 10+ rows, need named cases or fixtures | `rstest` |
| Rich/structured output that evolves | `insta` snapshot |
| Grading "do my tests catch real bugs?" | `cargo-mutants --in-diff` |
| Large external corpus (RFC suite, recorded payloads) | `tests/fixtures/*` + `include_str!` |
| Waits, polls, deadlines, or the order of events | simulation test ([sim-tests.md](sim-tests.md)) |

When upgrading older example-tests, follow the picker above. Do not migrate working tests just to use a newer crate - upgrade when the existing test is brittle, opaque, or insufficient.

## Recipes (concrete patterns from the workspace)

### Recipe: browser hardware APIs

Source-check the API contract, then split deterministic transformation from the live browser boundary. For the Gamepad API, use the [W3C Gamepad Working Draft dated 2025-07-10](https://www.w3.org/TR/2025/WD-gamepad-20250710/) until a newer primary specification is verified.

Test pure normalization, profile selection, presentation, and effect planning with plain objects. For the browser integration surface:

1. Inject the smallest fake for `navigator.getGamepads()` or the relevant hardware API.
2. Give fake actuators or devices a call log that records payloads, ordering, cancellation, and reset.
3. Intercept the native/backend query when the UI merges browser and host data.
4. Assert lifecycle behavior such as disconnect, selection change, visibility loss, and unmount, not only the happy-path payload.
5. Assert requested timing independently from promise resolution; a fake that resolves immediately must not collapse a duration-based sequence.

Use Playwright first for the real rendered surface. If its shared transport is unavailable, a local browser driven through the Chrome DevTools Protocol is an acceptable fallback when it runs the same page and assertions. Keep this separate from a real-hardware smoke test: fakes prove browser and IPC contracts, while physical hardware proves the OS/browser/device stack.

### Recipe: testing command-execution wrappers (tokio::process)

Use real shell commands instead of mocking the process layer. POSIX coreutils give you a stable, fast vocabulary for every behaviour you need to assert:

- `true` - exit 0, no output
- `false` - exit 1
- `exit N` - exact non-zero exit code
- `echo X` / `echo X 1>&2` - stdout vs stderr
- `sleep N` - timeout firing
- `pwd` - current working directory

Gate the integration block with `#[cfg(unix)]` and put it in a `mod unix_integration` inside `mod tests`. Pure-helper tests (spec construction, error formatters) sit at the top level and run cross-platform. Pattern:

```rust
#[cfg(test)]
mod tests {
    use super::*;
    // pure-helper tests here, run everywhere

    #[cfg(unix)]
    mod unix_integration {
        use super::*;
        #[tokio::test]
        async fn execute_succeeds_for_trivial_command() { ... }
        #[tokio::test]
        async fn execute_times_out_when_command_outlasts_timeout() { ... }
    }
}
```

When a wrapper interpolates user params into a shell line, write at least one **shell-injection guard test**: feed a param value containing `; rm -rf /tmp/canary-name` and assert it arrives at `echo` as one literal arg. This pins the escaping contract; otherwise a regression reintroducing unquoted interpolation passes silently.

If you call `.unwrap()` on a result type in tests, the type must `#[derive(Debug)]`. Add the derive on the production type rather than working around it in tests.

### Recipe: pinning HTTP / IPC contract shape

When a Rust struct serializes to JSON consumed by an external client (browser extension, UI, mobile app, CLI), test the exact serialized shape with `serde_json::to_value` against `serde_json::json!({...})`. The test catches accidental contract drift (renames, default-vs-omitted fields, casing changes) before the external client breaks.

```rust
let value = serde_json::to_value(&response).unwrap();
assert_eq!(
    value,
    serde_json::json!({
        "success": false,
        "exitCode": 42,  // camelCase rename pinned
    }),
    "exitCode is the contract the browser extension reads",
);
```

For request bodies, the symmetric test: feed canonical JSON via `serde_json::from_str` and assert each field, including default-on-omitted ones (`#[serde(default)]`).

### Recipe: testing axum handler error helpers

axum's `Json<T>` is a `pub struct Json<T>(pub T)`, so handler tests can destructure with `let (status, Json(body)) = bad_request(...);`. Don't spin up a Router for what is just a tuple constructor under test.

### Recipe: testing decision/dispatcher logic without mocking I/O

Extract the gating decision into a pure function that takes state by reference and returns an enum (`PlanDisposition::Build | Skip(SkipRecord)`, etc.). The orchestrator stays one-line. Table-test the pure function across all enum variants. This shape is used by `classify_plan` in `libs/dev-build/src/planning/queue.rs`.

### Recipe: integration tests that need real config dirs

For services that resolve paths via `crate::paths::*`, look for an existing test-path-root override (`paths::push_test_path_root` in qol-tray) before reaching for a mock. The override pushes a `TempDir` into a thread_local, so every `paths::*` call inside the test resolves under the temp root. Pair with a fake provider (Folder provider for sync, real FS for installers) and you get end-to-end behaviour tests without networking.
