---
name: qol-tray-data-migrations
description: >-
  Use when a qol-tray release breaks the on-disk config layout or cloud-backed user data,
  when adding a new migration between releases, or when debugging missing, duplicated,
  or stomped user data after startup. Defines the two-phase sliding-window migration
  pattern in the monorepo qol-migrations crate: PreFlight runs synchronously before
  any feature reads config, PostAuth runs asynchronously after GitHub auth loads,
  and old migrations are pruned once they fall outside the supported upgrade window.
---

# qol-tray-data-migrations

The crate's own design note, `libs/migrations/docs/design.md` in qol-monorepo,
explains why the crate exists, why it is a library and not a service, and the
lesson behind each pitfall guard. This skill holds the rules an agent applies.

## Where things live

- Crate: `libs/migrations/` (package `qol-migrations`), with the registries, runners, `OLDEST_SUPPORTED` and the support gate in `src/lib.rs`.
- Host boot orchestration: `apps/tray/src/app/`.
- Host post-auth facade: `apps/tray/src/migrations/`; auth/session owners call this facade after credentials become available.
- Standalone binary: `apps/tray/src/migrate/main.rs` (`qol-tray-migrate`), which shares the registries and implementations with the daemon.

## Cargo dependency form

qol-tray consumes qol-migrations through the workspace dependency, always: the
root `[workspace.dependencies]` declares `qol-migrations = { path = "libs/migrations" }`
and `apps/tray/Cargo.toml` uses `qol-migrations.workspace = true`.

Do not replace this with `git = "..."`, `branch = "..."`, or a stale sibling path such as `../qol-migrations`. In the monorepo layout, `libs/migrations` is the source of truth and Cargo.lock should resolve it as a path workspace crate.

## Two-phase boot model

Two phases, two runtime contracts.

- **PreFlight** (`qol_migrations::run_pre_flight`) - sync, file-only. No network, no auth, no daemon. Runs BEFORE any feature module reads config and before housekeeping. Used for on-disk format / layout changes.
- **PostAuth** (`qol_migrations::run_post_auth` with a `MigrationContext`) - async, network-aware. Runs AFTER the GitHub auth token loads. Used for backend swaps (gist to repo) and recovery of cloud-stored data.

Both take the host's version (`env!("CARGO_PKG_VERSION")` of qol-tray, never of the lib), share the same journal, lock, and registry machinery, and each runner only invokes migrations of its phase. Where each call sits in boot: `qol-tray:qol-tray-rust`, "Boot path: phases and ordering".

## Sliding-window release migrations

- One migration per breaking release. Folder-per-migration.
- The supported window is owned by `OLDEST_SUPPORTED` and the registered chain. Installs below it refuse to start with an upgrade-first error; never copy the window length into prose.
- Aged-out migrations are deleted in the same commit that introduces a new one. No amassing.

## Pitfall guards (encoded in the crate, do not bypass)

The lesson behind each is in `docs/design.md`, "Pitfall guards".

- **Strict in-order chain.** Apply in registry order, period.
- **`OLDEST_SUPPORTED` refuses old installs** instead of fake-stamping the journal.
- **Per-step `.done` journal via rename-into-place** at `config_dir/migrations/applied/<name>.done`. Crash recovery consults the journal, not the filesystem shape.
- **fs4 exclusive lock on `config_dir/.migration-lock` for both phases.**
- **Install-id sentinel on remotes.** `MarkerFile { install_id, profile_id, schema_version }` written and verified before reading or writing any cloud-stored data; aborts if the marker disagrees.
- **Backend abstraction (`trait GistStore`).** `MemoryGistStore` for tests, `GitHubGistStore` for production. Never mock at the HTTP layer; swap the backend.
- **Cross-OS portability helpers.** NFC profile-name normalization, `.gitattributes` LF enforcement, path separator normalization.

## Folder ownership

The crate root owns traits, phase registries, runners, and the support gate.
Shared journal/lock/sentinel/portability helpers live in named capability
modules. Each registered migration owns a versioned feature directory; discover
the maintained migration set from the registries rather than a tree copied into
this skill. Large migrations may own paired before/after fixtures under the
fixture root.

## Adding a new migration

