'use strict';

const serde = require('./rust-serde.cjs');
const added = require('./rust-added.cjs');

const EAGER = /\.\s*(then_some|or|unwrap_or|map_or|ok_or|get_or_insert)\s*\(\s*(Self|[A-Z]\w*)\s*(\(|\{)/g;
const IMPL = /\bimpl\s*(?:<[^{]*?>\s*)?(?:[\w:]+\s+for\s+)?([A-Z]\w*)/g;

function droppedTypes(code) {
    const names = new Set();
    for (const match of code.matchAll(/\bimpl\s*(?:<[^{]*?>\s*)?(?:\w+\s*::\s*)*Drop\s+for\s+([A-Z]\w*)/g)) {
        names.add(match[1]);
    }
    return names;
}

function enclosingImpl(code, index) {
    let name = null;
    for (const match of code.matchAll(IMPL)) {
        if (match.index >= index) break;
        name = match[1];
    }
    return name;
}

function scan(file, content) {
    const source = serde.production(file, content);
    if (!source) return [];
    const code = source.skeleton;
    const dropped = droppedTypes(code);
    if (dropped.size === 0) return [];
    const found = [];
    for (const match of code.matchAll(EAGER)) {
        const name = match[2] === 'Self' ? enclosingImpl(code, match.index) : match[2];
        if (!name || !dropped.has(name)) continue;
        found.push({
            key: `${match[1]}:${name}`,
            line: added.lineAt(code, match.index),
            text: `${match[1]}(${match[2]}${match[3]}..) builds a ${name}, which has a Drop, before the condition is known; when the condition is false the value is built and dropped anyway`,
        });
    }
    return found;
}

function newViolations(file, baseline, content) {
    return added.addedViolations(file, baseline, content, scan);
}

module.exports = { newViolations, scan, formatViolations: added.formatViolations };
