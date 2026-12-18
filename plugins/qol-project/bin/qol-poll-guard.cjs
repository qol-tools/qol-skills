'use strict';

const fs = require('node:fs');
const path = require('node:path');
const serde = require('./rust-serde.cjs');
const added = require('./rust-added.cjs');
const motion = require('./qol-motion-guard.cjs');

const REGISTRY = path.join('.qac', 'polls.json');
const WAITS = [
    { kind: 'sleep', pattern: /(?<![\w.])((?:[A-Za-z_]\w*\s*::\s*)*sleep(?:_until|_ms)?)\s*\(/g },
    { kind: 'timer', pattern: /\.\s*(timer)\s*\(/g },
    { kind: 'timer', pattern: /\b((?:[A-Za-z_]\w*\s*::\s*)*Timer\s*::\s*(?:after|interval|at))\s*\(/g },
    { kind: 'interval', pattern: /\b((?:[A-Za-z_]\w*\s*::\s*)*time\s*::\s*interval(?:_at)?)\s*\(/g },
    { kind: 'park', pattern: /(?<![\w.])((?:[A-Za-z_]\w*\s*::\s*)*park_timeout(?:_ms)?)\s*\(/g },
];
const DEFINITION = /\bfn\s+$/;
const registries = new Map();

function workspaceRoot(file) {
    let dir = path.dirname(path.resolve(file));
    for (let i = 0; i < 32; i++) {
        if (fs.existsSync(path.join(dir, '.git'))) return dir;
        const parent = path.dirname(dir);
        if (parent === dir) return null;
        dir = parent;
    }
    return null;
}

function registry(root) {
    if (!root) return [];
    const file = path.join(root, REGISTRY);
    let stamp;
    try {
        stamp = fs.statSync(file).mtimeMs;
    } catch {
        return [];
    }
    const cached = registries.get(file);
    if (cached && cached.stamp === stamp) return cached.allow;
    let allow = [];
    try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        allow = (parsed.allow || []).filter(item =>
            typeof item.path === 'string' && typeof item.text === 'string' && item.text.trim() !== ''
            && typeof item.why === 'string' && item.why.trim() !== '');
    } catch {
        allow = [];
    }
    registries.set(file, { stamp, allow });
    return allow;
}

function squeeze(text) {
    return text.replace(/\s+/g, '');
}

function allowed(allow, relative, shown) {
    return allow.some(item => item.path === relative && shown.includes(squeeze(item.text)));
}

function scan(file, content) {
    const source = serde.production(file, content);
    if (!source) return [];
    const code = source.skeleton;
    const spans = motion.drawingLoops(code).map(loop => [loop.open, loop.close]);
    if (spans.length === 0) return [];
    const relative = added.repoPath(file);
    const allow = registry(workspaceRoot(file));
    const found = [];
    for (const { kind, pattern } of WAITS) {
        for (const match of code.matchAll(pattern)) {
            if (DEFINITION.test(code.slice(Math.max(0, match.index - 8), match.index))) continue;
            const open = match.index + match[0].length - 1;
            if (!spans.some(([start, end]) => start < open && open < end)) continue;
            const close = serde.matchForward(code, open);
            if (close < 0) continue;
            const shown = squeeze(`${match[1]}(${code.slice(open + 1, close)})`);
            if (allowed(allow, relative, shown)) continue;
            found.push({
                key: `${kind}:${shown}`,
                line: added.lineAt(code, match.index),
                text: `${shown} waits on a clock inside a loop; that loop wakes on a timer instead of on the change it waits for`,
            });
        }
    }
    return found;
}

function newViolations(file, baseline, content) {
    return added.addedViolations(file, baseline, content, scan);
}

module.exports = { newViolations, scan, formatViolations: added.formatViolations, REGISTRY };
