---
name: qol-tray-release-flow
description: Use when cutting, tagging, or preparing a release for qol-tray or any plugin release unit in the monorepo, or when release CI does not trigger as expected.
---

# qol-tray-release-flow

This skill defines the release pipeline for `qol-tray` as it lives in the
`qol-monorepo` workspace. `qol-tray` is the host app under `apps/tray`; it
is released as one "release unit" alongside the bundled `plugins/*`.

## 1. Versioning starts from successful CI

- The versioner is the repo-local workflow `.github/workflows/plugin-version.yml`
  ("Version and Release Plugins"), which runs `.github/scripts/plugin_version.py`.
  It is NOT a reusable `qol-cicd` workflow.
- Automatic versioning starts from a completed, successful run of the `tests`
  workflow (`ci.yml`) for a push to `main`. Manual dispatch verifies that the
  selected `main` commit has the same successful source-CI evidence. Red,
  cancelled, incomplete, and non-main runs never produce a release candidate.
- Versioning assigns versions, commits the bump and dispatches one release lane
  per platform (section 3). It builds, tags and publishes nothing.
- A version a bump commit assigned never moves to another commit. A unit is
  planned again only for new releasable commits after that bump, or, once a lane
  posted a failure status for its newest tag, for any commit in its closure.
- The candidates build in the release profile with warnings denied, and CI
  checks the release profile before merge (`qol-project:qol-cicd`, "Merge
  queue"). Release-profile parity is required because debug clippy/tests can
  miss `debug_assertions` and target-specific warnings.
- The script computes a bump per release unit from conventional-commit history
  since that unit's last tag (`feat` -> minor, `fix`/`perf`/`revert` -> patch,
  `!`/`BREAKING CHANGE` -> major; a GitHub `Revert "<title>"` subject counts
  as the title it reverts), counting only commits that touch the unit's
  package or its workspace dependency closure. `plugin_version.py` owns the
  patterns.
- The commit title's scope then picks which of those units release. A scope
  naming workspace members that a release unit builds releases every unit that
  builds a named member, any unit whose own files the commit edits, and any
  unit a changed crate or dependency reaches without reaching a named member.
  `Cargo.lock` and root `[workspace.dependencies]` changes count per changed
  name.
- Shared build config (`rust-toolchain`, `.cargo/`, the root profile, patch and
  workspace settings) releases every unit whatever the scope says. Unscoped
  commits, umbrella and unknown scopes, and scopes naming only members no unit
  builds (`fix(cli)`) keep the path rule.
- Only the title sets the scope. The `* type(scope):` lines of a squash body
  count for whether a commit releases and for the bump, never for the scope.
- A shared-lib change scoped to one unit reaches the lib's other dependents only
  at their next release, and their notes never list it. To ship it to every
  dependent now, name the lib too: `fix(explorer,gpui)`.
- `.githooks/pre-push` counts the same way and rejects a direct push to `main`
  that releases half or more of the units; `QOL_ALLOW_WIDE_RELEASE=1` overrides
  it, and only the owner approves that.
- A change to this rule or to the scope list plans again every commit since
  each unit's last tag, so units it skipped can release together. Run
  `python3 .github/scripts/plugin_version.py` first to see the plan.

## 2. Release units (plugins + the host)

- Each plugin under `plugins/*` that carries a `plugin.toml` is a release unit.
- The host app `apps/tray` is also a release unit. It has Cargo metadata
  only and NO `plugin.toml`. Never add one - that contaminates plugin semantics.
- To force one unit's release, dispatch `plugin-version.yml` with the
  `plugin_id` input (for the host, `qol-tray`).

## 3. One release lane per platform, exact candidate before tags

- The versioner stages `Cargo.lock`, `plugins/*/Cargo.toml`,
  `plugins/*/plugin.toml`, and `apps/tray/Cargo.toml`, then commits them as
  the literal message `chore(plugins): bump plugin versions` and pushes.
  The tests workflows skip commits with exactly that prefix.
- It then dispatches `release-lane.yml` once per platform with the bump commit
  and the tags. No lane waits for another platform: each one releases as soon as
  it is ready, and a platform that fails holds back only itself.
- A lane first checks its input: it runs on main only, the candidate is on main
  and not older than the lanes, and no tag is taken by another commit or already
  attested. It then waits for the core checks and its own platform's tests on
  the source commit.
- It builds each target in the release profile. `.github/scripts/release_candidate.py`
  derives plugin targets from each `plugin.toml`, and uploads the files as
  `dist-<tag>-<target>` artifacts (kept for the `retention-days` the workflow
  sets) with machine-readable plan and build reports.
- It attests with a commit status `qol/release-candidate/<tag>/<os>` on the
  exact commit, and refuses unless every planned candidate of its platform has a
  passing build report. Then it creates the tags, or confirms them at the same
  commit, and dispatches the publish workflows. Tags are `<plugin-id>-vX.Y.Z`
  for plugins and `qol-tray-vX.Y.Z` for the host.
