'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HOOK = path.join(__dirname, '..', 'bin', 'check-qol-arch-code.cjs');

function place(root, relative, content) {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (content !== undefined) fs.writeFileSync(file, content);
    return file;
}

function workspace(files = {}) {
    const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qac-added-')), 'qol-monorepo');
    fs.mkdirSync(path.join(root, '.git'), { recursive: true });
    for (const [relative, content] of Object.entries(files)) place(root, relative, content);
    return root;
}

function run(payload) {
    const result = spawnSync(process.execPath, [HOOK], { input: JSON.stringify(payload), encoding: 'utf8' });
    return { status: result.status, stderr: result.stderr };
}

function writeHook(file, content) {
    return run({ tool_name: 'Write', tool_input: { file_path: file, content }, cwd: path.dirname(file) });
}

function editHook(file, oldText, newText) {
    return run({
        tool_name: 'Edit',
        tool_input: { file_path: file, old_string: oldText, new_string: newText },
        cwd: path.dirname(file),
    });
}

module.exports = { HOOK, place, workspace, writeHook, editHook };
