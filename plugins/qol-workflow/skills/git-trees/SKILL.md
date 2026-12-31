---
name: git-trees
description: Use whenever modifying files, creating commits, or creating, switching, or branching in the qol-monorepo or qol-skills repo. Defines completion-as-commit, the mandatory Cargo.lock merge driver, the worktree-and-PR route every qol-monorepo change takes, qol-skills direct-to-main commits, and final squash delivery.
---

# git-trees

Use this skill whenever work modifies a qol repo, and any time a change is made on a branch other than `main`.
The qol-tools workflow is **worktrees-only**: the main clone MUST stay on `main` forever.
Feature branches live in dedicated worktree directories.

## The hard rule (read this first, every time)

**In qol-monorepo, every change gets a worktree and a PR** (`qol-workflow:qol-monorepo-rules`, first section). Tests, configs, hooks, doc fixes, lockfile bumps, normal fixes, refactors, and features all start on a branch in a new worktree and land on `main` through a pull request.

**Never commit to qol-monorepo `main` directly** unless the user explicitly asks for a direct-to-main change, or you asked and they approved it for this change. Approval covers that one change, not the next.
A commit on its local `main` is the mistake this rule exists to prevent; create the worktree before the first edit.

**qol-skills commits direct to `main`** in its main clone. No worktree, no PR, unless the user asks for one.

**NEVER `git checkout -b`, `git checkout <other-branch>`, `git switch -c`, or `git switch <other-branch>` inside a qol main clone.**

The branch-switch ban is enforced by the `branch-deny-checkout-in-main-clone` PreToolUse hook. It reads branch moves with the shared `kit-src/hook-kit/branch-move.mjs`, the same reader the general `branch-switch-guard` plugin uses.
It exists to keep the main clone on `main` so `qol sync` and `qol dev` see fresh code.
Work happens in worktrees, so the main clone never needs to switch branches.

## Cargo.lock uses a mandatory merge driver

In `qol-monorepo`, never resolve a root `Cargo.lock` conflict by hand, choose
ours/theirs, or discard one side. The lockfile is derived from the workspace
manifests and has a repository-owned auto-resolution contract:

- `.gitattributes` assigns `/Cargo.lock` to `merge=cargo-lock`.
- `qol setup` registers `merge.cargo-lock.driver` as
  `.githooks/cargo-lock-merge %O %A %B %P` in the clone's Git config.
- The driver keeps a candidate lockfile and asks Cargo to reconcile it against
  the already-merged workspace manifests.

Before a pull, rebase, merge, or cherry-pick that can touch `Cargo.lock`, verify
the contract rather than assuming another agent or clone configured it:

```bash
git check-attr merge -- Cargo.lock
git config --get merge.cargo-lock.driver
```

The first command must report `Cargo.lock: merge: cargo-lock`; the second must
report `.githooks/cargo-lock-merge %O %A %B %P`. If the config is absent or
different, run `qol setup` from the monorepo checkout before starting the Git
operation. After the driver runs, use the repository verification workflow to
prove the regenerated lockfile matches the merged manifests.

## Completion means committed

A task that modifies repository files is not complete until the changes owned by that task are committed locally. Create the scoped commit without waiting for a separate user prompt unless the user explicitly asks to leave the work uncommitted or inspect the diff first. The build and test gate follows `qol-workflow:qol-monorepo-rules`, section "CI builds and tests": in qol-monorepo it is CI on the pull request, elsewhere it runs locally with real output before the commit.

- Stage only the task's files or hunks; preserve unrelated dirty work.
- When hunk-staging a shared generated file or lockfile, validate the exact index tree independently; a passing dirty worktree does not prove the commit is self-consistent.
- Create one coherent commit in each affected repository.
- If a safe commit is blocked, report the blocker instead of claiming completion.
- When to push follows `qol-workflow:qol-monorepo-rules` ("Never ask whether to push or open a pull request", "No pushing to main unless asked") and `qol-workflow:git-push`.

Follow `qol-workflow:commit` for message and hook rules before invoking `git commit`.

