#!/usr/bin/env node
/*
 * PreToolUse hook (Bash matcher): when Claude is about to run `git commit`,
 * inject the qol-tools `commit` skill content as additionalContext so Claude
 * is reminded of the conventions BEFORE forming the commit message.
 *
 * Proactive half. The kit plugin's commit-guard hook is the reactive half:
 * it blocks commits whose message already contains an AI attribution.
 *
 * Silent on errors — a failing reminder must never block a commit.
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { saidInContext } = require('../hooks/_kit/context.mjs');
const { runGuards } = require('../hooks/_kit/guards.mjs');

const CONTEXT_MARKER = 'REMINDER from pre-commit hook';
const QOL_PATH_COMPONENT = /(^|[\\/])qol-[^\\/]+([\\/]|$)/;

const COMMIT_INVOCATION = /(^|[\s;&|`])git\s+([a-z-]+\s+)*commit(\s|$)/;

function stripFrontmatter(skillContent) {
    const lines = skillContent.split(/\r?\n/);
    let dashCount = 0;
    let bodyStart = -1;
    for (let i = 0; i < lines.length; i++) {
        if (/^---\s*$/.test(lines[i])) {
            dashCount++;
            if (dashCount === 2) {
                bodyStart = i + 1;
                break;
            }
        }
    }
    // Match the bash original: require both delimiters. No frontmatter → empty.
    if (bodyStart === -1) return '';
    return lines.slice(bodyStart).join('\n');
}

function resolvePluginRoot() {
    if (process.env.CLAUDE_PLUGIN_ROOT) return process.env.CLAUDE_PLUGIN_ROOT;
    return path.resolve(__dirname, '..');
}

function answer(payload) {
    if (!QOL_PATH_COMPONENT.test(payload.cwd || process.cwd())) return null;

    const tool = payload.tool_name || payload.tool || '';
    if (tool !== 'Bash') return null;

    const cmd = (payload.tool_input && payload.tool_input.command) || '';
    if (!cmd || !COMMIT_INVOCATION.test(cmd)) return null;
    if (saidInContext(payload, CONTEXT_MARKER)) return null;

    const skillFile = path.join(resolvePluginRoot(), 'skills', 'commit', 'SKILL.md');
    if (!fs.existsSync(skillFile)) return null;

    let skillContent;
    try {
        skillContent = fs.readFileSync(skillFile, 'utf8');
    } catch {
        return null;
    }

    const body = stripFrontmatter(skillContent).trim();
    if (!body) return null;

    const context = `${CONTEXT_MARKER} (plugin:qol-workflow:commit skill):

${body}

Apply these rules to the commit you are about to make. The hard rule on no
AI attribution is enforced by the kit plugin's commit-guard hook; do not test it.`;

    return {
        hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            additionalContext: context,
        },
    };
}

module.exports = { answer, stripFrontmatter, COMMIT_INVOCATION };

if (require.main === module) runGuards([answer]);
