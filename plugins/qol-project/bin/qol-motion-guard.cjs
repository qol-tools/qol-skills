'use strict';

const serde = require('./rust-serde.cjs');
const added = require('./rust-added.cjs');

const LIMIT_MS = 50;
const REACH = [
    /\bnotify\w*\s*\(/,
    /\brefresh\w*\s*\(/,
    /\bwake\w*\s*\(/,
    /\bwake\w*\s*\.\s*send\w*\s*\(/,
    /\.\s*send\w*\s*\(\s*(?:\w+\s*::\s*)*Wake\w*/,
];
const TIMER = /\.\s*timer\s*\(/g;
const LOOP = /\b(loop|while|for)\b/g;
const LOOP_CONTEXT = /[{};,=:(|]$|=>$/;
const FUNCTION = /\bfn\s+(\w+)/g;
const CONSTANT = /\b(?:const|static)\s+(\w+)\s*:[^=;]+=\s*([^;]+);/g;
const DURATION = /^(?:[\w:]*::)?Duration\s*::\s*(from_millis|from_micros|from_nanos|from_secs|from_secs_f32|from_secs_f64)\s*\(([\s\S]*)\)$/;
const UNIT_MS = { from_millis: 1, from_micros: 1e-3, from_nanos: 1e-6, from_secs: 1e3, from_secs_f32: 1e3, from_secs_f64: 1e3 };
const NUMBER = /^\d[\d_]*(?:\.\d[\d_]*)?(?:_?(?:[iu](?:8|16|32|64|128|size)|f32|f64))?/;
const NAME = /^(?:[A-Za-z_]\w*\s*::\s*)*([A-Za-z_]\w*)/;

function reaches(text, names) {
    if (REACH.some(pattern => pattern.test(text))) return true;
    return [...text.matchAll(/\b(\w+)\s*\(/g)].some(match => names.has(match[1]));
}

function functionBodies(code) {
    const bodies = new Map();
    for (const match of code.matchAll(FUNCTION)) {
        let depth = 0;
        let at = match.index + match[0].length;
        for (; at < code.length; at++) {
            const c = code[at];
            if (c === '(' || c === '[') depth++;
            else if (c === ')' || c === ']') depth--;
            else if (depth === 0 && (c === '{' || c === ';')) break;
        }
        if (code[at] !== '{') continue;
        bodies.set(match[1], `${bodies.get(match[1]) || ''}\n${code.slice(at, serde.matchForward(code, at) + 1)}`);
    }
    return bodies;
}

function reachingFunctions(code) {
    const bodies = functionBodies(code);
    const names = new Set();
    for (let changed = true; changed;) {
        changed = false;
        for (const [name, body] of bodies) {
            if (names.has(name) || !reaches(body, names)) continue;
            names.add(name);
            changed = true;
        }
    }
    return names;
}

function bodyOpen(code, from) {
    let depth = 0;
    for (let i = from; i < code.length; i++) {
        const c = code[i];
        if (c === '(' || c === '[') depth++;
        else if (c === ')' || c === ']') depth--;
        else if (depth === 0 && c === '{') return i;
        else if (depth === 0 && (c === ';' || c === '}')) return -1;
    }
    return -1;
}

const BRANCH = /\b(if|else|match)\b/g;

function everyPass(body) {
    const skip = /\bcontinue\b/.exec(body);
    let text = skip ? body.slice(0, skip.index) : body;
    for (const match of body.matchAll(BRANCH)) {
        const open = match[1] === 'else' && /^\s*\{/.test(body.slice(match.index + 4))
            ? body.indexOf('{', match.index)
            : bodyOpen(body, match.index + match[0].length);
        if (open < 0) continue;
        const close = serde.matchForward(body, open);
        if (close < 0 || open >= text.length) continue;
        text = text.slice(0, open) + ' '.repeat(close - open + 1) + text.slice(close + 1);
    }
    return text;
}

function loops(code, names) {
    const spans = [];
    for (const match of code.matchAll(LOOP)) {
        let start = match.index;
        while (start > 0 && /\s/.test(code[start - 1])) start--;
        if (start > 0 && !LOOP_CONTEXT.test(code.slice(Math.max(0, start - 2), start))) continue;
        if (match[1] === 'for' && code.slice(match.index + 3).trimStart().startsWith('<')) continue;
        const open = bodyOpen(code, match.index + match[0].length);
        if (open < 0) continue;
        const close = serde.matchForward(code, open);
        const body = code.slice(open + 1, close);
        spans.push({ head: match.index, open, close, draws: reaches(body, names), paces: reaches(everyPass(body), names) });
    }
    return spans;
}

function drawingLoops(code) {
    return loops(code, reachingFunctions(code));
}

function constants(code) {
    return new Map([...code.matchAll(CONSTANT)].map(match => [match[1], match[2].trim()]));
}

function evaluate(text, table, depth = 0) {
    const tokens = [];
    const source = text.replace(/\bas\s+\w+/g, '');
    for (let rest = source.trimStart(); rest !== ''; rest = rest.trimStart()) {
        const number = NUMBER.exec(rest);
        const name = NAME.exec(rest);
        if (number) {
            tokens.push(Number.parseFloat(number[0].replace(/_/g, '').replace(/[iuf]\d*\w*$/, '')));
            rest = rest.slice(number[0].length);
        } else if (name && table.has(name[1]) && depth < 4) {
            tokens.push(evaluate(table.get(name[1]), table, depth + 1));
            rest = rest.slice(name[0].length);
        } else if ('+-*/()'.includes(rest[0])) {
            tokens.push(rest[0]);
            rest = rest.slice(1);
        } else return null;
        if (tokens.at(-1) === null) return null;
    }
    let at = 0;
    const sum = () => {
        let value = product();
        while (tokens[at] === '+' || tokens[at] === '-') value = tokens[at++] === '+' ? value + product() : value - product();
        return value;
    };
    const product = () => {
        let value = atom();
        while (tokens[at] === '*' || tokens[at] === '/') value = tokens[at++] === '*' ? value * atom() : value / atom();
        return value;
    };
    const atom = () => {
        const token = tokens[at++];
        if (token === '(') {
            const value = sum();
            at++;
            return value;
        }
        return typeof token === 'number' ? token : Number.NaN;
    };
    const value = tokens.length > 0 ? sum() : Number.NaN;
    return Number.isFinite(value) && at === tokens.length ? value : null;
}

function milliseconds(text, table, depth = 0) {
    const trimmed = text.trim();
    const duration = DURATION.exec(trimmed);
    if (duration) {
        const value = evaluate(duration[2], table);
        return value === null ? null : value * UNIT_MS[duration[1]];
    }
    const name = NAME.exec(trimmed);
    if (name && name[0] === trimmed && table.has(name[1]) && depth < 4) return milliseconds(table.get(name[1]), table, depth + 1);
    return null;
}

function scan(file, content) {
    const source = serde.production(file, content);
    if (!source) return [];
    const code = source.skeleton;
    const spans = drawingLoops(code).filter(loop => loop.paces).map(loop => [loop.open, loop.close]);
    if (spans.length === 0) return [];
    const table = constants(code);
    const found = [];
    for (const match of code.matchAll(TIMER)) {
        const open = match.index + match[0].length - 1;
        if (!spans.some(([start, end]) => start < open && open < end)) continue;
        const argument = code.slice(open + 1, serde.matchForward(code, open));
        const wait = milliseconds(argument, table);
        if (wait === null || wait > LIMIT_MS) continue;
        const shown = argument.replace(/\s+/g, ' ').trim();
        found.push({
            key: `timer:${shown}`,
            line: added.lineAt(code, match.index),
            text: `.timer(${shown}) waits ${Number(wait.toFixed(3))} ms in a loop that notifies, refreshes or wakes; fixed-period motion drifts from the display's refresh. Use request_animation_frame, or a timer to the next step boundary`,
        });
    }
    return found;
}

function newViolations(file, baseline, content) {
    return added.addedViolations(file, baseline, content, scan);
}

module.exports = { newViolations, drawingLoops, formatViolations: added.formatViolations };