### Why

- The main clone is what `qol sync` and `qol dev` operate on. If it sits on a stale feature branch, sync silently tracks the feature branch while `main` quietly drifts behind, and the next `qol dev` runs against out-of-date code.
- After a PR merges with `--delete-branch`, the local feature branch in the main clone becomes orphaned - its remote tracking branch is gone, but the working tree is still checked out on it.
- Worktrees are cheap and isolate this entirely. The main clone stays pristine.

### What the main-clone hook allows

- `git checkout main` / `git checkout master` / `git switch main`
- File restores: `git checkout -- <files>`, `git checkout .`, `git checkout <ref> -- <files>`, `git checkout <file>`
- Revisions: `git checkout HEAD~1`, a SHA, a tag, `origin/main`, `--detach`
- Anything in a linked worktree or in a clone under the system temp folder
- Any command suffixed with ` # intentional` (rare recovery path; document why in the same turn). `branch-switch-guard` does not read that suffix

## qol-monorepo: worktree and PR by default. Direct-to-main only on an explicit ask.

The user set this on 2026-10-08 for qol-monorepo: "always create worktrees and PRs - never directly to main unless specifically asked to do so or with approval". It does not apply to qol-skills, which commits direct to `main`.
CI and the merge queue gate every change before it reaches `main`, and the PR is where the qol-code-review bot reviews it.

- **Default route:** worktree branch, commit, push the branch, open the pull request and take it to the merge queue as `qol-workflow:qol-monorepo-rules` says ("Every pull request merges itself", "Every pull request is watched until it merges").
- **Direct route:** only when the user explicitly asks for a direct-to-main change in the current request, or approves your question for this change. A request to "commit" or "push" alone is not that ask.
- Do not ask for direct-to-main approval to save time; the PR route is the default, not the fallback.

### Bundled commits are fine in one PR

Tests + a small refactor that makes them testable, in the same atomic commit, is fine.
Atomic-commit rule still holds (one logical change per commit, repo always green).

## Final delivery invariant

**A worktree branch is a staging area, not the contribution unit.** It may contain many WIP, review, or fixup commits while the user and agents iterate. Before it reaches `main`, bring the branch diff into the local main clone as **one polished conventional commit** unless the user explicitly asks for multiple delivered commits.

This applies to both routes:

- **PR route (default):** open the pull request from the worktree branch and land it as `qol-workflow:qol-monorepo-rules` says ("Every pull request merges itself", "Every pull request is watched until it merges"); the merge queue squashes it. Do not merge-commit or rebase-merge the branch stack into `main`.
- **Direct route (explicit ask only):** from the main clone, `git merge --squash <feature-branch>`, commit, then push `main`. Never push `HEAD:main` directly from the worktree.

If an agent thinks a worktree should land as multiple commits, it must ask first and name the independently revertible deliveries.

After the squashed feature lands on `main`, clean up: delete the remote feature branch if it exists, delete the local feature branch if it lingers, and remove the worktree directory.

The direct route always pushes from the main clone, not from the worktree.
This keeps local `main` and `origin/main` moving together and prevents a worktree push from stranding unpublished commits.

## Layout

Worktrees live in a `worktrees/` directory next to the main clone, one feature directory each:

```text
<parent>/qol-monorepo/                          # main clone, always on main
<parent>/worktrees/<feature>/qol-monorepo/      # worktree on branch <feature>
```

`<feature>` matches the branch name exactly, with no `fix/`, `test/` or other prefix.
`qol dev <feature>` finds the worktree to build by its branch name, in qol-tray and every sibling repo, so a worktree whose folder or branch differs is one it cannot find.

`worktree-deny-divergent-layout` enforces this layout in qol-monorepo. Before a Bash call it denies:

