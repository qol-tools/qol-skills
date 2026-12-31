#!/usr/bin/env node
/*
 * PreToolUse hook (Bash matcher): block making a branch in, or moving to another
 * branch of, a qol-* repo's MAIN clone (not a worktree).
 *
 * Rule: in qol-tools we develop on worktrees, not feature branches inside the
 * main clone. Branching from main clone leaves the workstation stuck on a
 * feature branch after the PR merges, `qol sync` silently tracks the wrong
 * branch, and the next `qol dev` runs out of date.
 *
 * What counts as such a move is read by the shared hook-kit branch-move.mjs.
 *
 * Bypass: append ` # intentional` to the command (matches the convention used
 * by other qol-workflow hooks).
 */

'use strict';

const path = require('node:path');
const { findMove, worktreeCommand } = require('../hooks/_kit/branch-move.mjs');
const { runGuards } = require('../hooks/_kit/guards.mjs');

const QOL_REPO = /^qol-/;

function denyReason(move, command) {
    return `git branch switch BLOCKED by qol-workflow:branch-deny-checkout-in-main-clone hook.

This command would move the main clone away from main: ${move.root}

Command: ${command.trim()}

qol-tools rule (plugin:qol-workflow:git-trees skill):
  Develop on worktrees, never on feature branches inside the main clone.
  The main clone of every qol-* repo MUST stay on main. Switching it leaves
  the workstation stuck on a feature branch after PR merge — \`qol sync\`
  silently tracks the wrong branch, and \`qol dev\` runs out of date code.

Use a worktree instead, from ${move.root}:

  ${worktreeCommand(move)}
  # work, commit, push, open PR from there

Bypass (rare, e.g. recovery): append \` # intentional\` to the command.`;
}

function answer(payload) {
    if ((payload.tool_name || payload.tool || '') !== 'Bash') return null;
    const command = payload.tool_input?.command;
    if (!command || /#\s*intentional\b/.test(command)) return null;
    const move = findMove(command, payload.tool_input.cwd || payload.cwd || process.cwd());
    if (!move || !QOL_REPO.test(path.basename(move.root))) return null;
    return {
        hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: denyReason(move, command),
        },
    };
}

module.exports = { answer };

if (require.main === module) runGuards([answer]);
