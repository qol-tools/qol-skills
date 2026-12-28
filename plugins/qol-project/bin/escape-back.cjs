'use strict';

const fs = require('node:fs');
const path = require('node:path');
const serde = require('./rust-serde.cjs');
const { SHARED } = require('./click-walk.cjs');

const TREE_RULES = ['escape-back'];
const FIELD_OWNER = 'libs/gpui/src/text_edit/field.rs';
const KEYMAP = 'libs/gpui/src/keymap/';
const ESCAPE = /^(?:escape|esc)$/;
const CONFIRMS = /"(?:enter|return)"/;
const DECIDING = /^(?:enter|return|escape|esc|space)$/;
const INERT = /^\{?\s*(?:return\b[^;]*;?|true|false|None)\s*\}?$/;
const KEEPS = /\b(?:Commit|Save|Keep|Apply|Accept|Confirm|Submit|Choose|Finish|Pick)(?![a-z])[A-Za-z]*\b(?!\s*::)|\b(?:commit|save|keep|apply|accept|confirm|submit|choose|finish|pick|persist)(?:_\w+)?\s*\((?!\s*None\b)/;
const SEARCH = /\b(query|filter|search|needle)\s*:\s*(Option\s*<\s*)?(?:\w+\s*::\s*)*TextField\b/g;
const BACK = 'Escape takes one step back: put the old value back and report nothing kept, as ColorWheelPopup does through the leave callback of WheelCallbacks; only Enter, a click or leaving the field keeps a change';
const CLEARS = 'ask TextField::step_back() before the window or page closes: it clears the typed search and answers true when there was one, and that Escape is used up; a search held as an Option closes with take()';

function balanced(code, open) {
    const close = { '(': ')', '{': '}', '[': ']' }[code[open]];
    let depth = 0;
    for (let at = open; at < code.length; at++) {
        if (code[at] === code[open]) depth++;
        if (code[at] === close && --depth === 0) return at;
    }
    return code.length;
}

function bodyEnd(skeleton, from) {
    let depth = 0;
    for (let at = from; at < skeleton.length; at++) {
        const c = skeleton[at];
        if ('([{'.includes(c)) depth++;
        if (')]}'.includes(c) && --depth < 0) return at;
        if (depth === 0 && c === '}') return at + 1;
        if (depth === 0 && (c === ',' || c === ';')) return at;
    }
    return skeleton.length;
}

function armOf({ clean, skeleton }, string) {
    const after = clean.slice(string.end, string.end + 400);
    const arm = after.match(/^\s*(?:\|\s*"[^"]*"\s*)*(?:,(?:[^()=]|\([^()]*\))*\)\s*(?:\|[^=]*)?)?(?:if\b(?:[^=]|=(?!>))*)?=>/);
    if (!arm) return null;
    const before = clean.slice(Math.max(0, string.start - 200), string.start).match(/(?:"[^"]*"\s*\|\s*)*$/)[0];
    const start = string.end + arm[0].length;
    const lead = skeleton.slice(start).match(/^\s*/)[0].length;
    return { pattern: before + arm[0], body: skeleton.slice(start, bodyEnd(skeleton, start + lead)) };
}

function askedOf({ clean, skeleton }, start, end) {
    const before = skeleton.slice(Math.max(0, start - 160), start);
    if (!/==\s*&?\s*$/.test(before) && !/\bmatches!\s*\([^;{}]*$/.test(before) && !/\bmatches\s*\($/.test(before)) return null;
    const statement = skeleton.slice(end, end + 400).match(/^[^;{}]*\{/);
    const list = /\bmatches!\s*\([^;{}]*$/.test(before)
        ? clean.slice(Math.max(0, start - 160), start).replace(/^[\s\S]*matches!/, '') + clean.slice(end, end + 160).replace(/\)[\s\S]*$/, '')
        : '';
    if (!statement) return { pattern: list, body: '' };
    const open = end + statement[0].length - 1;
    return { pattern: list, body: skeleton.slice(open, balanced(skeleton, open)) };
}

function bindings({ clean, skeleton }) {
    return [...skeleton.matchAll(/\bBinding\s*\{/g)].map(match => {
        const open = match.index + match[0].length - 1;
        return { start: match.index, text: clean.slice(open, balanced(skeleton, open)) };
    });
}

function sameMeaning({ pattern, body }) {
    const keys = [...pattern.matchAll(/"([^"]*)"/g)].map(match => match[1]);
    return CONFIRMS.test(pattern) && keys.every(key => DECIDING.test(key)) && !INERT.test(body.trim());
}

function textOf(file) {
    try {
        return fs.readFileSync(file, 'utf8');
    } catch {
        return '';
    }
}

function crateText(relative, content, root) {
    const crate = relative.match(/^(?:libs|apps|plugins)\/[^/]+\/src(?=\/)/);
    if (!root || !crate) return content;
    const found = [content];
    const walk = dir => {
        let entries = [];
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            const file = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(file);
            else if (entry.isFile() && entry.name.endsWith('.rs') && file !== path.join(root, relative)) found.push(textOf(file));
        }
    };
    walk(path.join(root, crate[0]));
    return found.join('\n');
}

function searches(skeleton) {
    const found = [];
    for (const match of skeleton.matchAll(/\bstruct\s+\w+(?:\s*<[^{};]*>)?\s*\{/g)) {
        const open = match.index + match[0].length - 1;
        const body = skeleton.slice(open, balanced(skeleton, open));
        for (const field of body.matchAll(SEARCH)) found.push({ at: open + field.index, name: field[1], optional: Boolean(field[2]) });
    }
    return found;
}

function escapeBackViolations(relative, content, root) {
    const source = serde.production(relative, content);
    if (!source || relative === FIELD_OWNER || relative.startsWith(KEYMAP)) return [];
    const { clean, skeleton } = source;
    if (!/\bqol_gpui\b|\bgpui\b/.test(skeleton) && !relative.startsWith(SHARED + '/')) return [];
    const found = new Map();
    const add = (index, what, use) => {
        const line = skeleton.slice(0, index).split('\n').length;
        if (!found.has(line)) found.set(line, { rule: 'escape-back', line, what, use });
    };
    const judge = (index, heard) => {
        if (!heard) return;
        if (sameMeaning(heard)) return add(index, 'gives Escape and Enter one meaning', BACK);
        const kept = heard.body.match(KEEPS);
        if (kept) add(index, `keeps a change on Escape (${kept[0].replace(/\s*\($/, '')})`, BACK);
    };
    for (const string of source.strings) {
        if (ESCAPE.test(string.value)) judge(string.start, armOf(source, string) || askedOf(source, string.start, string.end));
    }
    for (const match of skeleton.matchAll(/\bKey::ESC\s*\.\s*matches\s*\(/g)) {
        judge(match.index, askedOf(source, match.index + match[0].length, balanced(skeleton, match.index + match[0].length - 1) + 1));
    }
    for (const binding of bindings(source)) {
        const keys = (binding.text.match(/\bkeys\s*:\s*&\s*\[([^\]]*)\]/) || [])[1] || '';
        if (!/"Escape"/.test(keys)) continue;
        const action = (binding.text.match(/\baction\s*:\s*Some\(([^)]*)\)/) || [])[1] || '';
        judge(binding.start, { pattern: keys.toLowerCase(), body: action });
    }
    const typed = searches(skeleton);
    if (typed.length) {
        const crate = crateText(relative, content, root);
        for (const { at, name, optional } of typed) {
            const step = new RegExp(`\\b${name}\\s*\\.\\s*${optional ? '(?:take|step_back)' : 'step_back'}\\s*\\(`);
            if (!step.test(crate)) add(at, `closes with the text in ${name} still typed`, CLEARS);
        }
    }
    return [...found.values()].sort((a, b) => a.line - b.line);
}

module.exports = { TREE_RULES, FIELD_OWNER, escapeBackViolations };
