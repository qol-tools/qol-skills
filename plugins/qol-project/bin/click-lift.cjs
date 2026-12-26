'use strict';

const fs = require('node:fs');
const path = require('node:path');
const serde = require('./rust-serde.cjs');

const OWNER = 'libs/gpui/src/kit.rs';
const SHARED = 'libs/gpui/src';
const TREE_RULES = ['click-lift'];
const UNLIT = [
    { path: 'libs/gpui/src/confirmation/view.rs', id: 'qol-confirmation-backdrop', why: 'the empty room around a question, where a click cancels' },
    { path: 'libs/gpui/src/settings_panel/components/confirmation.rs', id: 'confirmation-backdrop', why: 'the empty room around a question, where a click cancels' },
    { path: 'libs/gpui/src/settings_panel/view/mod.rs', id: 'settings-rail-back', why: 'the dimmed rail behind a page card, where a click goes back' },
    { path: 'libs/gpui/src/toast/slab/view.rs', id: 'toast-fold', why: 'the empty room around an open pile, where a click folds it' },
];
const USE = 'kit.pointable(element, lift) with the lift of the ground it sits on (kit.grounds.<ground>.lift), or kit.highlight(row, selected) for a row that can be chosen; an empty area where a click only dismisses is listed in UNLIT in bin/click-lift.cjs with its reason';
const LIFTS = /\b(?:pointable|highlight|hint_press|hint_button|menu_row|button_ghost|button_solid|window_control|segment|action_circle)\s*\(|\.\s*hover\s*\(\s*(?:move\s*)?\|/;
const INSIDE = /\.\s*(?:child|children|on_click|on_mouse_down|on_mouse_move|on_hover|id|with_animation|tooltip)\s*\(/g;
const CALLS = /(?<![.\w:]|\bfn\s)(?:Self\s*::\s*|self\s*\.\s*|(?:([a-z_]\w*)\s*::\s*)+)?([a-z_]\w*)\s*\(/g;
const COMPONENT = /^\s*(?:[a-z_]\w*\s*::\s*)*([A-Z]\w*)\s*(?:::\s*\w+\s*\(|\{)/;
const PLAIN = new Set(['div', 'px', 'rgb', 'rgba', 'if', 'match', 'while', 'for', 'move', 'return', 'canvas', 'svg', 'img', 'kit', 'relative', 'lift']);
const DEPTH = 4;
const PAIRS = { ')': '(', ']': '[', '}': '{' };
const indexes = new Map();

function closing(code, open) {
    let depth = 0;
    for (let at = open; at < code.length; at++) {
        if ('([{'.includes(code[at])) depth++;
        else if (')]}'.includes(code[at]) && --depth === 0) return at;
    }
    return code.length;
}

function opening(code, close) {
    let depth = 0;
    for (let at = close; at >= 0; at--) {
        if (PAIRS[code[at]]) depth++;
        else if ('([{'.includes(code[at]) && --depth === 0) return at;
    }
    return -1;
}

function functions(code) {
    const found = [];
    for (const match of code.matchAll(/\bfn\s+([a-z_]\w*)/g)) {
        let at = match.index + match[0].length;
        while (at < code.length && code[at] !== '{' && code[at] !== ';') at = '(['.includes(code[at]) ? closing(code, at) + 1 : at + 1;
        if (code[at] !== '{') continue;
        const end = closing(code, at);
        found.push({ name: match[1], open: at, end, body: code.slice(at, end + 1) });
    }
    return found;
}

function drawn(code) {
    return [...code.matchAll(/\bimpl\s+(?:RenderOnce|Render)\s+for\s+([A-Z]\w*)\s*\{/g)].map(match => {
        const open = match.index + match[0].length - 1;
        return { name: match[1], open, end: closing(code, open), body: code.slice(open, closing(code, open) + 1) };
    });
}

function own(text) {
    let kept = text;
    for (const match of text.matchAll(INSIDE)) {
        const open = match.index + match[0].length - 1;
        const end = closing(text, open);
        kept = kept.slice(0, open + 1) + ' '.repeat(Math.max(0, end - open - 1)) + kept.slice(end);
    }
    return kept;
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

function bodiesUnder(root, source) {
    const key = path.join(root, source);
    if (indexes.has(key)) return indexes.get(key);
    const index = new Map();
    for (const file of rustUnder(key)) {
        let code = '';
        try {
            code = serde.production(path.relative(root, file), fs.readFileSync(file, 'utf8'))?.skeleton || '';
        } catch {
            continue;
        }
        for (const fn of [...functions(code), ...drawn(code)]) index.set(fn.name, [...(index.get(fn.name) || []), { file: path.relative(root, file), body: fn.body }]);
    }
    indexes.set(key, index);
    return index;
}

function lookup(root, relative, fns) {
    const crate = /^(?:apps|libs|plugins|tools)\/[^/]+\/src/.exec(relative)?.[0];
    return (name, module) => {
        const here = fns.filter(fn => fn.name === name).map(fn => fn.body);
        if (here.length > 0 && !module) return here;
        const known = bodiesUnder(root, crate).get(name) || bodiesUnder(root, SHARED).get(name) || [];
        const inside = known.filter(({ file }) => file.endsWith('/' + module + '.rs') || file.includes('/' + module + '/'));
        return (inside.length > 0 ? inside : known).map(({ body }) => body);
    };
}

function lights(text, bodiesOf, depth, seen) {
    const kept = own(text);
    if (LIFTS.test(kept)) return true;
    if (depth === 0) return false;
    for (const call of kept.matchAll(CALLS)) {
        const name = call[2];
        if (PLAIN.has(name) || seen.has(name)) continue;
        const bodies = bodiesOf(name, call[1]);
        if (bodies.length > 0 && bodies.every(body => lights(body, bodiesOf, depth - 1, new Set([...seen, name])))) return true;
    }
    return false;
}

function childrenOf(chain) {
    const kept = own(chain);
    return [...kept.matchAll(/\.\s*child(ren)?\s*\(/g)].map(match => {
        const open = match.index + match[0].length - 1;
        return { text: chain.slice(open + 1, closing(chain, open)).trim(), many: Boolean(match[1]) };
    });
}

function shown(text, body, bodiesOf) {
    const component = COMPONENT.exec(text)?.[1];
    if (component) return bodiesOf(component).some(inner => lights(inner, bodiesOf, DEPTH, new Set()));
    return lights(text, bodiesOf, DEPTH, new Set());
}

function covered(chain, body, bodiesOf) {
    const children = childrenOf(chain);
    if (children.some(child => /\bpointable\s*\(/.test(child.text) && /\.\s*(?:size_full|inset_0)\s*\(/.test(child.text))) return true;
    if (children.length !== 1 || children[0].many) return false;
    const text = children[0].text;
    const name = /^([a-z_]\w*)\s*,?$/.exec(text)?.[1];
    if (!name) return shown(text, body, bodiesOf);
    const parts = assigned(body, name).filter(part => !part.text.includes(chain));
    if (parts.some(part => !part.fresh && lights(part.text, bodiesOf, DEPTH, new Set()))) return true;
    const made = parts.filter(part => part.fresh);
    return made.length > 0 && made.every(part => shown(part.text.trim(), body, bodiesOf));
}

function follows(chain, code) {
    for (const match of chain.matchAll(/\.\s*on_mouse_move\s*\(/g)) {
        const open = match.index + match[0].length - 1;
        if (/\.\s*(?:select|point)\s*\(/.test(chain.slice(open, closing(chain, open)))) return true;
    }
    if (/\.\s*cursor_text\s*\(/.test(own(chain))) return true;
    const group = /\.\s*group\s*\(\s*([A-Z]\w*)\s*\)/.exec(own(chain))?.[1];
    return Boolean(group) && [...code.matchAll(/\brevealed_by\s*\(/g)].some(match => {
        const open = match.index + match[0].length - 1;
        return new RegExp(',\\s*' + group + '\\s*,?\\s*$').test(code.slice(open + 1, closing(code, open)));
    });
}

function chainStart(code, dot) {
    let at = dot;
    for (;;) {
        let left = at - 1;
        while (left >= 0 && /[\s?]/.test(code[left])) left--;
        if (PAIRS[code[left]]) {
            left = opening(code, left) - 1;
            if (code[left] === '>') left = code.lastIndexOf('::<', left) - 1;
            while (left >= 0 && /\s/.test(code[left])) left--;
        }
        while (left >= 0 && /[\w:]/.test(code[left])) left--;
        const start = left + 1;
        while (left >= 0 && /\s/.test(code[left])) left--;
        if (code[left] !== '.' || code[left - 1] === '.') return start;
        at = left;
    }
}

function chainEnd(code, from) {
    let at = from;
    for (;;) {
        const next = /^\s*\??\s*\.\s*\w+\s*(?:::<[^()]*>)?\s*\(/.exec(code.slice(at, at + 400));
        if (!next) return at;
        at = closing(code, at + next[0].length - 1) + 1;
    }
}

function assigned(body, name) {
    const found = [];
    for (const match of body.matchAll(new RegExp('(?<![.\\w])(let\\s+(?:mut\\s+)?)?(?<!\\w)' + name + '\\s*(?::[^=;]+)?=(?![=>])', 'g'))) {
        let end = match.index + match[0].length;
        while (end < body.length && body[end] !== ';' && !')]}'.includes(body[end])) end = '([{'.includes(body[end]) ? closing(body, end) + 1 : end + 1;
        found.push({ text: body.slice(match.index + match[0].length, end), fresh: Boolean(match[1]) });
    }
    const handed = new RegExp(LIFTS.source.split('|\\.')[0] + '\\s*' + name + '\\b');
    if (handed.test(body)) found.push({ text: 'pointable(', fresh: false });
    return found;
}

function holder(code, start) {
    let depth = 0;
    for (let at = start - 1; at >= 0; at--) {
        if (PAIRS[code[at]]) depth++;
        else if ('([{'.includes(code[at])) {
            if (depth > 0) depth--;
            else if (code[at] === '(') return at;
            else if (code[at] === '{' && !/\|\s*(?:->[^{]*)?$/.test(code.slice(0, at))) return -1;
        } else if (depth === 0 && code[at] === ';' ) {
            while (at > 0 && code[at - 1] !== '{') at = PAIRS[code[at - 1]] ? opening(code, at - 1) : at - 1;
        }
    }
    return -1;
}

function whole(code, start, end) {
    const open = holder(code, start);
    const caller = open < 0 ? null : /(\.\s*)(?:when|when_some|when_else|map|when_none)\s*$/.exec(code.slice(0, open));
    if (!caller) return [start, end];
    return whole(code, chainStart(code, caller.index), chainEnd(code, closing(code, open) + 1));
}

function lit(code, start, end, fn, bodiesOf, depth = 0) {
    const chain = code.slice(start, end);
    const body = code.slice(fn.open, fn.end + 1);
    const answers = text => lights(text, bodiesOf, DEPTH, new Set()) || covered(text, body, bodiesOf) || follows(text, code);
    if (answers(chain)) return true;
    if (COMPONENT.test(chain)) return true;
    const root = /^[a-z_]\w*(?=\s*\.)/.exec(chain)?.[0];
    const bound = /(?:let\s+(?:mut\s+)?)?([a-z_]\w*)\s*(?::[^=;{}]+)?=\s*$/.exec(code.slice(Math.max(fn.open, start - 200), start))?.[1];
    for (const name of new Set([root, bound])) {
        if (!name || name === 'self') continue;
        for (const { text, fresh } of assigned(body, name)) {
            if (fresh && name !== root) continue;
            if (COMPONENT.test(text) || answers(text)) return true;
            const from = /^\s*([a-z_]\w*)\s*\./.exec(text)?.[1];
            if (from && from !== name && assigned(body, from).some(({ text: inner }) => lights(inner, bodiesOf, DEPTH, new Set()))) return true;
        }
    }
    if (depth > 3) return false;
    const open = holder(code, start);
    if (open < fn.open) return false;
    const before = code.slice(0, open);
    const caller = /(\.\s*)?([a-z_]\w*)\s*$/.exec(before);
    if (!caller) return false;
    if (LIFTS.test(caller[0] + '(')) return true;
    if (!/^(?:when|when_some|when_else|map|when_none)$/.test(caller[2])) return false;
    const dot = caller.index + caller[0].indexOf('.');
    return lit(code, chainStart(code, dot), chainEnd(code, closing(code, open) + 1), fn, bodiesOf, depth + 1);
}

function clickLiftViolations(relative, content, root) {
    if (relative === OWNER || !root || !fs.existsSync(path.join(root, OWNER))) return [];
    const source = serde.production(relative, content);
    if (!source || !/\bqol_gpui\b|\bgpui\b/.test(source.skeleton) && !relative.startsWith(SHARED + '/')) return [];
    const code = source.skeleton;
    const fns = functions(code);
    const bodiesOf = lookup(root, relative, fns);
    const lines = content.split('\n');
    const found = [];
    for (const match of code.matchAll(/\.\s*on_click\s*\(/g)) {
        const fn = fns.filter(fn => fn.open < match.index && match.index < fn.end).sort((a, b) => b.open - a.open)[0];
        if (!fn) continue;
        const open = match.index + match[0].length - 1;
        const close = closing(code, open);
        if (/^\s*(?:move\s*)?\|[^|]*\|\s*\{?\s*cx\s*\.\s*stop_propagation\s*\(\s*\)\s*;?\s*\}?\s*,?\s*$/.test(code.slice(open + 1, close))) continue;
        const start = chainStart(code, match.index);
        const end = chainEnd(code, close + 1);
        const [from, to] = whole(code, start, end);
        const first = code.slice(0, from).split('\n').length;
        const last = code.slice(0, to).split('\n').length;
        const text = lines.slice(first - 1, last).join('\n');
        if (UNLIT.some(area => area.path === relative && text.includes('"' + area.id + '"'))) continue;
        if (lit(code, start, end, fn, bodiesOf)) continue;
        found.push({ rule: 'click-lift', line: code.slice(0, match.index + match[0].search(/on_click/)).split('\n').length, what: 'takes a click but does not light up under the pointer', use: USE });
    }
    return found;
}

module.exports = { TREE_RULES, UNLIT, clickLiftViolations };
