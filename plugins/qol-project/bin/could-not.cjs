'use strict';

const serde = require('./rust-serde.cjs');

const TREE_RULES = ['could-not'];
const OWNER = 'libs/runtime/src/could_not.rs';
const KEYMAP = 'plugins/keyremap/';
const DRAWS = /\b(?:qol_)?gpui\s*::|\bcrate\s*::\s*kit\b|\bsend_(?:activatable_)?notification\w*\b|\bsend_banner\b|\bNotification\s*::\s*new\b|\bNotice\s*::\s*Failure\b/;
const WINDOW = /\b(?:qol_)?gpui\s*::|\bcrate\s*::\s*kit\b/;
const APART = /(?:^|\/)(?:doctor|cli|tests?|benches)(?:\/|\.rs$)|\/build\.rs$/;
const WORDED = [
    /^(?:couldn.t|can.t|failed to|unable to|error[ :]+\w)/i,
    /^[A-Z][^.{}]* failed[.!]?(?:\s|$)/,
    /^ ?[A-Z{][^.:]*[^\s.:] could ?n(?:o|.)t \w+/,
    /^[^.]*\S (?:did not|didn.t) work\b/i,
    /[.!] (?:couldn.t|failed to|unable to)\b/i,
];
const TOLD = /^(?:bail|anyhow|ensure|panic|unreachable|todo|assert\w*|debug_assert\w*|e?println|e?print|probe\w*|trace|debug|info|warn|error|expect|context|with_context|cancel|fault)$|Result::fail$/;
const RAW = /\b(?:error|err|cause|e)\s*\.\s*to_string\s*\(\s*\)/g;
const HOLE = /\{(?:error|err|cause|e)(?::[^}]*)?\}/;
const SHOWS = /^(?:notice|empty|because|could_not|tell|fail|notify|toast|timed|banner_line|settings_failure|settings_error_line|send_(?:activatable_)?notification\w*|send_banner|set_\w*error|show_\w+|SettingsFeedback::new|Refusal::new|Notification::new|Toast::\w+)$/;
const KEPT = /\b\w*(?:error|failure|message|notice)\s*=\s*(?:Some\s*\(\s*)?$/;
const USE = 'could_not("save the hotkey") from qol_runtime: "Could not" plus what failed, .caused_by(&error) or .logged(error) to send the raw error to the log, .because(..) or a Refusal for a reason written for people, and send_failure(&..) for a pop-up';

function callers(skeleton, from) {
    const names = [];
    let depth = 0;
    for (let at = from - 1; at >= 0; at--) {
        const c = skeleton[at];
        if (c === ')' || c === ']' || c === '}') depth++;
        else if (c === '(' || c === '[') {
            if (depth > 0) { depth--; continue; }
            const name = skeleton.slice(Math.max(0, at - 80), at).match(/((?:\w+::)?\w+)\s*!?\s*$/);
            if (name) names.push({ name: name[1], at });
        } else if (c === '{') {
            if (depth > 0) { depth--; continue; }
            if (!/\|\s*$/.test(skeleton.slice(Math.max(0, at - 20), at))) return names;
        } else if (c === ';' && depth === 0) return names;
    }
    return names;
}

const last = name => name.split('::').pop();
const told = around => around.some(call => TOLD.test(call.name) || TOLD.test(last(call.name)));

function shown(skeleton, from, around) {
    if (around.some(call => SHOWS.test(call.name) || SHOWS.test(last(call.name)))) return true;
    if (!WINDOW.test(skeleton)) return false;
    const outer = around.filter(call => /^(?:format|Some)$/.test(call.name)).pop();
    const start = outer ? outer.at - outer.name.length : from;
    return [from, start].some(at => KEPT.test(skeleton.slice(Math.max(0, at - 80), at).replace(/\bSome\s*\(\s*$|!\s*$/, '')));
}

function couldNotViolations(relative, content) {
    const source = serde.production(relative, content);
    if (!source || relative === OWNER || relative.startsWith(KEYMAP) || APART.test(relative)) return [];
    const { skeleton } = source;
    if (!DRAWS.test(skeleton)) return [];
    const found = new Map();
    const add = (index, what) => {
        const line = skeleton.slice(0, index).split('\n').length;
        if (!found.has(line)) found.set(line, { rule: 'could-not', line, what, use: USE });
    };
    for (const string of source.strings) {
        const worded = WORDED.some(form => form.test(string.value));
        const raw = HOLE.test(string.value);
        if (!worded && !raw) continue;
        const around = callers(skeleton, string.start);
        if (told(around)) continue;
        if (raw && shown(skeleton, string.start, around)) add(string.start, 'shows the raw error text ("' + string.value + '")');
        else if (worded) add(string.start, 'words a failure by hand ("' + string.value + '")');
    }
    for (const raw of skeleton.matchAll(RAW)) {
        const around = callers(skeleton, raw.index);
        if (told(around)) continue;
        if (shown(skeleton, raw.index, around)) add(raw.index, 'shows the raw error text (' + raw[0].replace(/\s+/g, '') + ')');
    }
    return [...found.values()].sort((a, b) => a.line - b.line);
}

module.exports = { TREE_RULES, OWNER, callers, told, couldNotViolations };
