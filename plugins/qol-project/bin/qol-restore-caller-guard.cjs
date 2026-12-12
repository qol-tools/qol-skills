'use strict';

const fs = require('node:fs');
const path = require('node:path');
const serde = require('./rust-serde.cjs');
const added = require('./rust-added.cjs');

const VERBS = ['restore', 'release', 'revert', 'undo', 'rollback', 'unwind'];
const RESTORE_FN = new RegExp(`\\bpub(?:\\s*\\([^)]*\\))?\\s+(?:(?:const|async|unsafe|extern(?:\\s+"[^"]*")?)\\s+)*fn\\s+((?:${VERBS.join('|')})(?:_\\w+)?)\\b`, 'g');
const SKIPPED_DIRS = new Set(['target', 'vendor', 'third_party', 'node_modules']);
const USE_ITEM = /\buse\s[^;]*;/g;
const sourcesByRoot = new Map();

function workspaceRoot(filePath) {
    let dir = path.dirname(filePath);
    for (;;) {
        if (fs.existsSync(path.join(dir, '.git'))) return dir;
        const parent = path.dirname(dir);
        if (parent === dir) return null;
        dir = parent;
    }
}

function rustFiles(dir) {
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
        return [];
    }
    return entries.flatMap(entry => {
        if (entry.name.startsWith('.')) return [];
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (SKIPPED_DIRS.has(entry.name) || fs.existsSync(path.join(full, '.git'))) return [];
            return rustFiles(full);
        }
        return entry.isFile() && entry.name.endsWith('.rs') ? [full] : [];
    });
}

function workspaceSources(root) {
    if (!sourcesByRoot.has(root)) {
        sourcesByRoot.set(root, rustFiles(root).map(file => {
            try {
                return { file, text: fs.readFileSync(file, 'utf8') };
            } catch {
                return null;
            }
        }).filter(Boolean));
    }
    return sourcesByRoot.get(root);
}

function productionCode(file, text) {
    if (serde.isTestFile(file)) return '';
    const { skeleton } = serde.lexRust(text);
    return serde.blankSpans(skeleton, serde.testSpans(skeleton)).replace(USE_ITEM, match => match.replace(/[^\n]/g, ' '));
}

function uses(code, name) {
    const mention = new RegExp(`(?<![\\w])${name}(?![\\w])`, 'g');
    const definition = new RegExp(`\\bfn\\s+${name}(?![\\w])`, 'g');
    return (code.match(mention) || []).length - (code.match(definition) || []).length;
}

function calledInProduction(root, file, code, name) {
    if (uses(code, name) > 0) return true;
    return workspaceSources(root).some(source => source.file !== file
        && source.text.includes(name)
        && uses(productionCode(source.file, source.text), name) > 0);
}

function scan(file, content) {
    const code = productionCode(file, content);
    const candidates = [...code.matchAll(RESTORE_FN)];
    if (candidates.length === 0) return [];
    const root = workspaceRoot(file);
    if (!root) return [];
    return candidates
        .filter(match => !calledInProduction(root, file, code, match[1]))
        .map(match => ({
            key: `uncalled:${match[1]}`,
            line: added.lineAt(code, match.index),
            text: `pub fn ${match[1]} restores state, but no production code in the workspace calls it; only tests do, or nothing does`,
        }));
}

function newViolations(file, baseline, content) {
    return added.addedViolations(file, baseline, content, scan);
}

module.exports = { newViolations, formatViolations: added.formatViolations };
