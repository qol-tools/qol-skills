---
name: git-push
description: Use when the user asks to push a repo or branch, or asks you to decide whether to push. Before a direct push to main, squashes iteration chains in the unpushed commits; verifies local branch state, syncs with the remote using git pull --rebase before pushing, and handles divergence safely for the qol workspace repos.
---

# git-push

Use this skill when the user asks to push a branch or update a remote.

## The squash ritual, before a direct push to `main`

Run this before every direct push to `main`, the normal route of qol-skills,
before any verification or pull. A push is the moment iteration becomes
permanent, and it is the last moment the history is still yours to shape.

A pull request branch is not squashed by hand: it may carry work-in-progress and
fix commits, because the merge queue squashes it (`qol-workflow:git-trees`,
"Final delivery invariant"). When and how to push it:
`qol-workflow:qol-monorepo-rules`.

```bash
git log --format="%h %ad %s" --date=format:"%m-%d %H:%M" origin/<branch>..<branch>
```

Read the list and group it. A group is one deliverable that got iterated on: a
`feat` followed by its `fix`es, a chain of `fix`es on the same file or the same
symptom, a `refactor` that only exists to make the next commit work. Six commits
named `fix(launcher): ...` an hour apart are not six deliveries, they are one
delivery and five corrections nobody outside this machine ever needs to see.

Fold each group into one commit whose subject describes the finished behaviour,
not the last correction. Independent deliveries stay separate; do not squash a
monitor fix into a launcher feature because they happen to be adjacent.

```bash
git tag -f backup/pre-squash-$(date +%F)          # recovery point, unpushed history is still rewritable
git rebase -i origin/<branch>                     # pick the group head, fixup the rest
git diff --stat backup/pre-squash-$(date +%F) <branch>   # MUST be empty: squashing changes history, never the tree
```

`git rebase -i` needs a real editor. When none is available, script it:

```bash
GIT_SEQUENCE_EDITOR='cp /path/to/todo.txt' GIT_EDITOR=true git rebase -i origin/<branch>
```

Reword any group head whose subject only described its first attempt. Then
verify the tree is byte-identical to the backup tag, and only then continue with
the verification workflow below. If the diff is not empty, reset to the tag and
start over.

Squash only unpushed commits. Once a commit is on the remote, it stays.

## When to push

In qol-tools repositories and qol-skills, `qol-workflow:qol-monorepo-rules` owns when to push: a branch is pushed to open or update its pull request without asking, qol-skills direct-to-main commits are pushed without asking, and qol-monorepo `main` is pushed only when the user explicitly asks.

In a repository whose own rules say never to push without an explicit ask, never run `git push` or another remote-affecting git command unless the user explicitly asked for a push in the current turn. A request to commit is not a request to push there, and an explicit combined request such as "commit and push" authorizes both operations in the same turn. Keep them as separate commands and verify the commit before pushing; do not require another user round trip between them.

## Mandatory Rule

Each workspace repo runs its own GitHub Actions that commit and push to `main` on their own schedule - version bumps and manifest sync land as bot commits without any local session involved. Concurrent local sessions also commit to `main`.

Because of that, always run `git pull --rebase` before `git push`.

Do not assume `origin/<branch>` is unchanged, even if the local repo looked current a moment ago.

In `qol-monorepo`, apply the mandatory `Cargo.lock` merge-driver contract from
`qol-workflow:git-trees` before the pull/rebase. Never replace the configured
driver with a manual lockfile conflict resolution.

## Match the checkout to the branch

- Direct-to-`main` work belongs in the main clone and is pushed from there. In qol-monorepo it happens only on an explicit ask; in qol-skills it is the default route.
- Feature branches belong in worktrees. Follow `git-trees` for creation and delivery.
- Never push a worktree branch directly to `main`. Deliver it through the documented squash route in the main clone.
- If a main clone is unexpectedly on a feature branch, follow the `git-trees` recovery flow instead of normalizing the mistake.

## Workflow

1. Before a direct push to `main`, run the squash ritual above on the unpushed range. Then check the repository root, branch, upstream, worktree location, and dirty state. Confirm that `main` is in the main clone or that a feature branch is in its worktree.
2. Confirm the requested repository and branch. Call out unrelated dirty changes before any pull, rebase, or push.
3. **Run the repo-native verification workflow first.** In qol-monorepo the build, test and lint gate is CI on the pull request (`qol-workflow:qol-monorepo-rules`, "CI builds and tests"), so steps 3 to 5 do not run there. Elsewhere, if the repo has a native verification command or project script, run that exact workflow before raw tool commands.
4. **Run the CI-equivalent lint and test suite for the affected scope.** Prefer the repository's affected-target planner or documented verification command. For a standalone Rust repo without a more specific workflow, use:
   ```bash
   cargo fmt -- --check
   cargo clippy --all-targets --all-features --keep-going -- -D warnings
   cargo test --all-features
   ```
   `cargo check` or `cargo test` alone is NOT sufficient - clippy is what CI enforces.
   `--keep-going` is mandatory so all errors are reported in one pass.
   If a project-local skill defines a stricter stack, use that stack instead of the generic Rust trio above.
5. If ANY verification command fails, STOP. Fix ALL errors, re-run, and only proceed when everything passes clean.
6. Ensure the checkout is clean, then run `git pull --rebase` for that branch before pushing. If the explicit request included uncommitted work, commit it first as a separate operation.
7. If rebase conflicts occur, stop and report them clearly.
8. Push only after verification (steps 3 to 5, where they run) and the rebase pass cleanly.
9. Fetch immediately after the push and compare `HEAD` with `origin/<branch>`. Release automation may create a version-only descendant commit as soon as the push lands.
10. If the remote is strictly ahead by expected automation commits, run `git pull --ff-only` and verify the checkout is clean and synchronized. If histories diverged or the remote commit is unexpected, stop and report instead of guessing.

**NEVER push based on partial verification. On a direct push to `main`, never fix-commit-push iteratively: get it right locally first, and never push a `feat, fix, fix, fix` chain that should have been one commit.**

## Guardrails

- Force-push follows `qol-workflow:qol-monorepo-rules`, "Never ask whether to push or open a pull request".
- Never discard local changes to make a push succeed.
- If the checkout has unrelated dirty changes, call that out before pulling or pushing.
- If the target is `main`, be especially strict about rebasing first.
- Do not report "pushed and synchronized" until a post-push fetch confirms it.

## Troubleshooting auth failures

If `git push` fails with `Permission to qol-tools/<repo>.git denied to <other-account>` and HTTP 403, the HTTPS credential the git credential helper serves belongs to the wrong GitHub account (typically a work login).

qol-tools remotes on this workstation use HTTPS:

```
https://github.com/qol-tools/<repo>.git
```

Check which account is served (`gh auth status` reports the active GitHub account; `git config --get-all credential.helper` names the helper) and fix that account's credential before retrying. Do not invent an SSH host alias: confirm the canonical remote pattern against an existing qol-tools clone (`git -C <sibling> remote -v`) first.
