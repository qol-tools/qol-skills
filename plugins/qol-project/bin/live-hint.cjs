#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const serde = require('./rust-serde.cjs');

const DRAWER = 'libs/gpui/src/keymap/legend.rs';
const OWNERS = new Set([
    DRAWER,
    'libs/gpui/src/keymap/mod.rs',
    'libs/gpui/src/hint_bar.rs',
    'libs/gpui/src/kit.rs',
    'libs/gpui/src/word.rs',
    'libs/gpui/src/settings_panel/components/hint_bar.rs',
]);
const TREE_RULES = ['live-hint'];
const TABLE_USE = "a row of the window's key table (qol_gpui::keymap::Binding with its keys, action, when and hint), drawn by the keymap's legend, so the bar and the key press share one condition";
const BUILDERS = [
    { pattern: /\.\s*(?:hint|hint_keys|hint_button|hint_labelled)\s*\(/g, least: 2 },
    { pattern: /\b(?:SettingsHint|HintDescriptor)\s*::\s*(?:new|pinned)\b/g, least: 0 },
    { pattern: /\b(?:SettingsHint|HintDescriptor)\s*\{(?=[^{}]*\bkey\b)/g, least: 0, literal: true },
];
const KEY_FIRST = /\(\s*(?=(?:qol_gpui\s*::\s*|crate\s*::\s*(?:key\s*::\s*)?)?Key\s*::\s*[A-Za-z_]|[A-Z][A-Z0-9_]*KEY\b)/g;
const SAYS = /\bWord\s*::\s*[A-Z]|\bHintLabel\b/;
const TABLE = /\bBinding\s*<\s*([A-Za-z_]\w*)\s*,\s*[^>]*>\s*\]\s*=\s*&\s*\[/g;
const ROW = /\bBinding\s*\{/g;
const HELD = /\bKey\s*::\s*(?:TYPE|DRAG|WHEEL|CTRL|SHIFT)\b/;
const ANSWERS = /\.\s*action\s*\(\s*&?\s*[\w.]*\b(?:keystroke|stroke)\b/;
const cache = new Map();

function drawsLegends(root) {
    if (!root) return false;
    if (!cache.has(root)) cache.set(root, fs.existsSync(path.join(root, DRAWER)));
    return cache.get(root);
}

function closing(code, open) {
    let depth = 0;
    for (let at = open; at < code.length; at++) {
        if ('([{'.includes(code[at])) depth++;
        else if (')]}'.includes(code[at]) && --depth === 0) return at;
    }
    return code.length;
}

function elements(code, open) {
    const end = closing(code, open);
    const found = [];
    let depth = 0;
    let start = open + 1;
    for (let at = open + 1; at <= end; at++) {
        if (at === end || code[at] === ',' && depth === 0) {
            if (code.slice(start, at).trim()) found.push(code.slice(start, at));
            start = at + 1;
        } else if ('([{'.includes(code[at])) depth++;
        else if (')]}'.includes(code[at])) depth--;
    }
    return found;
}

function field(row, name) {
    return row.find(part => new RegExp('^\\s*' + name + '\\s*:').test(part))?.replace(/^\s*\w+\s*:/, '').trim();
}

function lineOf(code, index) {
    return code.slice(0, index).split('\n').length;
}

function tablesIn(code) {
    return [...code.matchAll(TABLE)].map(match => {
        const open = match.index + match[0].length - 1;
        const end = closing(code, open);
        const rows = [...code.slice(open, end).matchAll(ROW)].map(row => {
            const at = open + row.index;
            const parts = elements(code, at + row[0].length - 1);
            return { at, action: field(parts, 'action'), shown: field(parts, 'shown'), hint: field(parts, 'hint') };
        });
        return { at: match.index, command: match[1], rows };
    });
}

function rustUnder(directory) {
    let entries = [];
    try {
        entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
        return [];
    }
    return entries.flatMap(entry => {
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) return rustUnder(full);
        return entry.isFile() && entry.name.endsWith('.rs') ? [full] : [];
    });
}

function skeletonOf(root, file) {
    try {
        return serde.production(path.relative(root, file), fs.readFileSync(file, 'utf8'))?.skeleton || '';
    } catch {
        return '';
    }
}

function windowSources(root, relative, code) {
    const folder = path.dirname(relative);
    const window = path.basename(folder) === 'keys' ? path.dirname(folder) : folder;
    const own = path.join(root, relative);
    const beside = rustUnder(path.join(root, window)).filter(file => file !== own).map(file => skeletonOf(root, file));
    return [code, ...beside].map(withoutConditions);
}

function withoutConditions(code) {
    let kept = code;
    for (const match of code.matchAll(/\bfn\s+enabled\s*\(/g)) {
        const open = code.indexOf('{', match.index);
        if (open < 0) continue;
        const end = closing(code, open);
        kept = kept.slice(0, match.index) + ' '.repeat(end - match.index) + kept.slice(end);
    }
    return kept;
}

function armsOf(source, command, variant) {
    const arms = [];
    const name = new RegExp('\\b(?:' + command + '|Self)\\s*::\\s*' + variant + '\\b', 'g');
    for (const match of source.matchAll(name)) {
        const rest = source.slice(match.index + match[0].length);
        const payload = /^\s*[({]/.exec(rest);
        const after = payload ? rest.slice(closing(rest, payload[0].length - 1) + 1) : rest;
        const arm = /^(?:\s*\))*(?:\s*\|\s*[\w:]+(?:\s*\([^()]*\))?)*\s*(?:if\b[^=]*(?:==?[^=>][^=]*)*)?=>\s*/.exec(after);
        if (arm) arms.push(after.slice(arm[0].length));
    }
    return arms;
}

function tableViolations(table, code, sources, add) {
    const answered = sources.some(source => ANSWERS.test(source));
    if (!answered && table.rows.some(row => row.hint && row.hint !== 'None')) {
        add(table.at, 'draws hints from a key table that no key press asks', "keymap.action(&event.keystroke, mode) in the window's key handler, so the same rows run the keys");
        return;
    }
    for (const row of table.rows) {
        if (!row.hint || row.hint === 'None') continue;
        const variant = new RegExp('\\b' + table.command + '\\s*::\\s*(\\w+)').exec(row.action || '')?.[1];
        if (!variant) {
            if (HELD.test(row.shown || '')) continue;
            add(row.at, 'shows a hint for a key that runs nothing', 'action: Some(..) on this row, or no hint; only typing, dragging, the wheel and a held modifier have no command');
            continue;
        }
        const arms = sources.flatMap(source => armsOf(source, table.command, variant));
        if (arms.length === 0) {
            add(row.at, 'shows a hint for ' + table.command + '::' + variant + ', which no key handler runs', 'a match arm for ' + table.command + '::' + variant + ' where the window runs its commands');
        } else if (arms.every(arm => /^(?:\{\s*\}|\(\s*\)|return\b\s*[,;}]|\{\s*return\s*;?\s*\})/.test(arm))) {
            add(row.at, 'shows a hint for ' + table.command + '::' + variant + ', whose arm does nothing', 'the work in that arm, or no hint on this row');
        }
    }
}

function liveHintViolations(relative, content, root) {
    if (OWNERS.has(relative) || !drawsLegends(root)) return [];
    const source = serde.production(relative, content);
    if (!source || !/\bqol_gpui\b|\bgpui\b/.test(source.skeleton) && !relative.startsWith('libs/gpui/src/')) return [];
    const code = source.skeleton;
    const found = new Map();
    const add = (at, what, use) => {
        const line = lineOf(code, at);
        if (!found.has(line)) found.set(line, { rule: 'live-hint', line, what, use });
    };
    for (const builder of BUILDERS) {
        for (const match of code.matchAll(builder.pattern)) {
            const open = match.index + match[0].length - 1;
            if (builder.least > 0 && elements(code, open).length < builder.least) continue;
            add(match.index + match[0].search(/[A-Za-z]/), 'builds a key hint by hand', TABLE_USE);
        }
    }
    for (const match of code.matchAll(KEY_FIRST)) {
        const parts = elements(code, match.index);
        if (parts.length > 1 && SAYS.test(parts[1])) add(match.index, 'puts a word beside a key by hand', TABLE_USE);
    }
    const tables = tablesIn(code);
    if (tables.length > 0) {
        const sources = windowSources(root, relative, code);
        for (const table of tables) tableViolations(table, code, sources, add);
    }
    return [...found.values()].sort((a, b) => a.line - b.line);
}

module.exports = { TREE_RULES, liveHintViolations };
