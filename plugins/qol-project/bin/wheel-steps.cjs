'use strict';

const fs = require('node:fs');
const path = require('node:path');
const serde = require('./rust-serde.cjs');

const OWNER = 'libs/gpui/src/scroll_list.rs';
const CONTROLS = [
    { path: 'plugins/image-viewer/src/ui/view.rs', fn: 'on_wheel', why: 'zoom at the pointer and step to the next picture, one wheel notch each, through accumulate_steps' },
    { path: 'plugins/shot/src/ui/pinned.rs', fn: 'on_scroll', why: 'resizes the pinned shot by wheel notches, through accumulate_steps' },
    { path: 'plugins/explorer/src/ui/view/mod.rs', fn: 'wheel_resize', why: 'Cmd or Ctrl and the wheel resize the rows and tiles, a stepped size' },
    { path: 'plugins/launcher/src/ui/render.rs', fn: 'step_trail', why: 'the flow trail draws its viewport from the focused node (trail::motion::track_offset), so a wheel notch steps the focus, through accumulate_steps' },
];
const USE = 'the native scroller: rows are children of SelectionScroll::scroller(id, frame, list, rows, ground), the wheel moves the content and never the selection, and a key that moves the selection calls SelectionScroll::reveal(index); a wheel that changes a stepped value (zoom, resize, the next picture) accumulates notches with scroll_list::accumulate_steps and is listed in CONTROLS in bin/wheel-steps.cjs with its reason';
const QUANTIZE = [
    /\bwheel_(?:rows|steps)\s*\(/,
    /\baccumulate_steps\s*\(/,
    /\bshift_window\s*\(/,
    /\.(?:wheel_by|scroll_steps)\s*\(/,
    /\.[a-z_][a-z0-9_]*\s*\.\s*scroll_by\s*\(/,
    /\.(?:round|trunc|floor|ceil|signum|is_sign_negative|is_sign_positive)\s*\(\s*\)/,
    /\b(?:rem_euclid|div_euclid)\s*\(/,
    /\bas\s+[iu](?:8|16|32|64|128|size)\b/,
    /(?:^|[^=!<>])[<>]=?\s*(?:px\(\s*)?-?0(?:\.0*)?(?:_?f(?:32|64))?(?![\w.])/,
    /(?:px\(\s*)?\b0(?:\.0*)?(?:_?f(?:32|64))?\s*\)?\s*[<>]=?(?!=)/,
];
const WHEEL_TYPE = /\b(?:ScrollWheelEvent|ScrollDelta)\b/;
const WHEEL_READ = /\.delta\b|\bpixel_delta\s*\(|\bwheel_(?:rows|steps|travel)\s*\(/;
const NOT_CALLS = new Set(['if', 'while', 'for', 'match', 'loop', 'return', 'Some', 'Ok', 'Err', 'move', 'fn', 'let', 'in', 'as', 'px', 'f32', 'f64', 'usize', 'isize', 'from', 'into', 'clone', 'update', 'listener', 'notify', 'min', 'max', 'clamp', 'abs']);
const FOREIGN_PATH = /\b(?:std|core|alloc|gpui|[fiu](?:8|16|32|64|128|size)|Pixels|Point|Bounds|Option|Result|Vec|String)\s*::\s*(?:[A-Za-z_][A-Za-z0-9_]*\s*::\s*)*$/;
const DEPTH = 4;
const crateFns = new Map();

function balanced(code, open) {
    const close = { '(': ')', '{': '}', '[': ']' }[code[open]];
    let depth = 0;
    for (let at = open; at < code.length; at++) {
        if (code[at] === code[open]) depth++;
        else if (code[at] === close) {
            depth--;
            if (depth === 0) return at;
        }
    }
    return code.length;
}

function functions(code) {
    const found = [];
    for (const match of code.matchAll(/\bfn\s+([A-Za-z_][A-Za-z0-9_]*)/g)) {
        let at = match.index + match[0].length;
        let depth = 0;
        while (at < code.length) {
            const c = code[at];
            if (c === '(' || c === '[') depth++;
            else if (c === ')' || c === ']') depth--;
            else if (depth === 0 && (c === '{' || c === ';')) break;
            at++;
        }
        if (code[at] !== '{') continue;
        const end = balanced(code, at);
        found.push({ name: match[1], start: match.index, open: at, end, signature: code.slice(match.index, at), body: code.slice(at, end + 1) });
    }
    return found;
}

function enclosing(fns, at) {
    let best = null;
    for (const fn of fns) {
        if (fn.open <= at && at <= fn.end && (!best || fn.open > best.open)) best = fn;
    }
    return best;
}

function closureEnd(code, from) {
    let at = from;
    while (at < code.length && /\s/.test(code[at])) at++;
    if (code[at] === '{') return balanced(code, at);
    let depth = 0;
    for (; at < code.length; at++) {
        const c = code[at];
        if ('([{'.includes(c)) depth++;
        else if (')]}'.includes(c)) {
            if (depth === 0) return at - 1;
            depth--;
        } else if (depth === 0 && (c === ',' || c === ';')) return at - 1;
    }
    return code.length;
}

function units(code, fns) {
    const found = [];
    for (const match of code.matchAll(/\.on_scroll_wheel\s*\(/g)) {
        const open = match.index + match[0].length - 1;
        found.push({ start: open, end: balanced(code, open) });
    }
    for (const match of code.matchAll(/(?<![|&])\|([^|;{}]*)\|/g)) {
        if (!WHEEL_TYPE.test(match[1])) continue;
        const start = match.index;
        found.push({ start, end: closureEnd(code, start + match[0].length) });
    }
    for (const fn of fns) {
        if (WHEEL_TYPE.test(fn.signature)) found.push({ start: fn.open, end: fn.end, fn });
    }
    return found
        .filter((unit, index) => !found.some((other, at) => at !== index && !other.fn && other.start <= unit.start && unit.end <= other.end && (other.start !== unit.start || other.end !== unit.end || at < index)))
        .map(unit => ({ ...unit, text: code.slice(unit.start, unit.end + 1), home: unit.fn || enclosing(fns, unit.start) }));
}

function crateRoot(relative) {
    const at = relative.indexOf('/src/');
    return at < 0 ? null : relative.slice(0, at + 5);
}

function rustFiles(dir) {
    let entries = [];
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
        return [];
    }
    return entries.flatMap(entry => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return rustFiles(full);
        return entry.name.endsWith('.rs') ? [full] : [];
    });
}

function fnsOfCrate(root, relative) {
    const crate = crateRoot(relative);
    if (!root || !crate) return new Map();
    const key = `${root}\0${crate}`;
    if (crateFns.has(key)) return crateFns.get(key);
    const byName = new Map();
    for (const file of rustFiles(path.join(root, crate))) {
        const fileRelative = path.relative(root, file).split(path.sep).join('/');
        if (fileRelative === OWNER) continue;
        let content;
        try {
            content = fs.readFileSync(file, 'utf8');
        } catch {
            continue;
        }
        const code = serde.production(fileRelative, content)?.skeleton;
        if (!code) continue;
        for (const fn of functions(code)) {
            if (!byName.has(fn.name)) byName.set(fn.name, []);
            byName.get(fn.name).push({ ...fn, relative: fileRelative, code });
        }
    }
    crateFns.set(key, byName);
    return byName;
}

function statements(text) {
    return text.split(/[;{}]/);
}

function tainted(text, seeds) {
    const names = new Set(seeds);
    for (const match of text.matchAll(/\b([a-z_][a-z0-9_]*)\s*:\s*&?\s*(?:gpui::)?(?:ScrollWheelEvent|ScrollDelta)\b/g)) names.add(match[1]);
    for (const match of text.matchAll(/\b([a-z_][a-z0-9_]*)\s*\.\s*delta\b/g)) names.add(match[1]);
    let grew = true;
    while (grew) {
        grew = false;
        for (const statement of statements(text)) {
            const bound = /^\s*(?:let\s+(?:mut\s+)?|for\s+|(?:if|while)\s+let\s+[A-Za-z_:]*\s*\(\s*)([a-z_][a-z0-9_]*)\b[^=]*?(?:=|\bin\b)([\s\S]*)$/.exec(statement);
            if (!bound || names.has(bound[1])) continue;
            if (touches(bound[2], names)) {
                names.add(bound[1]);
                grew = true;
            }
        }
    }
    return names;
}

function touches(text, names) {
    if (WHEEL_READ.test(text)) return true;
    for (const match of text.matchAll(/\b[a-z_][a-z0-9_]*\b/g)) {
        if (names.has(match[0])) return true;
    }
    return false;
}

function parameters(signature) {
    const open = signature.indexOf('(');
    if (open < 0) return [];
    const list = signature.slice(open + 1, balanced(signature, open));
    return [...list.matchAll(/(?:^|,)\s*(?:mut\s+)?([a-z_][a-z0-9_]*)\s*:/g)].map(match => match[1]).filter(name => name !== 'self');
}

function calls(text, names) {
    const found = [];
    for (const match of text.matchAll(/\bSelf::([a-z_][a-z0-9_]*)\b(\s*\()?/g)) {
        const args = match[2] ? text.slice(match.index + match[0].length - 1, balanced(text, match.index + match[0].length - 1) + 1) : '';
        found.push({ name: match[1], args, reference: !match[2] });
    }
    for (const match of text.matchAll(/(?<!\w)([a-z_][a-z0-9_]*)\s*\(/g)) {
        const name = match[1];
        if (NOT_CALLS.has(name)) continue;
        const before = text.slice(Math.max(0, match.index - 80), match.index);
        if (FOREIGN_PATH.test(before)) continue;
        const open = match.index + match[0].length - 1;
        const args = text.slice(open, balanced(text, open) + 1);
        if (touches(args, names)) found.push({ name, args, reference: false });
    }
    return found;
}

function controlled(relative, name) {
    return CONTROLS.some(control => control.path === relative && control.fn === name);
}

function quantizing(text, names) {
    for (const statement of statements(text)) {
        if (!touches(statement, names)) continue;
        for (const pattern of QUANTIZE) {
            const hit = pattern.exec(statement);
            if (hit) return hit[0].trim();
        }
    }
    return null;
}

function lineOf(code, index) {
    return code.slice(0, index).split('\n').length;
}

function wheelStepViolations(relative, content, root) {
    if (relative === OWNER || !relative.endsWith('.rs')) return [];
    const code = serde.production(relative, content)?.skeleton;
    if (!code || !/\b(?:ScrollWheelEvent|ScrollDelta|on_scroll_wheel)\b/.test(code)) return [];
    const fns = functions(code);
    const local = new Map();
    for (const fn of fns) {
        if (!local.has(fn.name)) local.set(fn.name, []);
        local.get(fn.name).push({ ...fn, relative, code });
    }
    const found = new Map();
    const report = (unit, where, offset, op, source) => {
        const name = source || 'a closure';
        const key = `${where}\0${name}`;
        if (found.has(key)) return;
        const here = where === relative;
        const what = here
            ? `fn ${name} turns the scroll wheel into whole list or selection steps (${op})`
            : `${unit.home ? `fn ${unit.home.name}` : 'a closure'} hands the scroll wheel to ${where} fn ${name}, which turns it into whole list or selection steps (${op})`;
        found.set(key, { rule: 'wheel-steps', line: lineOf(code, here ? offset : unit.start), what, use: USE });
    };
    const visit = (unit, text, names, home, where, base, seen, depth) => {
        const homeName = home?.name;
        if (homeName && controlled(where, homeName)) return false;
        const op = quantizing(text, names);
        if (op) {
            const at = base + Math.max(0, text.indexOf(op.split(/\s/)[0]));
            report(unit, where, at, op, homeName);
            return true;
        }
        if (depth >= DEPTH) return false;
        for (const call of calls(text, names)) {
            const targets = local.get(call.name) || fnsOfCrate(root, relative).get(call.name) || [];
            for (const target of targets) {
                const key = `${target.relative}\0${target.name}\0${target.start}`;
                if (seen.has(key)) continue;
                seen.add(key);
                const seeds = call.reference ? [] : parameters(target.signature);
                const inner = tainted(target.signature + target.body, seeds);
                if (visit(unit, target.body, inner, target, target.relative, target.open, seen, depth + 1)) return true;
            }
        }
        return false;
    };
    for (const unit of units(code, fns)) {
        const names = tainted(unit.fn ? unit.fn.signature + unit.text : unit.text, []);
        for (const match of unit.text.matchAll(/^\s*\(?\s*(?:move\s+)?\|\s*(?:[a-z_][a-z0-9_]*\s*(?::[^,|]*)?,\s*)?([a-z_][a-z0-9_]*)/g)) {
            if (unit.text.includes('ScrollWheelEvent') || /^\s*\(?\s*(?:move\s+)?\|/.test(unit.text)) names.add(match[1]);
        }
        const listener = /cx\s*\.\s*listener\s*\(\s*(?:move\s+)?\|\s*[a-z_][a-z0-9_]*\s*(?::[^,|]*)?,\s*([a-z_][a-z0-9_]*)/.exec(unit.text);
        if (listener) names.add(listener[1]);
        const direct = /^\(\s*(?:move\s+)?\|\s*([a-z_][a-z0-9_]*)/.exec(unit.text);
        if (direct) names.add(direct[1]);
        visit(unit, unit.text, names, unit.home, relative, unit.start, new Set(), 0);
    }
    return [...found.values()];
}

module.exports = { wheelStepViolations, CONTROLS, OWNER, USE };
