'use strict';

const serde = require('./rust-serde.cjs');
const { OWNER, SHARED, closing, functions } = require('./click-walk.cjs');
const { FIELD } = require('./type-caret.cjs');

const TREE_RULES = ['type-keys'];
const EDITS = /\.\s*(backspace|delete_forward|insert_char|move_left|move_right|move_home|move_end|cut_selection|selection_text)\s*\(/g;
const PUTS = /(?<![\w.])(?:\w+\s*\.\s*)*(\w+)\s*\.\s*(insert_str|paste)\s*\(/g;
const ERASES = /^(?:backspace|delete)$/;
const SHARED_KEYS = /\bapply_edit_key\s*\(/;
const HEARS = /\b(?:KeyDownEvent|Keystroke|key_char)\b|\bkey\s*:\s*&\s*str\b/;
const OWNED = 'text_edit::apply_edit_key(field, &event.keystroke, cx), which types, erases, moves, selects, copies, cuts, pastes and undoes; a number box takes the same keys through number_slider::edit_key';

function pieces(text) {
    const found = [];
    let from = 0;
    for (let at = 0; at < text.length; at++) {
        if ('([{'.includes(text[at])) at = closing(text, at);
        else if (text[at] === ',') {
            found.push(text.slice(from, at).trim());
            from = at + 1;
        }
    }
    return [...found, text.slice(from).trim()].filter(Boolean);
}

function declared(code, type) {
    return new Set([...code.matchAll(new RegExp('\\b([a-z_]\\w*)\\s*:\\s*(?:&\\s*(?:mut\\s+)?)?(?:\\w+::)*' + type + '\\b(?!\\s*::)', 'g'))].map(match => match[1]));
}

function heading(code, fn) {
    return code.slice(code.lastIndexOf('fn ', fn.open), fn.end + 1);
}

function arm({ clean, skeleton }, string) {
    const after = clean.slice(string.end, string.end + 200);
    const before = skeleton.slice(Math.max(0, string.start - 40), string.start);
    return /^\s*(?:\|\s*"[^"]*"\s*)*(?:=>|if\b)/.test(after) || /[=!]=\s*$/.test(before);
}

function typeKeysViolations(relative, content) {
    const source = serde.production(relative, content);
    if (!source || relative === OWNER || relative.startsWith(FIELD)) return [];
    const code = source.skeleton;
    if (!/\bqol_gpui\b|\bgpui\b/.test(code) && !relative.startsWith(SHARED + '/')) return [];
    const found = new Map();
    const add = (index, what) => {
        const line = code.slice(0, index).split('\n').length;
        if (!found.has(line)) found.set(line, { rule: 'type-keys', line, what, use: OWNED });
    };
    const nameAt = match => match.index + match[0].search(/\w/);
    for (const match of code.matchAll(EDITS)) add(nameAt(match), `edits typed text by hand (${match[1]})`);
    for (const match of code.matchAll(PUTS)) {
        const open = match.index + match[0].length - 1;
        const args = pieces(code.slice(open + 1, closing(code, open)));
        if (match[1] !== 'self' && args.length === 1) add(match.index, `edits typed text by hand (${match[2]})`);
    }
    const fields = declared(code, 'TextField');
    const texts = declared(code, 'String');
    for (const match of code.matchAll(/\b([a-z_]\w*)\s*\.\s*(undo|redo)\s*\(\s*\)/g)) {
        if (fields.has(match[1])) add(match.index, `edits typed text by hand (${match[2]})`);
    }
    for (const fn of functions(code)) {
        const text = heading(code, fn);
        if (!HEARS.test(text)) continue;
        for (const match of fn.body.matchAll(/\b([a-z_]\w*)\s*\.\s*(push|push_str|pop|truncate)\s*\(/g)) {
            if (texts.has(match[1])) add(fn.open + match.index, `types into its own text by hand (${match[2]})`);
        }
        if (SHARED_KEYS.test(fn.body)) continue;
        const typing = /\b(?:key_char|NumberEdit|TextField)\b/.test(text) || [...fields].some(name => new RegExp('\\b' + name + '\\b').test(fn.body));
        if (!typing) continue;
        for (const string of source.strings) {
            if (string.start < fn.open || string.start > fn.end || !ERASES.test(string.value)) continue;
            if (arm(source, string)) add(string.start, `gives the ${string.value} key its own meaning in typed text`);
        }
    }
    return [...found.values()].sort((a, b) => a.line - b.line);
}

module.exports = { TREE_RULES, typeKeysViolations };
