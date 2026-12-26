#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const serde = require('./rust-serde.cjs');

const OWNER = 'libs/gpui/src/word.rs';
const TREE_RULES = ['hint-word'];
const WORD = /\bpub\s+const\s+([A-Z][A-Z0-9_]*)\s*:\s*(?:Self|Word)\s*=\s*(?:Self|Word)\s*\(\s*"([^"]*)"\s*,?\s*\)/g;
const LEAVING = new Set(['BACK', 'CLOSE', 'CANCEL']);
const LEAVING_USE = 'Word::BACK for one step up, Word::CLOSE for the window or Word::CANCEL for stopping what runs, named right there';
const LIST_USE = `a qol_gpui::Word, the one list of hint words in ${OWNER} (a meaning the list lacks is added there once); HintLabel::from_plugin(text) only for text a plugin's own files declare`;
const KEY_FIRST = /\(\s*(?=(?:qol_gpui\s*::\s*|crate\s*::\s*(?:key\s*::\s*)?)?Key\s*::\s*[A-Za-z_]|[A-Z][A-Z0-9_]*KEY\b)/g;
const MAKERS = [
    { pattern: /\.\s*hint(?:_keys)?\s*\(/g, key: 0, word: 1 },
    { pattern: /\.\s*hint_button\s*\(/g, key: 1, word: 2 },
    { pattern: /\b(?:SettingsHint|HintDescriptor)\s*::\s*(?:new|pinned)\s*\(/g, key: 0, word: 1 },
    { pattern: /\bHint\s*::\s*(?:new|pinned)\s*\(/g, word: 0, table: true },
    { pattern: /\bHintLabel\s*::\s*[a-z_]+\s*\(/g, word: 0 },
    { pattern: /\bSettingsAnswer\s*::\s*new\s*\(/g, word: 3 },
    { pattern: /(?<!\bfn\s+)\bsettings_action_word\s*\(/g, word: 1 },
];
const NAMED_TOOL = /\bWord\s*::\s*[A-Z][A-Z0-9_]*\s*\.\s*with(?:in)?\s*\(\s*$/;
const cache = new Map();

function readWords(root) {
    if (cache.has(root)) return cache.get(root);
    let words = null;
    try {
        const source = fs.readFileSync(path.join(root, OWNER), 'utf8');
        words = new Map([...source.matchAll(WORD)].map(match => [match[2], match[1]]));
        if (words.size === 0) words = null;
    } catch {
        words = null;
    }
    cache.set(root, words);
    return words;
}

function elements(code, open) {
    const found = [];
    let depth = 0;
    let start = open + 1;
    for (let at = open; at < code.length; at++) {
        const c = code[at];
        if ('([{'.includes(c)) depth++;
        else if (')]}'.includes(c)) {
            depth--;
            if (depth === 0) {
                if (code.slice(start, at).trim()) found.push([start, at]);
                return found;
            }
        } else if (c === ',' && depth === 1) {
            found.push([start, at]);
            start = at + 1;
        }
    }
    return found;
}

function blockAround(code, at) {
    let depth = 0;
    for (let index = at; index >= 0; index--) {
        if (code[index] === '}') depth++;
        else if (code[index] === '{') {
            if (depth === 0) return [index, elements(code, index).at(-1)?.[1] ?? code.length];
            depth--;
        }
    }
    return [0, code.length];
}

function lineOf(code, index) {
    return code.slice(0, index).split('\n').length;
}

function hintWordViolations(relative, content, words) {
    if (!words || relative === OWNER) return [];
    const source = serde.production(relative, content);
    if (!source || !/\bqol_gpui\b|\bgpui\b/.test(source.skeleton) && !relative.startsWith('libs/gpui/src/')) return [];
    const code = source.skeleton;
    const found = new Map();
    const stringsIn = ([start, end]) => source.strings.filter(string => string.start >= start && string.end <= end && string.value !== '');
    const leavesTable = at => {
        const [start, end] = blockAround(code, at);
        const keys = /\bkeys\s*:\s*&?\s*\[/.exec(code.slice(start, end));
        if (!keys) return false;
        const open = start + keys.index + keys[0].length - 1;
        return stringsIn([open, elements(code, open).at(-1)?.[1] ?? open]).some(string => /^esc(?:ape)?$/i.test(string.value));
    };
    const judge = (label, leaves, carriesWord = true) => {
        if (!label || found.has(label[0])) return;
        const typed = stringsIn(label).filter(string => !NAMED_TOOL.test(code.slice(label[0], string.start)));
        const text = code.slice(...label);
        if (typed.length > 0) {
            found.set(label[0], typed.map(string => {
                const name = words.get(string.value.toLowerCase());
                const use = leaves ? LEAVING_USE : name ? `Word::${name}` : LIST_USE;
                return { rule: 'hint-word', line: lineOf(code, string.start), what: `types the hint word "${string.value}" by hand`, use };
            }));
            return;
        }
        if (!leaves) return;
        const named = [...text.matchAll(/\bWord\s*::\s*([A-Z][A-Z0-9_]*)/g)].map(match => match[1]);
        if (named.length === 0 && !carriesWord) return;
        if (named.length > 0 && named.every(name => LEAVING.has(name))) return;
        const shown = text.trim().replace(/\s+/g, ' ').slice(0, 60);
        found.set(label[0], [{ rule: 'hint-word', line: lineOf(code, label[0] + text.search(/\S/)), what: `lets escape say ${shown}`, use: LEAVING_USE }]);
    };
    const isEscape = range => /\bKey\s*::\s*ESC\b/.test(code.slice(...range));
    for (const maker of MAKERS) {
        for (const match of code.matchAll(maker.pattern)) {
            const parts = elements(code, match.index + match[0].length - 1);
            if (parts.length <= Math.max(maker.word, maker.key ?? 0)) continue;
            const leaves = maker.table ? leavesTable(match.index) : maker.key !== undefined && isEscape(parts[maker.key]);
            judge(parts[maker.word], leaves);
        }
    }
    for (const match of code.matchAll(KEY_FIRST)) {
        const parts = elements(code, match.index);
        if (parts.length > 1) judge(parts[1], isEscape(parts[0]), !/[\w>]\s*$/.test(code.slice(0, match.index)));
    }
    return [...found.values()].flat().sort((a, b) => a.line - b.line);
}

module.exports = { TREE_RULES, hintWordViolations, readWords };