1. **Pick the trait.** `FileMigration` for on-disk changes (sync, PreFlight). `CloudMigration` for anything touching a remote (async, PostAuth, gets `MigrationContext`). A release needing both ships two migrations.
2. **Folder-per-migration default.** `mkdir src/vN_to_vNplus1_<short_name>/` and create `mod.rs`. Aux files (transforms, schema converters, split tests) live in the same folder so pruning is a single `rm -rf`.
3. **Register it.** Append to `PreFlightRegistry::current()` or `PostAuthRegistry::current()` in `src/lib.rs`. Registry order is application order; never reorder.
4. **Tests.** Cover both `applies()` paths (true AND false) and a full `migrate()` round trip asserting archive contents and resulting config-dir or remote state. Cloud migrations use `MemoryGistStore`. Inline tests in `mod.rs` until ~150 lines, then split into `tests.rs`.
5. **Prune.** If this release pushes a migration outside the supported window, `rm -rf src/vN_oldest/ fixtures/vN_oldest/` in the same commit. Drop the entry from the registry. Bump `qol-migrations` minor version.

## Migration collision policy: same-content drop, different-content `.legacy`

When a file migration moves `src` to `dst` and `dst` already exists, never silently delete `src`. Apply this three-branch rule:

- **`dst` is not a regular file**: error (something is wrong; refuse to proceed).
- **`dst` exists and is bit-identical to `src`**: remove `src` as redundant. No `.legacy` sidecar - the data is preserved at `dst` and a sidecar would be clutter.
- **`dst` exists and differs from `src`**: rename `src` to `<src_name>.legacy`. Leave `dst` untouched. A stale `<src_name>.legacy` from an interrupted prior run is replaced (renaming over it is intentional, not a bug).

This policy applies to every file migration that moves existing user data; see the migrations registered in `PreFlightRegistry::current()` for live examples. Future migrations of that shape MUST follow it. The `MigrationReport.archived` list contains only fresh src-to-dst moves; collision archives do not appear there - downstream consumers count `archived.len()` as the number of files newly placed, not the number of files touched.

## Recovery branches narrow to the bug signature, not its effect

When the gate (`OLDEST_SUPPORTED` reject) needs a recovery branch for an in-flight bug - some installs already shipped with a broken version stamp and the gate now refuses to let them upgrade - the branch must match the **signature** of that bug, not the **effect**.

The motivating incident: a bug in qol-migrations wrote `env!(CARGO_PKG_VERSION)` from the lib crate itself (`0.1.0`) instead of the host's version. On the next boot, the gate saw `0.1.0`, decided it was below `OLDEST_SUPPORTED`, and refused to start. The first recovery branch accepted **any** install below `OLDEST_SUPPORTED` when the host version was current, which silently auto-upgraded real legacy installs (`major >= 1`, below `OLDEST_SUPPORTED`) past the gate they were meant to hit.

The narrow form, `reject_if_below_oldest_supported` in `libs/migrations/src/lib.rs`, recovers only `parse_semver(installed).0 == 0`, the signature of the env-macro bug, and only when the host version is at or above `OLDEST_SUPPORTED`. Real legacy installs with `major >= 1` still hit the reject branch and get the upgrade-first message.

Test the boundary in both directions. The same recovery condition has to round-trip through both PreFlight and PostAuth runners (both consult the same gate).

- Every signature-matching stamp is auto-recovered: any `0.x.y` value the env-macro could have produced.
- Every signature-not-matching legacy install (`major >= 1`, version below `OLDEST_SUPPORTED`) is still rejected with the right diagnostic. The error message must include the installed version and the `OLDEST_SUPPORTED` constant value.

A reviewer who asks "why isn't this a one-line check on `installed < OLDEST_SUPPORTED`?" wants the wider form. The answer is the major-greater-than-or-equal-to-one rejection test, which would fail under their proposal. Point them at the test.

When the in-flight bug is fully aged out of the install base (no `major == 0` stamps left in the wild), delete this recovery branch in the same commit that prunes the migration that introduced it. Do not let recovery branches accumulate.

## Why one crate

Interweaved per-feature "if old format do X" checks rot every feature, and PreFlight runs before any daemon exists to call: `docs/design.md`, "Why this crate exists" and "Why a separate crate, not an HTTP service".
