---
name: qol-cicd
description: Use when authoring or modifying CI, versioning, or release workflows in the qol-monorepo (.github/workflows/*.yml, .github/scripts/*), or when a release or version bump does not behave as expected.
---

# qol-cicd

## Scope

All CI/CD lives in the monorepo under `.github/workflows/`, `.github/actions/` and `.github/scripts/`.
There are no shared or reusable workflows in a separate repo; each workflow file is the source of truth for its own behavior, and its `name:` and header comment state its role.
Release units, the version bump, candidates, tags and the release trigger are owned by `qol-tray:qol-tray-release-flow`; read it before cutting any release.
Platform coverage and warning parity are owned by `qol-project:qol-arch-cicd`.

## Workflows by role

List `.github/workflows/` for the current set. The rules and traps per role:

- **Core checks** (`ci.yml`, workflow name `tests`): runs on push, pull request and merge group, and skips the version-bump commit. It holds only what compiles nothing (repository hooks, script tests, qac lint, manifest version agreement, the qol-skills contracts), the batch role, the platform verdict and the merge gate.
- **Platform tests** (`ci-linux.yml`, `ci-macos.yml`, `ci-windows.yml`): each calls `platform-ci.yml`, one platform's plan, lint and tests, and release build. See "One run per platform" below. The affected-crate plan is `.github/scripts/affected_crates.py`, whose header says what counts as a change: a file a crate embeds with `include_str!`, `include_bytes!` or a `concat!` path counts for that crate, a docs-only diff compiles nothing, and a few files plan the full workspace.
- **Build cache** (`build-cache.yml`): on each push to main, compiles what lint + test and the release build restore, only when a cache key misses (below).
- **Versioning** (`plugin-version.yml`): checks the source, assigns versions, commits the bump and dispatches one release lane per platform. It builds, tags and publishes nothing. A revert releases as a patch: `revert(scope): ...`, and GitHub's `Revert "<subject>"` title under the reverted subject's scope.
- **Release lane** (`release-lane.yml`): builds, attests, tags and dispatches the publish workflows for one platform; `qol-tray:qol-tray-release-flow` owns its rules. Candidate targets come from each plugin's `plugin.toml` `platforms` through `.github/scripts/plugin_matrix.py`, all plugins of one target in one `Candidate plugins (<target>)` job.
- **Plugin release** (`release.yml`): releases one platform of one tag, started only from a dispatch that names both. It verifies that platform's lane, attests the files with `actions/attest-build-provenance` in a job that compiles nothing, and pushes them to the registry from a job that holds only `packages: write`. It rebuilds nothing but the registry tool.
- **Host release** (`qol-tray-release.yml`): the GitHub download page of the tray, and the only release step that waits for all three platforms. Tray releases are immutable, so a run for a tag already published ends green with a notice, and a failed listing of earlier releases fails the notes step instead of listing every change since GitHub's previous release. It claims Latest only when its tag is the highest published tray version.
- **Host publish** (`qol-tray-host-publish.yml`): called by a release lane for its own platform; attests the tray's host files from the candidate, pushes them to the registry and dispatches the index. It keeps its files as long as the `dist-*` candidate it copies, so its registry job can still be rerun.
- **Release rerun** (`release-rerun.yml`): after a failed Versioning run or release lane on main, reruns the failed jobs, at most twice, only when every failed job is one GitHub never started: cancelled with no steps, no runner and the "was not acquired by Runner" annotation. A job that ran and failed, timed out or was cancelled mid-run is left for a person. A lane is rerun even when main has moved on, because a version never moves to another commit. It runs main's definition, so a branch cannot change what it reruns. A rerun made with the Actions token fires `workflow_run` again, which is how the second rerun happens. Incident (2026-12-04): run 47309319700 lost its macOS tray candidate to runner capacity and released nothing until a hand rerun (qol-tools/qol#676).
- **Plugin index** (`plugin-index.yml`): builds the index from the registry's tags, signs it and deploys it to Pages. A version is listed only once it verifies: each host asset passes `gh attestation verify` for the host publish workflow on main, each plugin asset passes it for `release.yml` on `refs/tags/<tag>` at the manifest's revision, and a plugin's tree layer and `plugin.toml` equal the source at that revision, which must be on main. Versions the deployed index already lists are reused unread, and a build with `--previous-url` fails when that index is missing instead of rebuilding from nothing. A version left out of the index fails the run after the rest is signed and deployed, so rerunning the failed jobs retries that version; the Build index warnings name each cause. How the platforms of one version join is in "Plugin releases per platform" of `qol-tray:qol-tray-release-flow`.
- **Release prune** (`release-prune.yml`): scheduled cleanup of old releases and of the Actions cache (`cache_prune.py`). Run it sub-daily at a non-zero minute and keep manual dispatch available; weekly cleanup lets bursty versioning accumulate stale releases.
- **Dependency gate** (`cargo-deny.yml`): `cargo deny --locked check advisories bans sources` against the root `deny.toml` on manifest, lockfile or config changes and on a weekly schedule, so a RustSec advisory published after the last lockfile change still turns the main run red. Every ignored advisory carries the reason the security review recorded; a new one needs a bump or an ignore with its reason. It is not a required check. CodeQL scans the vendored forks that are patched into every binary; `.github/codeql/codeql-config.yml` owns what it skips.
- **Gate and review** (`main-gate.yml`, `claude-review.yml`, `review-override.yml`, `auto-merge-ready.yml`) and **merge queue helpers** (`queue-batch.yml`, `queue-eject.yml`): see "Merge queue" below.

## One run per platform

No job of a platform waits for another platform, and none waits for qac lint. Only the gate needs that.

- Each platform has a workflow run of its own because GitHub cancels and reruns whole runs only, and refuses to rerun failed jobs until the run completed. `live-test.yml` (Linux) and `live-test-macos.yml` are separate for the same reason.
- The `platform verdict` job runs `platform_gate.py`, which reads the three platform runs of the same commit and event. It passes once one platform is green and none is known to be red, and it never waits for a platform by name. Red is a failed plan, check, registry tool or batch job, or in the queue a failed release build.
- In the merge queue it also reads the newest run of each platform on the queued pull request's own head. A finished red one counts as red at once, and a rerun that turns it green clears it. A run it cannot read is unknown: logged, not red.
- After a flaky platform failure, rerun the failed jobs of that platform's run, and then those of the `tests` run.
- A cancelled run is "not finished", neither a failure nor a pass, because the machine picker cancels a run and reruns it elsewhere.
- `merge gate` is the one check the queue ruleset requires of these workflows. In the queue the job is named `queue gate`: it judges the entry's own jobs, and `queue_batch.py` posts the required `merge gate` once a batch release build covers the entry.
- A platform that breaks on main opens one issue, "<os> is red on main", while the others go on merging.
- A platform's push run on main plans from the newest main commit whose push run of the same platform passed, not from `github.event.before`; none found means the whole workspace. It reuses a merge queue verdict only when every commit since that base, bumps aside, has a passed queue run of that platform, so a platform that was red at one merge is tested again until it passes.
- Windows links with rust-lld in the tests only, because `link.exe` spent most of the test compile there. Release builds keep `link.exe`.

## Own machine

The owner's build server takes the Linux jobs in place of GitHub's machines, never beside them. `vars.RUNNER` names it; empty or `ubuntu-*` means GitHub's machine. `build-storage:own-runners` in kmrh47-skills owns the machine, its image and its job guard.

- Read `vars.RUNNER` inside `runs-on`, never through a job output, so a rerun follows a change of the variable.
- `own_machine.py` answers whether a run may use it, and must agree with the image's job guard. It refuses a fork, a bot's pull request or branch, a queue helper branch, a merge group with a pull request it cannot read, and push or dispatch outside main. A case the guard refuses and the routing allows fails the job instead of moving it.
- A pull request that adds or changes a `Cargo.lock` entry with a `source` stays on GitHub's machine, because nobody has reviewed that package's build script yet. After review its merge group goes to the own machine. The rule needs `--locked` on every cargo call of the build path.
- The registry tool check stays on GitHub's machine: the own machine has the system libraries that check is there to miss.
- Release jobs and change jobs never share a runner. Every job of `release-lane.yml`, `release.yml` and `qol-tray-host-publish.yml` that can go there names `format('{0}-release', vars.RUNNER)`, and no other job may, because change code runs on the other runner before review and could leave a file that ends up in a signed release.
- No job there can become root. The setup action installs no system package on it: it checks the list with `dpkg -s` and fails with the missing names. A new system package goes into both lists and into the image.
- Its build folder is kept between jobs. Past `QOL_CARGO_TARGET_CAP_GB` the setup action empties it before a build.
- Never pick a file from the kept folder that the job did not make: `release_candidate.py` removes the tray's debian folder and every release binary before its build, and refuses the tray build unless exactly one `.deb` exists.
- All Linux release builds use `--target x86_64-unknown-linux-gnu` and one `RUSTFLAGS` value, or third-party crates compile twice.
- Its container must behave as GitHub's image does where a test relies on it. Incident (2026-12-25): the first run there failed 101 tests, because `/tmp` sat on Docker's overlay file system, which refuses `O_TMPFILE`, and because the toolchain lacked rustfmt.

## Editing guidance

- The Python scripts under `.github/scripts/` have tests in `.github/scripts/tests/`; the tests workflow runs them on every push, and any script change needs a matching test change.
- A `workflow_run` consumer must pass `github.event.workflow_run.id` into its verifier and validate that exact run's workflow, event, SHA, conclusion, and required jobs. Do not rediscover the triggering run through a filtered workflow-list query; manual dispatch may retain SHA-based lookup. [GitHub's documented pattern](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run) uses the event's run ID directly.
- Pin third-party actions to a commit SHA.
- `release.yml` and `qol-tray-release.yml` verify a candidate with main's scripts from a sparse `trusted` checkout, which must carry every file the scripts read, such as `libs/conventions/src` (`plugin_version.py` reads `RESERVED_PLUGIN_IDS` from the conventions crate at import time). `test_trusted_script_checkouts_carry_the_files_the_scripts_import` holds the list, so a script that starts reading another repo file must extend the checkout and the test together. Incident (2026-11-07): a checkout of only the scripts folder failed every plugin and tray release at "Verify exact release candidate" for a day.
- Keep `RUSTFLAGS`/clippy at `-D warnings` parity with local checks; a workflow that is more lenient than the local gate hides breakage until release time.
- Platform coverage derives from `plugin.toml` `platforms` - never hardcode a runner list for plugin builds.
- Every publish job builds the registry tool (`qol-plugin-registry`) after merge, with `system-dependencies: "false"`. The `registry tool build` job in `ci.yml` builds it the same way and the merge gate needs it, so a dependency that pulls a system library into the tool fails the pull request instead of every release. `test_release_workflow_contract.py` holds that job and the publish jobs to one contract; change them together.
- The registry tool reads a blob up to the size its manifest declares, so a host executable over its response cap still publishes, and it refuses a declared size over its blob cap before it sends the request (`BODY_LIMIT` and `BLOB_LIMIT` in `tools/plugin-registry/src/registry.rs`).

## Shared build setup and cache contract

`.github/actions/rust-setup/action.yml` owns the toolchain, dependency cache,
and Linux apt dependency steps. Every workflow job that compiles the workspace
calls it with its `cache-key` input; never copy setup steps into a
workflow. Setup only: build commands and verify gates stay in the workflows
and scripts. RUSTFLAGS stays declared per job so warning parity remains
visible in each workflow file.

Cache namespaces are one per (build family, platform); `rg -n "cache-key:" .github`
lists every use. Release workflows build nothing; they publish the candidate's files.

| Build family | cache-key |
|---|---|
| Tests workflow lint + test, and the build cache workflow that warms it | `ci-<os>` |
| Versioning plugin candidates, and the live test builds | `plugin-release-<target>` |
| Versioning tray candidates | `qol-tray-<os>` |
| Every job that builds only the registry tool | `plugin-registry` |

The setup action saves only on main (its `save-if`), and never with
`cache-on-failure`: every job that saves only compiles, so a failed or
cancelled one would save an incomplete entry under a key no later run
replaces. It saves nothing instead, and the next main run saves the whole
entry. Cache keys embed the shared key, runner, RUSTFLAGS env hash, and
lockfile hash; changing a namespace or RUSTFLAGS invalidates keys, so batch
such changes into one deliberate cold wave.

`.github/scripts/cache_prune.py` owns the total byte ceiling and the eviction
order; its header states the policy (most recently used per ref and namespace
kept, the caches every pull request and queue run restores evicted last, an
entry restored within its in-use window kept for a later job of the same run).
Keep headroom below the hosting quota.

A job that compiles the workspace never holds an `actions: write` token: every
build script, procedural macro and test it runs can read the checkout's stored
credentials, and that scope can delete caches and dispatch workflows. Cache
deletion runs only in the scheduled prune job, which compiles nothing.
Never delete by key or prefix: a concurrent save must not cause removal of the
replacement or a newer entry. Cache deletion uses
[GitHub's ID endpoint](https://docs.github.com/en/rest/actions/cache#delete-a-github-actions-cache-for-a-repository-using-a-cache-id).
Test overlapping saves, foreign refs, CLI budget wiring, and that no build job
holds a deletion token.

### The saved Linux package set

The Linux system packages install from `.deb` files kept in the Actions cache under `apt-archives-<image>-<8 hex of the file names>`.
The setup restores the newest set, copies it into apt's archive folder, and lets apt update its lists and check every file against them, so a stale or altered file is downloaded again.
`autoclean` drops the files Ubuntu replaced before a set is saved, so a set never grows.
Main saves a changed set; any other run saves only when it restored nothing, into its own ref.
On main a `lookup-only` call also downloads and saves a changed set, and stops before it installs, because a push to main runs the whole setup only when it builds or the build cache missed.
Until a main run has saved the new set, every job downloads the replaced files from a mirror.

Incident (2026-11-18): AWS-hosted runners served Ubuntu's packages at under 150 kB/s from their mirror while the Actions cache stayed fast, which is why the files come from the cache (qol-tools/qol#580).

- Missing files download with `apt-get install --download-only`, a call of its own bounded at a short timeout on the runner's mirror, so the bound stops a download and never dpkg.
- After a failed `apt-get update` or a download that did not finish, the step points apt at `https://mirrors.edge.kernel.org/ubuntu/`, because every mirror in the runner's list is an `ubuntu.com` host and those names once failed to resolve for hours (qol-tools/qol#542). apt still verifies packages against Ubuntu's keys.
- The key keeps its trailing 8 hex characters: `cache_prune.py` strips that segment to name the namespace, and keeps the most recently used entry of each ref.
- The restore key is the prefix and the exact key never exists, so the newest set wins; a key that could match exactly would pin every job to one set.
- The runner image is a variable of the runner's shell: `${{ env.ImageOS }}` is empty in a workflow expression, so a shell step writes the key prefix. Never write `ImageOS` to `GITHUB_ENV`: the build cache's `shared-key` reads that expression, and every build cache key would change at once.

### What a build cache entry holds

A cache key is immutable, and the key only changes when a third-party
dependency changes: rust-cache hashes the lockfile's registry and git packages
and ignores workspace versions, so version bumps reuse the same entry. An entry
therefore holds exactly what the main run that saved it compiled, until the
next dependency change.

A release check and a release build compile different units, so a build never
warms a check. The setup action exports `build-cache-hit`; `build-cache.yml`
looks up each `ci-<os>` key on main and, when the exact key misses, compiles
what lint + test and the release build restore, so pull requests and the queue
restore third-party artifacts instead of recompiling every third-party crate.
To put a new kind of artifact into an existing entry, delete that entry by id
and let the next main run save it again: one deliberate cold run for that
namespace.

rust-cache never keeps workspace members or path dependencies, so the vendored
crates under `vendor/` and every registry crate that depends on them compile
again in every job.

### No compiler cache

A compiler cache (sccache) beside the dependency cache hit almost no Rust
compilations on hosted runs: a full main run writes several times its
capacity, and eviction keeps the top of the workspace graph, which changes with
every commit. Before adding one again, measure hits on hosted runs first, and
scope it to crates whose inputs are stable between commits.

## macOS runners

Every macOS job runs on `macos-26-intel`, GitHub's free Intel pool, and a contract test fails a workflow that asks for another macOS label.
The arm64 pool leaves jobs unstarted: GitHub cancels such a job after 15 minutes with no steps and the "was not acquired by Runner" annotation, which failed the merge gate of the whole queue entry (30 of 86 macOS jobs in four days before qol-tools/qol#733).
Versioning candidates and the live test builds cross-compile their arm64 files there (qol-tools/qol#748), so CI runs no test on Apple Silicon.

- rustc leaves an Intel test binary unsigned, and the keyremap helper tests need a signature, so the Intel rows add `-C link-arg=-Wl,-adhoc_codesign` to `RUSTFLAGS` in an expression of its own after the shared one. `ci.yml` and `build-cache.yml` state it identically, because its value is part of the cache key.
- An Intel Mac has no arm64 OpenSSL, which the arm64 build links statically, so the setup action downloads Homebrew's arm64 bottle, checks its checksum and names it in `AARCH64_APPLE_DARWIN_OPENSSL_DIR` whenever `targets` holds `aarch64-apple-darwin`. `brew fetch --bottle-tag` left no arm64 library on the Intel image, so the step reads the bottle's address from Homebrew's formula API. The bottle tag names the image's macOS version; change both together.
- Keep the Intel image on a macOS version the arm64 image also runs. `macos-15-intel` refuses to rename a read-only folder, which `stage_payload` in `libs/dev-env` does, so its payload tests fail there.
- The icon service of the Intel image never answers. A test that asks it for an app icon is ignored on `x86_64`, never given a longer wait.
- `release_candidate.py` maps the job names of runs made before the switch, so a release from such a run still verifies. Renaming a required job needs such a mapping.
- A change of runner, `RUSTFLAGS` or cache namespace lands its `build-cache.yml` half first and alone. A pull request that changes only that file plans no crate, so it lands without compiling, and main saves the new entry before any job needs it. Without a saved entry an Intel job compiles for 40 to over 75 minutes, against the queue's 60-minute check limit. Incident: qol-tools/qol#733 was cancelled at its job limit on an uncached run, and qol-tools/qol#734 saved the entry first.
- After a third-party dependency change the Intel entry takes about an hour to save again. Queue entries that compile on macOS in that window run uncached and can pass the check limit; a pull request sent back then is queued again once the `warm build cache (macos-26-intel)` job of main has saved.

## Merge queue

main merges pull requests through a merge queue (ruleset "main merge queue").
A pull request run of the tests workflow does `cargo check --release`; the
`merge_group` run does the full `cargo build --release` (the batch's tail
entry), so a release-only link error sends the pull request back instead of
landing, unless the queue trusts the entry (below). A push to main that lands a
commit the queue already passed reuses that verdict and compiles nothing; only
a direct push runs the full workflow on main. Org and repo admins bypass the
queue for direct pushes.

The Versioning prepare job pushes its bump commit with a short-lived token of
the `qol-tools-versioning` GitHub App (Contents write, installed on this
repository alone, on the ruleset's bypass list), because the Actions token
cannot bypass a ruleset. The `tag_and_dispatch` job pushes the release tags
with a token of the same app, passed on the `git push` command only (no
credential is stored in its working copy), then dispatches the release
workflows; a tag pushed by an app starts workflows, which is why the release
workflows have no tag trigger (qol-tools/qol#541). Each job mints its token
with `actions/create-github-app-token` from `VERSIONING_APP_PRIVATE_KEY` and
`VERSIONING_APP_CLIENT_ID`, which live only in the `versioning` environment, so
only a run on `main` can read them. No copy of the private key is kept anywhere
else: a lost key is replaced with "New key" on the app's page and set again in
that environment. The repository has no deploy key (qol-tools/qol#538).

The ruleset "release tags" (id 27357020) lets only that app and admins create or
move a tag that matches `*-v*.*.*`, so a workflow token cannot make or move a
release tag, even one a pull request's own workflow grants `contents: write`.
It does not restrict deletion, because `release-prune.yml` deletes old tags with
the workflow token. If a release ever fails at "Create immutable tags" with a
ruleset violation, the app is missing from that ruleset's bypass list.

One gap stays open by plan, not by choice: a pull request that reaches the merge
queue runs its own `ci.yml` there, with whatever token scopes it declares. The
rule that would pin `ci.yml` and `claude-review.yml` to `main` ("Require
workflows to pass before merging") exists only in organization rulesets on
GitHub Enterprise Cloud, and qol-tools is on Free. What such a run
can still do is bounded by the two rulesets, the environments (`versioning`,
`plugin-index` and `github-pages` are limited to `main`) and the index's
provenance checks: it cannot reach `main`, a release tag, a signing key or the
index.

### Main gate

The main gate is the hand-built replacement for that rule (qol-tools/qol#550), and the ruleset requires it.
`main-gate.yml` starts on `workflow_run` of `tests` (`types: [requested]`) and on `issue_comment`, so it always runs main's definition.
It checks out only main's `.github/scripts`, reads the pull request through the API, and passes every event value through `env:`.
`main_gate.py` posts one check, `main gate`, on the pull request head or the merge group commit.
The check passes when no changed file matches `.github/main-gate-paths`, which lists only what decides the `claude review` verdict or the gate itself, the scripts those import (a test walks the imports), and the agent configuration the review job loads from the pull request.
A pull request that changes the tests' own CI (`ci.yml`, its scripts and actions, `.qac`, `.githooks`, `.cargo`, `.config`, toolchain and lint files) needs no owner: main's unchanged reviewer reads that diff, so weakening the tests is the review's to stop (qol-tools/qol#553).
The judges run as `python3 -P` and add their own folder after Python's, so a file planted in `.github/scripts` under a standard module's name is never loaded.
Otherwise the owner must approve the exact head commit with an unedited comment whose whole body is `/gate-approve <40-character sha>`.
When that comment is on the pull request but the check stays red, the comment run was skipped (its trigger needs the body to start with the command, and a pasted leading space breaks that): rerun the gate's run for that head with `gh run rerun <run-id>`, which reads the comment, and never ask the owner to paste again.
`qol pr approve [number]` puts that line for the pull request's current head on the clipboard and opens the comment box (`qol pr help`); it posts nothing itself and needs a terminal on stdin, so only the owner runs it, never an agent: an agent names the command to the owner, and a later push needs it again.
In the queue, every entry at or ahead of this one that touches a protected path needs that approval, and every protected file in the group must equal its approved head's copy.
Anything it cannot verify fails the check.
Only a token of the `qol-tools-gate` app (Checks write) posts the check, minted from `MAIN_GATE_APP_CLIENT_ID` and `MAIN_GATE_APP_PRIVATE_KEY` in the main-only `main-gate` environment; without the client id the job logs its verdict and posts nothing.
The ruleset "main merge queue" requires `main gate` from that app's integration id (5787350), beside `merge gate` and `claude review`, so a check of that name posted by a workflow token does not count.

### Agent account

Agent sessions on the owner's PC sign in to GitHub as `kmrh47-agents` (`gh` and git over https), an account with the Write role and no ruleset bypass.
It opens, pushes, readies and queues pull requests, and it can set secrets and variables, which GitHub allows any Write account.
It cannot edit rulesets, environments or the apps, cannot push to `main` past the queue, and its `/review-override` and `/gate-approve` comments do not count.
Those are owner actions: give the user the link and the exact clicks, or the exact line to post.
The tray's own GitHub sign-in on that PC is still the owner's with the `repo` scope, so the split holds for what agents do by default, not against a session that reads that file.

### Queue trust

A pull request run uploads the base it tested as a `tested-base` artifact.
The `merge_group` plan runs `.github/scripts/queue_trust.py` instead of planning afresh: when the pull request run of the entry's head passed the merge gate and nothing that landed since its tested base reaches a crate it tested, the entry is trusted.
A trusted entry skips check, the registry tool build and, when every OS plan skips, the release build, and the queue gate accepts it; otherwise the entry runs every affected job and the step logs why.
The batch plans a trusted entry's release build against the entry ahead, so its own crates are never release-linked before it lands, and a release-only link error first fails the Versioning candidate build after merge.
That gap is deliberate (#271): trust trades the link for queue time.
`release_candidate.py` refuses a reused, batched queue run whose plan lacks the trust step.
A head pushed and re-armed with `gh pr merge --auto` within seconds can enter the queue before its pull request run exists, so that entry gets no reuse.

### Jobs GitHub never started

GitHub never started a job it cancelled with no steps, no runner and the "was not acquired by Runner" annotation; `unstarted_jobs.py` owns that test, and the release rerun uses it too.
When every failed job of a queue entry's first attempt is such a job, the queue gate posts no failed `merge gate`, so `queue-eject.yml` leaves the entry queued, and the reconcile job of `queue-batch.yml` reruns the run's failed jobs once (`rerun-failed-jobs`).
A job that ran and failed, a second attempt, or jobs that cannot be read fail the gate as before.
A failed pull request run of `tests` or `live test` is rerun the same way by `pull-rerun.yml` (`pull_rerun.py`), at most twice: only when every failed job besides `merge gate` never started, the branch belongs to this repository, and its head is still the run's commit.
The rerun has only what is left of the ruleset's check limit, which counts from when the entry was queued.

### Squash subject and owner credit

The squash commit's subject is the pull request title, and `plugin_version.py`
picks the bump from it and from the `* type(scope): ...` lines of the squash
body (`feat` is minor, never patch). Only the subject's scope picks which
units release; `qol-tray:qol-tray-release-flow`, section 1, owns that rule. The plan job's "Squash subject is
conventional" step runs `.githooks/commit-msg` on that subject: it fails the
`merge_group` run and only warns on pull request runs, because a title edit does
not rerun them. See `qol-workflow:commit`, "Pull request titles".
A batch's combined pull request names its originals' scopes in its title, because a title with no scope releases every unit the batch reaches.

Agent sessions commit and open pull requests as `kmrh47-agents`, so the squash commit is that account's, and the owner `KMRH47` is credited on it only through a `Co-authored-by` line.
`.githooks/prepare-commit-msg` writes that line at the end of every commit whose author email is one of the agent account's, and GitHub's squash carries the co-authors of a pull request's commits.
It leaves other authors alone, and a message with no text yet (a commit written in the editor), so closing the editor empty still aborts.
The plan job's "Squash commit credits the owner" step runs `.github/scripts/owner_credit.py`: a pull request run reads the pull request's author and the authors and co-authors of its commits, a `merge_group` run reads the accounts GitHub credits on the commit that lands, and either fails when `kmrh47-agents` is credited and `KMRH47` is not.
The fix for a failed step is a new commit made with `core.hooksPath` set to `.githooks`, such as a merge of main into the branch.

### claude review

The `claude review` verdict job runs the pull request's own `claude-review.yml` and `review_gate.py`, and the ruleset accepts any Actions job named `claude review`.
A pull request that changes either file, or adds a job of that name, therefore judges itself.
Only an org ruleset that requires the workflow from a trusted ref closes that gap.

A `claude review` check judges the head against the base of its run, so a pull request retargeted to main is held: `auto-merge-ready.yml` posts a failed `claude review` check on the head and fails its job with the reason, which the pull request watcher reports.
A rerun reviews the old merge commit again, so close and reopen the pull request, or push a commit.
The review comment records the base it judged, and a follow-up review stands on the last review only when both judged the same base, so the review after a retarget reads the whole pull request.
The verdict fails when the base changed while the review ran, so a review in flight at the retarget cannot pass it.
The newest `claude review` check decides, across check suites.
Residual: a pull request armed before the retarget can enter the queue in the seconds before the failed check lands, and an owner override names a commit, so it carries over a retarget.

## Local verification

These compile nothing, so they may run locally:

```bash
ruby -e 'require "yaml"; YAML.load_file(".github/workflows/release.yml"); puts "ok"'
python3 -m unittest discover -s .github/scripts/tests -p 'test_*.py'
```
