#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const QOL_PATH_COMPONENT = /(^|[\\/])qol-[^\\/]+([\\/]|$)/;
const BLOCK = /<!-- inject:start -->\s*([\s\S]*?)\s*<!-- inject:end -->/;
const FLAG = '.qol-tray-recompile-reminder-off';
const SKILL = path.join(__dirname, '..', 'skills', 'qol-tray-dev-recompile', 'SKILL.md');

function sessionCwd() {
    try {
        return JSON.parse(fs.readFileSync(0, 'utf8')).cwd || process.cwd();
    } catch {
        return process.cwd();
    }
}

function silenced(env = process.env, home = os.homedir()) {
    const dirs = [env.CLAUDE_CONFIG_DIR, path.join(home, '.claude')].filter(Boolean);
    return dirs.some((dir) => fs.existsSync(path.join(dir, FLAG)));
}

function reminderText(skillPath = SKILL) {
    try {
        return BLOCK.exec(fs.readFileSync(skillPath, 'utf8'))?.[1] ?? '';
    } catch {
        return '';
    }
}

function main() {
    if (!QOL_PATH_COMPONENT.test(sessionCwd()) || silenced()) return;
    const context = reminderText();
    if (!context) return;
    const out = { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: context } };
    process.stdout.write(`${JSON.stringify(out)}\n`);
}

module.exports = { reminderText, silenced, BLOCK, FLAG };

if (require.main === module) main();
