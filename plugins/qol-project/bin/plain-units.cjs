'use strict';

const serde = require('./rust-serde.cjs');

const TREE_RULES = ['plain-units'];
const OWNER = 'libs/config/src/text.rs';
const KEYMAP = 'plugins/keyremap/';
const TIME = 's|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|weeks?|months?|years?';
const BYTES = '[kKMGT]i?[bB]';
const COUNTED = new RegExp('\\{([^{}]*)\\}([\\s\\u00a0]?)(' + TIME + '|' + BYTES + ')(?![\\w-])', 'g');
const NOUN = /^(?:second|minute|hour|day|week|month|year)s?(?: ago| left)?$/;
const SHORT = new RegExp('^(?:' + TIME + ')(?: ago| left)?$');
const TAIL = new RegExp('^ (?:(?:' + TIME + '|' + BYTES + ')(?: ago| left)?|ago)$');
const LADDER = new RegExp('^' + BYTES + '$');
const SPLIT = /\/\s*(?:60|3_?600|86_?400|MINUTE|HOUR|DAY|WEEK|MONTH|YEAR)\b[^;{}]{0,24}$/;
const AGED = /\{[^{}]*\}\s+ago\b|^just now$/i;
const TYPED = /(?<![=\w.,-])\d[\d.,]*(?:\s?(?:seconds?|secs?|minutes?|mins|hours?|hrs?|kB|[KMGT]iB)|min|[KMGT]B)\b/;
const LIMIT = /\bwithin\b|\blimit\b|\btimed? ?out\b|\bexpects?\b|\blarger than\b/i;
const HELP = /^plugins\/[^/]+\/src\/cli\.rs$/;
const TIMED = /^(?:$|:|\d)|sec|elapsed|left|remaining|wait|after|age|time|total/i;
const TOLD = /^(?:bail|anyhow|ensure|panic|unreachable|todo|assert\w*|debug_assert\w*|e?println|e?print|probe\w*|trace|debug|info|warn|error|Err|expect|context|with_context|map_err|other|msg)$/;
const SIZE_USE = 'qol_config::text::format_bytes(bytes), also qol_gpui::format_bytes: 612 B, 4.2 KB, 200 KB, 1.5 MB';
const TIME_USE = 'qol_config::text: format_ago(seconds) reads just now, 5 min ago; format_age(seconds) reads now, 5 min, 2 h, 3 days; format_duration(seconds) reads 45 s, 9 min, 4 h 12 min';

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

function listed(skeleton, from) {
    let depth = 0;
    for (let at = from - 1; at >= 0; at--) {
        const c = skeleton[at];
        if (c === ')' || c === ']' || c === '}') depth++;
        else if (c === '(' || c === '[' || c === '{') {
            if (depth === 0) return c === '[';
            depth--;
        } else if (c === ';' && depth === 0) return false;
    }
    return false;
}

function pieced(skeleton, string) {
    if (TAIL.test(string.value)) return 'glued on';
    if (LADDER.test(string.value) && listed(skeleton, string.start)) return 'in a list of units';
    if (SHORT.test(string.value) && SPLIT.test(skeleton.slice(Math.max(0, string.start - 80), string.start))) return 'beside a division';
    return '';
}

function counted(value) {
    for (const match of value.matchAll(COUNTED)) {
        const [, name, gap, unit] = match;
        const before = value[match.index - 1] || '';
        if (new RegExp('^(?:' + BYTES + ')$').test(unit)) return { kind: 'size', text: match[0] };
        if (gap) return { kind: 'time', text: match[0] };
        if (/[\w[;=]/.test(before) || !TIMED.test(name)) continue;
        return { kind: 'time', text: match[0] };
    }
    return null;
}

function plainUnitsViolations(relative, content) {
    const source = serde.production(relative, content);
    if (!source || relative === OWNER || relative.startsWith(KEYMAP) || HELP.test(relative)) return [];
    const { skeleton } = source;
    const found = new Map();
    const add = (index, what, use) => {
        const line = skeleton.slice(0, index).split('\n').length;
        if (!found.has(line)) found.set(line, { rule: 'plain-units', line, what, use });
    };
    for (const string of source.strings) {
        if (LIMIT.test(string.value)) continue;
        const noun = NOUN.test(string.value);
        const piece = pieced(skeleton, string);
        const hit = counted(string.value);
        const aged = AGED.test(string.value);
        const typed = string.value.match(TYPED);
        if (!noun && !piece && !hit && !aged && !typed) continue;
        const around = callers(skeleton, string.start);
        if (around.some(name => TOLD.test(name))) continue;
        if (hit && hit.kind === 'size') add(string.start, 'writes a size by hand (' + hit.text + ')', SIZE_USE);
        else if (hit) add(string.start, 'writes a time by hand (' + hit.text + ')', TIME_USE);
        else if (aged) add(string.start, 'writes an age by hand', TIME_USE);
        else if (typed) add(string.start, 'types a size or a time in another form (' + typed[0] + ')', SIZE_USE + '; ' + TIME_USE);
        else if (piece) add(string.start, 'builds a size or a time by hand ("' + string.value.trim() + '" ' + piece + ')', SIZE_USE + '; ' + TIME_USE);
        else if (around.includes('plural')) add(string.start, 'writes a time by hand ("' + string.value + '")', TIME_USE);
    }
    return [...found.values()].sort((a, b) => a.line - b.line);
}

module.exports = { TREE_RULES, OWNER, plainUnitsViolations };
