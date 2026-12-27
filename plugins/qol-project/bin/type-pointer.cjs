'use strict';

const serde = require('./rust-serde.cjs');
const { OWNER, SHARED, functions } = require('./click-walk.cjs');

const TREE_RULES = ['type-pointer'];
const FIELD = 'libs/gpui/src/text_edit/';
const DRAGS = [
    { path: 'libs/gpui/src/settings_panel/components/number_field.rs', why: 'the number sits on a slider that is dragged, which shows the sideways arrows' },
];
const BY_HAND = /\.\s*cursor_text\s*\(|\b(?:CursorStyle\s*::\s*)?IBeam\b/g;
const TYPED = /\bTextFieldElement\s*::\s*\w+\s*\(|(?<!\bfn\s+)\bcaret_bar\s*\(/g;
const FAKE = /^\{\w*\}[_|\u2502\u258f\u2588]$/;
const TYPABLE = /\btypable\s*\(/;
const DEPTH = 4;
const USE = 'kit.typable(element) around the whole field, which shows the text pointer; a settings row types through SettingsTextField::live(field, ground, kit), which has it';

function shows(fn, fns, depth, seen) {
    if (TYPABLE.test(fn.body)) return true;
    if (depth === 0) return false;
    const callers = fns.filter(other => other !== fn && !seen.has(other) && new RegExp('(?<!\\bfn\\s+)\\b' + fn.name + '\\s*\\(').test(other.body));
    return callers.length > 0 && callers.every(caller => shows(caller, fns, depth - 1, new Set([...seen, fn])));
}

function typePointerViolations(relative, content) {
    const source = serde.production(relative, content);
    if (!source || relative === OWNER) return [];
    const code = source.skeleton;
    if (!/\bqol_gpui\b|\bgpui\b/.test(code) && !relative.startsWith(SHARED + '/')) return [];
    const found = [];
    const add = (index, what) => found.push({ rule: 'type-pointer', line: code.slice(0, index).split('\n').length, what, use: USE });
    for (const match of code.matchAll(BY_HAND)) add(match.index + match[0].search(/\w/), 'sets the text pointer by hand');
    for (const { value, start } of source.strings) if (FAKE.test(value)) add(start, 'types with a letter for a text cursor');
    if (relative.startsWith(FIELD) || DRAGS.some(entry => entry.path === relative)) return found;
    const fns = functions(code);
    for (const match of code.matchAll(TYPED)) {
        const fn = fns.filter(fn => fn.open < match.index && match.index < fn.end).sort((a, b) => b.open - a.open)[0];
        if (fn && !shows(fn, fns, DEPTH, new Set())) add(match.index, 'draws text you can type in but keeps the arrow pointer');
    }
    return found;
}

module.exports = { TREE_RULES, DRAGS, typePointerViolations };
