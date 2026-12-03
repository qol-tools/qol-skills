'use strict';

const serde = require('./rust-serde.cjs');

const VENDORED = /^(?:vendor|third_party)\//;

function lineAt(text, index) {
    return text.slice(0, index).split('\n').length;
}

function repoPath(file) {
    return serde.repoRelative(file).split(/[\\/]/).join('/');
}

function fresh(before, after) {
    const left = new Map();
    for (const item of before) left.set(item.key, (left.get(item.key) || 0) + 1);
    return after.filter(item => {
        const count = left.get(item.key) || 0;
        if (count === 0) return true;
        left.set(item.key, count - 1);
        return false;
    });
}

function addedViolations(file, baseline, content, scan) {
    if (!content || !file.endsWith('.rs') || VENDORED.test(repoPath(file))) return [];
    const after = scan(file, content);
    if (after.length === 0) return [];
    const before = baseline ? scan(file, baseline) : [];
    return fresh(before, after).sort((a, b) => a.line - b.line);
}

function treeViolations(file, content, scan) {
    if (!content || !file.endsWith('.rs') || VENDORED.test(repoPath(file))) return [];
    return scan(file, content).sort((a, b) => a.line - b.line);
}

function formatViolations(violations) {
    return violations.map(violation => `  line ${violation.line}: ${violation.text}`).join('\n');
}

module.exports = { lineAt, repoPath, fresh, addedViolations, treeViolations, formatViolations };