- Two lanes can create the same tag at once: after a refused push a lane accepts
  every tag that points at its commit and pushes the rest. A tag on another
  commit fails the lane.
- A failed lane posts failure statuses on its unattested tags and opens or
  comments on the issue "<os> release is red on main". Close that issue by hand
  after a later lane released: a green test run does not mean it did.
- When a lane failed because its platform's tests failed, and a rerun of the
  tests turned green, use "Re-run failed jobs" on the lane. Versioning does not
  dispatch it again, and "Re-run all jobs" drops the tags it already attested.
- Never move or reuse a failed tag. Land the fix and cut the next version.

## 4. Release trigger and exact-SHA gate

- The release workflows start only from a dispatch; none has a tag trigger
  (qol-tools/qol#541). A lane pushes the tags with a token of the
  `qol-tools-versioning` app and then dispatches:
  - `release.yml` for each plugin tag, for its own platform;
  - the host publish for its own platform, called inside the lane;
  - `qol-tray-release.yml` for a `qol-tray-v*` tag, the GitHub download page,
    which goes on only once all three platforms are attested.
- Pushing a tag by hand starts nothing. A manual plugin release names the tag
  and the platform: `gh workflow run release.yml --ref <tag> -f tag=<tag> -f os=<os>`.
  The host's is `gh workflow run qol-tray-release.yml --ref main -f tag=<tag>`.
- Each workflow first requires the tag's successful status for its platform on
  the exact checked-out commit, posted by `github-actions[bot]` and pointing at
  a release lane run on `main`. A green status from another commit, release
  unit, platform, author or run is not accepted.
- They then download that run's `dist-<tag>-*` artifacts and refuse a missing
  target or platform. None rebuilds anything.
- A tag made before the lanes keeps its old check: one status per tag from a
  Versioning run. Its workflow file is the one at the tag, which takes no
  platform and publishes the version whole.
- The job that attests files runs on the same kind of machine as the build and
  refuses when the build report says otherwise, so files built on the owner's
  machine cannot be attested while it is off.

### Plugin releases per platform

- `release.yml` pushes the registry tag `<id>-vX.Y.Z-<os>`. The index also reads
  the older form without a platform, and that one wins.
- The index lists a version under `plugins` once every platform its
  `plugin.toml` declares has uploaded, and under `partial.<id>.<os>` until then.
  Readers take their platform's view (`IndexDocument::for_os`); a tray that does
  not know `partial` sees only complete versions.
- Uploads of one version join only when source revision, `plugin.toml`, plugin
  tree and every shared file name agree. Otherwise the whole version is left
  out, also for a platform listed before, and the index run fails after
  publishing the rest.
- Retention keeps the newest complete versions and, per platform, the newest
  partial ones, so one platform's releases never push out another's.
- A profile pin with no build for this platform is replaced on this device by
  the platform's newest version that has one. The pin stays in the plugin lock,
  and the substitute is noted in the device-local `plugin-held-pins.json`.
- The index drops `--deny-self-hosted-runners` only for Linux files, by the
  names `plugin.toml` declares for Linux. Repository, signing workflow and
  source ref stay pinned everywhere.

## 5. Host release logic and artifacts

- The host is built and packaged by the release lanes' candidate jobs;
  `qol-tray-release.yml` only verifies and publishes. It is NOT a thin caller
  to `qol-cicd`.
- Linux: a `.deb` (cargo-deb) plus `qol-tray-linux-<arch>.tar.gz`, both listed in the plugin index.
  A tray that dpkg owns updates itself from the `.deb`, checked against the signed index and installed with apt after the password window; any other install takes the archive.
  Both files are therefore part of the update path: a release without the `.deb` offers no update to Debian installs.
- macOS: a universal (aarch64 + x86_64) `.app` bundle, ad-hoc codesigned
  (`codesign --sign -`), shipped as `qol-tray-macos-universal.tar.gz`. macOS is
  always built; there is no Apple-signing-secret gate and no `.dmg`.
- A final job publishes a GitHub Release for the tag with generated notes,
  filtered by `release_notes.py` to the pull requests that counted toward the
  tray. When that planning fails, the step warns and lists every pull request.
- CI, candidate, and release jobs have explicit timeouts. A timeout is a
  circuit breaker; repair a repeatedly hanging test or build instead of merely
  raising the limit.

## 6. Operator notes

- Versioning is Cargo-manifest based, not npm.
- Prefer the automated push-to-`main` path (or a `plugin_id` dispatch) over
  hand-tagging locally.
- If `qol-tray` stops releasing, check that the script still discovers it as a
  release unit (`python3 .github/scripts/plugin_version.py` prints the plan) and
  that the bump commit still stages `apps/tray/Cargo.toml`.
- Candidate plan, build, source-CI, and attestation reports are retained as
  workflow artifacts. Use them before reconstructing a failed run from logs.
- Re-running a release by dispatch works while the candidate's `dist-*`
  artifacts exist. An older tag cannot be republished from its candidate; cut
  the next version instead.
