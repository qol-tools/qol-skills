'use strict';

const fs = require('node:fs');
const path = require('node:path');
const serde = require('./rust-serde.cjs');

const TREE_RULES = ['no-match'];
const OWNER = 'libs/gpui/src/kit.rs';
const KEYMAP = 'plugins/keyremap/';
const PART = /\bnothing_matches\s*\(/;
const NOTHING = /^(?:no|nothing|none|0|zero)\b[^.!?]*?\b(?:match(?:es|ed|ing)?|results?|hits?|found (?:for|with|named)|(?:about|for|like|named) (?:this|that))\b/i;
const DRAWS = /\b(?:qol_)?gpui\b|\bcrate\s*::\s*kit\b/;
const FIELD = /^(?:Search|Filter|Find)(?:$|[\s\u2026.])/;
const TOLD = /^(?:bail|anyhow|ensure|panic|unreachable|todo|assert\w*|debug_assert\w*|e?println|e?print|probe\w*|trace|debug|info|warn|error|Err|expect|context|with_context|map_err|other|msg|ok_or|ok_or_else)$/;
const USE = 'kit.nothing_matches(typed): Nothing matches “typed”, centred in the empty list';

function callers(skeleton, from) {
    const names = [];
    let depth = 0;
    for (let at = from - 1; at >= 0; at--) {
        const c = skeleton[at];
        if (c === ')' || c === ']' || c === '}') depth++;
        else if (c === '(' || c === '[') {
            if (depth > 0) { depth--; continue; }
            const name = skeleton.slice(Math.max(0, at - 60), at).match(/(\w+)\s*!?\s*$/);
            if (name) names.push(name[1]);
        } else if (c === '{') {
            if (depth === 0) return names;
            depth--;
        } else if (c === ';' && depth === 0) return names;
    }
    return names;
}

function enclosing(skeleton, from) {
    const heads = [...skeleton.slice(0, from).matchAll(/\bfn\s+(\w+)/g)];
    return heads.length ? heads[heads.length - 1][1] : '';
}

function asks(skeleton, string) {
    if (!FIELD.test(string.value)) return false;
    if (/placeholder/i.test(enclosing(skeleton, string.start))) return true;
    if (/\bplaceholder\s*:\s*(?:Some\s*\(\s*)?$/.test(skeleton.slice(Math.max(0, string.start - 60), string.start))) return true;
    const around = callers(skeleton, string.start);
    if (around.some(name => /placeholder/i.test(name))) return true;
    return around.includes('render') && /\bfilter\s*::\s*render\s*\($|\bsearch\s*::\s*render\s*\(/.test(skeleton.slice(Math.max(0, string.start - 120), string.start).replace(/\([^()]*$/, '('));
}

function windowFolder(relative) {
    const parts = relative.split('/');
    if (parts[0] === 'plugins') return parts.slice(0, 3).join('/');
    return parts.length > 4 ? parts.slice(0, 4).join('/') : relative;
}

function rustUnder(place) {
    let entries = [];
    try {
        if (fs.statSync(place).isFile()) return [place];
        entries = fs.readdirSync(place, { withFileTypes: true });
    } catch {
        return [];
    }
    return entries.flatMap(entry => {
        const at = path.join(place, entry.name);
        if (entry.isDirectory()) return rustUnder(at);
        return entry.name.endsWith('.rs') ? [at] : [];
    });
}

function saysSo(root, relative, skeleton) {
    if (PART.test(skeleton)) return true;
    if (!root) return false;
    return rustUnder(path.join(root, windowFolder(relative))).some(file => {
        const beside = path.relative(root, file).split(path.sep).join('/');
        if (beside === relative || beside === OWNER) return false;
        try {
            const source = serde.production(beside, fs.readFileSync(file, 'utf8'));
            return Boolean(source) && PART.test(source.skeleton);
        } catch {
            return false;
        }
    });
}

function noMatchViolations(relative, content, root) {
    const source = serde.production(relative, content);
    if (!source || relative === OWNER || relative.startsWith(KEYMAP)) return [];
    const { skeleton } = source;
    if (!DRAWS.test(skeleton)) return [];
    const found = new Map();
    const add = (index, what) => {
        const line = skeleton.slice(0, index).split('\n').length;
        if (!found.has(line)) found.set(line, { rule: 'no-match', line, what, use: USE });
    };
    for (const string of source.strings) {
        if (!NOTHING.test(string.value)) continue;
        if (callers(skeleton, string.start).some(name => TOLD.test(name))) continue;
        add(string.start, 'words a search that found nothing by hand ("' + string.value + '")');
    }
    const field = source.strings.find(string => asks(skeleton, string));
    if (field && !saysSo(root, relative, skeleton)) add(field.start, 'draws a search field ("' + field.value + '") in a window that never says when nothing matches');
    return [...found.values()].sort((a, b) => a.line - b.line);
}

module.exports = { TREE_RULES, OWNER, noMatchViolations };