- `git worktree add` whose path is not `<parent of the main clone>/worktrees/<feature>/qol-monorepo`, or whose branch is not `<feature>`: a `-b`/`-B` name that differs, an existing branch named as the commit-ish that differs, and an add with no branch and no `--detach`, since git then names the branch after the folder, `qol-monorepo`
- `git worktree move` to a path outside the layout, or into a folder that does not match the worktree's branch
- `git branch -m`/`-M`, `git checkout -b`/`-B` and `git switch -c`/`-C` that put a layout worktree on a branch other than its folder name
- the `EnterWorktree` tool creating a worktree from a qol-monorepo session (it puts it in `.claude/worktrees/<name>`; passing `path` to enter an existing worktree is allowed), and the Agent tool with `isolation: "worktree"` from one

It follows `cd` prefixes and `git -C`, reads quotes, skips comments and heredoc bodies, and expands variables assigned earlier in the same command, never ones from the environment. A path it cannot resolve, such as one built from `$(...)` or an environment variable, is denied: spell it out. A detached worktree (`--detach`, or a SHA or `origin/<branch>` as the commit-ish) only has to be at a layout path. A command ending in ` # intentional` passes, for a layout the user asked for.
Incident (2026-11-01): a switchboard fork created worktrees under `Git/qol-monorepo-worktrees/<name>` on branches `fix/pr-try-keeps-tray-path` and `test/pr-try-tray-live`, and `qol dev pr-try-tray-live` then failed with "no worktree for `pr-try-tray-live` in qol-tray or any sibling repo".
Residual: a worktree made by a script, an editor or a Bash call whose cwd and `-C` are both outside qol-monorepo is not seen, a plain `git checkout <existing-branch>` inside a layout worktree is not checked, and an Agent with `isolation: "worktree"` launched from a session outside qol-monorepo is not held.

## Branch naming

- Pick names that are **short, stable, and topic-led** (`wasm`, `theming`, `sync-v2`).
- **Do NOT use PID-prefixed branch names** (`tray-32-integration`). The `branch-deny-pid-branch-name` hook blocks them. `qol dev <worktree>` selects the dev build by branch name, and a topic outlives any single issue or PR.

## Creation flow, concretely

```bash
git -C /path/to/qol-monorepo worktree add ../worktrees/sync-v2/qol-monorepo -b sync-v2
cd /path/to/worktrees/sync-v2/qol-monorepo
# ... edit and commit freely while iterating ...
```

A relative path after `git -C <main clone>` resolves against the main clone, so `../worktrees/<feature>/qol-monorepo` lands next to it.

Delivery through a pull request (the default) starts with `git push -u origin $FEAT` and follows `qol-workflow:qol-monorepo-rules` from `gh pr create` on; the title follows `qol-workflow:commit`.

After it merges, `git worktree remove ../worktrees/$FEAT/qol-monorepo` from the main clone and `git branch -D $FEAT` if the local branch lingers.

Direct delivery, only when the user explicitly asked for a direct-to-main change:

```bash
git status --short          # worktree must be clean; commit/stash first if not
cd $ROOT                    # back to the main clone
git status --short          # main clone must be clean too
git pull --ff-only origin main
git merge --squash $FEAT
git commit -m "feat: one polished summary"
git push origin main        # only when the user asked for a push
git push origin --delete $FEAT   # if a remote branch exists
git worktree remove ../worktrees/$FEAT/qol-monorepo
git branch -D $FEAT         # if the local branch lingers
```

The branch existed only as a delivery vehicle; nothing references it after the push.
If the squash merge conflicts, stop and resolve the merge in the main clone; do not delete the worktree until `main` has been pushed successfully.

## Recovery: the main clone is already on a feature branch

If you discover the main clone is on a non-main branch:

```bash
git stash --include-untracked   # only if dirty
git checkout main
git pull --ff-only
git stash pop                   # if you stashed
git branch -D <orphan-branch>   # if the merged branch lingers
```

If the work on the feature branch was unmerged and worth saving, push it first to a remote, then create a worktree at the same branch and continue work there.

## Do Not

- Do not mix unrelated feature branches in the same feature directory.
- Do not branch from the main clone to "save time". The hook will block you, and the recovery cost is higher than the worktree-add you avoided.
