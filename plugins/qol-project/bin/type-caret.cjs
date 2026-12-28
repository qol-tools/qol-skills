'use strict';

const fs = require('node:fs');
const path = require('node:path');
const serde = require('./rust-serde.cjs');
const { OWNER, SHARED, closing, functions } = require('./click-walk.cjs');

const TREE_RULES = ['type-caret'];
const FIELD = 'libs/gpui/src/text_edit/';
const BY_HAND = /\b(?:index_for_position|position_for_index|closest_index(?:_for_\w+)?|index_for_x|caret_at)\s*\(/g;
const PRESSES = /\.\s*(?:on_click|on_mouse_down|on_mouse_up|on_any_mouse_down|capture_any_mouse_down|capture_any_mouse_up)\s*\(/g;
const PLACES = /\b(?:place|set|move)_\w*(?:caret|text_cursor)\w*\s*\(|(?:field|query|text|word|edit|name)\s*\.\s*set_cursor\s*\(/;
const WHERE = /\bposition\b/;
const CARET = /\b(?:PlaceCaret|OnTextPress)\b|\bFn\s*\(\s*&\s*(?:\w+::)*(?:usize|TextPress)\s*,\s*&\s*mut\s+(?:\w+::)?Window\s*,\s*&\s*mut\s+(?:\w+::)?App\s*\)/;
const DEPTH = 3;
const OWNED = 'TextFieldElement::render(on_press, shell), typed_line(text, on_press, shell) or SettingsTextField::live(field, ground, kit, on_press), which find the letter under the mouse; the handler calls TextField::press_text(press)';
const takers = new Map();

function pieces(text) {
    const found = [];
    let from = 0;
    let bars = false;
    for (let at = 0; at < text.length; at++) {
        if ('([{'.includes(text[at])) at = closing(text, at);
        else if (text[at] === '|') bars = !bars;
        else if (text[at] === ',' && !bars) {
            found.push(text.slice(from, at).trim());
            from = at + 1;
        }
    }
    return [...found, text.slice(from).trim()].filter(Boolean);
}

function typed(text) {
    let depth = 0;
    let from = 0;
    const found = [];
    for (let at = 0; at < text.length; at++) {
        if ('([{<'.includes(text[at])) depth++;
        else if (')]}'.includes(text[at]) || (text[at] === '>' && text[at - 1] !== '-')) depth--;
        else if (text[at] === ',' && depth === 0) {
            found.push(text.slice(from, at).trim());
            from = at + 1;
        }
    }
    return [...found, text.slice(from).trim()].filter(Boolean);
}

function handlers(code) {
    const found = [];
    const impls = [...code.matchAll(/\bimpl\b[^{;]*?\b([A-Z]\w*)\s*(?:<[^{]*>)?\s*(?:where[^{]*)?\{/g)].map(match => {
        const open = match.index + match[0].length - 1;
        return { name: match[1], open, end: closing(code, open) };
    });
    for (const match of code.matchAll(/\bfn\s+([a-z_]\w*)\s*(?:<[^(]*>)?\s*\(/g)) {
        const open = match.index + match[0].length - 1;
        const takes = typed(code.slice(open + 1, closing(code, open)));
        const method = /^&?\s*(?:'\w+\s+)?(?:mut\s+)?self\b/.test(takes[0] || '');
        const args = method ? takes.slice(1) : takes;
        const at = args.findIndex(arg => CARET.test(arg.slice(arg.indexOf(':') + 1)));
        if (at < 0) continue;
        const owner = impls.filter(one => one.open < match.index && match.index < one.end).pop()?.name;
        found.push({ name: match[1], owner, method, at, count: args.length });
    }
    return found;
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

function takersUnder(root, source) {
    const key = path.join(root, source);
    if (takers.has(key)) return takers.get(key);
    const found = rustUnder(key).flatMap(file => {
        try {
            const text = fs.readFileSync(file, 'utf8');
            return CARET.test(text) ? handlers(serde.production(path.relative(root, file), text)?.skeleton || '') : [];
        } catch {
            return [];
        }
    });
    takers.set(key, found);
    return found;
}

function callOf(taker) {
    if (taker.method) return new RegExp('\\.\\s*' + taker.name + '\\s*\\(', 'g');
    if (taker.owner) return new RegExp('\\b(?:' + taker.owner + '|Self)\\s*::\\s*' + taker.name + '\\s*\\(', 'g');
    return new RegExp('(?<![.\\w]|\\bfn\\s)' + taker.name + '\\s*\\(', 'g');
}

function bound(text, body) {
    const name = /^(?:Box\s*::\s*new\s*\(\s*)?([a-z_]\w*)\s*\)?$/.exec(text)?.[1];
    if (!name) return text;
    const made = [...body.matchAll(new RegExp('\\blet\\s+(?:mut\\s+)?' + name + '\\s*(?::[^=;]+)?=(?!=)', 'g'))].pop();
    if (!made) return '';
    let end = made.index + made[0].length;
    const from = end;
    while (end < body.length && body[end] !== ';') end = '([{'.includes(body[end]) ? closing(body, end) + 1 : end + 1;
    return body.slice(from, end);
}

function heard(text) {
    const closure = /\|([^|]*)\|/.exec(text);
    if (!closure) return null;
    const listens = /\blistener\s*\(\s*(?:move\s*)?$/.test(text.slice(0, closure.index));
    const event = typed(closure[1])[listens ? 1 : 0] || '';
    const name = /^&?\s*(?:mut\s+)?(\w+)/.exec(event)?.[1] || '_';
    return { name, body: text.slice(closure.index + closure[0].length) };
}

function deaf(text) {
    const event = heard(text);
    if (!event) return false;
    return event.name.startsWith('_') || !new RegExp('\\b' + event.name + '\\b').test(event.body);
}

function textHandlers(relative, code, root, fns) {
    const crate = /^(?:apps|libs|plugins|tools)\/[^/]+\/src/.exec(relative)?.[0];
    const known = [...handlers(code), ...(root && crate ? takersUnder(root, crate) : []), ...(root ? takersUnder(root, SHARED) : [])];
    return known.flatMap(taker => [...code.matchAll(callOf(taker))].flatMap(match => {
        const open = match.index + match[0].length - 1;
        const args = pieces(code.slice(open + 1, closing(code, open)));
        if (args.length !== taker.count) return [];
        const fn = fns.filter(fn => fn.open < match.index && match.index < fn.end).sort((a, b) => b.open - a.open)[0];
        return [{ match, text: bound(args[taker.at], fn ? code.slice(fn.open, match.index) : '') }];
    }));
}

function reach(text, fns, depth, seen) {
    if (depth === 0) return text;
    const called = fns.filter(fn => !seen.has(fn) && new RegExp('(?:\\bself|\\bthis|\\bview|\\bSelf)\\s*(?:\\.|::)\\s*' + fn.name + '\\b').test(text));
    const next = new Set([...seen, ...called]);
    return [text, ...called.map(fn => reach(fn.body, fns, depth - 1, next))].join('\n');
}

function typeCaretViolations(relative, content, root) {
    const source = serde.production(relative, content);
    if (!source || relative === OWNER || relative.startsWith(FIELD)) return [];
    const code = source.skeleton;
    if (!/\bqol_gpui\b|\bgpui\b/.test(code) && !relative.startsWith(SHARED + '/')) return [];
    const found = new Map();
    const add = (index, what) => {
        const line = code.slice(0, index).split('\n').length;
        if (!found.has(line)) found.set(line, { rule: 'type-caret', line, what, use: OWNED });
    };
    const nameAt = match => match.index + match[0].search(/\w/);
    for (const match of code.matchAll(BY_HAND)) add(match.index, 'works out by hand which letter was clicked');
    const fns = functions(code);
    for (const match of code.matchAll(PRESSES)) {
        const open = match.index + match[0].length - 1;
        const text = code.slice(open + 1, closing(code, open));
        const run = reach(text, fns, DEPTH, new Set());
        if (WHERE.test(text) && PLACES.test(run)) add(nameAt(match), 'places the typing cursor from the mouse position by hand');
    }
    for (const { match, text } of textHandlers(relative, code, root, fns)) {
        if (deaf(text)) add(nameAt(match), 'takes a click in typed text and leaves the typing cursor where it was');
    }
    return [...found.values()].sort((a, b) => a.line - b.line);
}

module.exports = { TREE_RULES, FIELD, deaf, heard, reach, textHandlers, typeCaretViolations };
