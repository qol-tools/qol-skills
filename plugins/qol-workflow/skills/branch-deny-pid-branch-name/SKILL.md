---
name: branch-deny-pid-branch-name
description: Use when a branch-creation command is blocked with a "looks PID-prefixed" message, or when naming a new qol branch. Blocks PID-prefixed branch names (a lowercase word, a dash and an issue number, like `tray-32-foo`) in any qol-* repo; use ` # intentional` to bypass for genuine one-off PID branches.
---

# branch-deny-pid-branch-name

## The rule

qol worktree branches use topic-led names, never PID-prefixed names such as `tray-32-integration`.
The convention and its reason are owned by `qol-workflow:git-trees`, section "Branch naming".

## What this hook blocks

When the effective cwd has a `qol-*` path component (the monorepo, its worktrees, qol-skills), a branch-creating command fails when the name matches `PID_PATTERN` in `bin/branch-deny-pid-branch-name.cjs` (a lowercase word, a dash, digits, then a dash or the end):

- `git checkout -b <NAME>` / `git checkout -B <NAME>`
- `git switch -c <NAME>` / `git switch -C <NAME>`
- `git worktree add ... -b <NAME>`
- `git branch <NAME>` (positional creation form only)

## What stays allowed

- Topic names: `git checkout -b wasm`, `git switch -c theming`, `git worktree add ../worktrees/wasm/qol-monorepo -b wasm`
- All non-creation git ops: `git checkout main`, `git status`, `git push`, `git branch -d <stale>`, `git branch -m <old> <new>`
- Commands outside any `qol-*` repo
- Genuinely one-off PID branches: append ` # intentional` to the command, e.g.

```bash
git checkout -b tray-99-only-here  # intentional: throwaway bisect branch
```

## Layered with other qol-workflow hooks

- `branch-deny-checkout-in-main-clone` blocks branching inside a main clone.
- `branch-deny-agent-checkout` asks the user to approve every checkout or switch.
- This hook adds the name-shape gate on top of both; `qol-workflow:git-trees` describes all three.
