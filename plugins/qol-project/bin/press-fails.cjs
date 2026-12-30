'use strict';

const serde = require('./rust-serde.cjs');

const TREE_RULES = ['press-fails'];
const HOTKEYS = 'apps/tray/src/hotkeys/';
const RUNNER = 'apps/tray/src/plugins/action_executor/';
const PLUGIN = /^plugins\/(?!keyremap\/|template\/)[^/]+\/src\//;
const APART = /(?:^|\/)(?:doctor|cli|tests?|benches|examples)(?:\/|\.rs$)|_tests?\.rs$/;
const RUNS = /\b(?:try_)?execute_action(?:_with_input)?\s*\(/g;
const EXIT = /\blet\s+_\s*=\s*\w+\s*\.\s*wait\s*\(\s*\)/g;
const ARM = /\b\w*(?:Command|Action|Request)\s*::\s*(\w+)\b/g;
const CASE = /\bif\s+(?:let\s+|matches!\s*\([^{};]*?)\w*(?:Command|Action|Request)\s*::\s*(\w+)\b[^{};]*\{/g;
const QUIET = /^(?:Kill|Stop|Shutdown|Quit|Tick|Reload|Input)$/;
const FAILED = /\bif\s+let\s+Err\s*\(\s*\w+\s*\)\s*=/g;
const ONLY_ASKED = /\bif\s+(?!let\b)[^{};]*\)\s*\.\s*is_err\s*\(\s*\)\s*\{/g;
const CLOSED = /\.\s*(?:send|try_send|update)\s*\(/;
const FAILED_ARM = /\bErr\s*\(\s*\w+\s*\)\s*=>/g;
const ASIDE = /\b(?:save_\w+|\w+_save|persist\w*)\b|=\s*spawned\s*$|\bset_pairable\s*\(\s*false\b/;
const BEHIND = /^(?:adopt_\w+|track_discovered_device|(?:trace|probe)_\w+)$/;
const HANDS_ON = /(?:\bNone|\bVec\s*::\s*new\s*\(\s*\))\s*;?\s*}?\s*$/;
const OPENS = /\bopen_\w*settings\w*\b/;
const TRACED = /\boutcome=(?:failed|error)\b/;
const LOGS = /\b(?:log|tracing)\s*::\s*(?:warn|error|info|debug|trace)\s*!|\beprintln\s*!/;
const TELLS = /\bsend_failure\b|\bcould_not\b|\bReadResult\s*::\s*Error\b|\bErr\s*\(|\b\w*(?:error|failure|notice|status)\w*\s*=(?!=)|\b(?:reply|respond|answer|fail|tell\w*|show_\w+)\s*\(/;
const DEPTH = 3;
const PRESS = 'action_executor::press(..), which runs the action and shows a pop-up when it fails';
const TELL = 'send_failure(&could_not("open the settings").logged(error)) from qol_plugin_daemon::notification, which logs the raw error and shows "Could not open the settings. Try again.", or answer the request with ReadResult::Error so the tray shows it';

function closing(skeleton, open) {
    let depth = 0;
    for (let at = open; at < skeleton.length; at++) {
        const c = skeleton[at];
        if (c === '{' || c === '(' || c === '[') depth++;
        else if (c === '}' || c === ')' || c === ']') { depth--; if (depth === 0) return at; }
    }
    return skeleton.length;
}

function armBody(skeleton, from) {
    let depth = 0;
    for (let at = from; at < skeleton.length; at++) {
        const c = skeleton[at];
        if (c === '{' || c === '(' || c === '[') depth++;
        else if (c === '}' || c === ')' || c === ']') { if (depth === 0) return null; depth--; }
        else if (depth === 0 && (c === ';' || c === ',')) return null;
        else if (depth === 0 && c === '=' && skeleton[at + 1] === '>') {
            const start = at + 2 + skeleton.slice(at + 2).search(/\S/);
            if (skeleton[start] === '{') return [start, closing(skeleton, start)];
            let inner = 0;
            for (let end = start; end < skeleton.length; end++) {
                const d = skeleton[end];
                if (d === '{' || d === '(' || d === '[') inner++;
                else if (d === '}' || d === ')' || d === ']') { if (inner === 0) return [start, end]; inner--; }
                else if (d === ',' && inner === 0) return [start, end];
            }
            return null;
        }
    }
    return null;
}

function around(skeleton, inside) {
    let depth = 0;
    for (let at = inside; at >= 0; at--) {
        if (skeleton[at] === '}') depth++;
        else if (skeleton[at] === '{') { if (depth === 0) return skeleton.slice(at, closing(skeleton, at) + 1); depth--; }
    }
    return skeleton;
}

function functions(skeleton) {
    const found = new Map();
    for (const match of skeleton.matchAll(/\bfn\s+(\w+)/g)) {
        const open = skeleton.slice(match.index).search(/[{;]/) + match.index;
        if (skeleton[open] === '{') found.set(match[1], [open, closing(skeleton, open)]);
    }
    return found;
}

function pressed(skeleton) {
    const all = functions(skeleton);
    const spans = [];
    const seen = new Set();
    const visit = (span, depth) => {
        spans.push(span);
        if (depth === DEPTH) return;
        for (const call of skeleton.slice(...span).matchAll(/(?:\bself\s*\.\s*|\bSelf\s*::\s*|(?<![\w.:]))(\w+)\s*\(/g)) {
            if (seen.has(call[1]) || !all.has(call[1]) || BEHIND.test(call[1])) continue;
            seen.add(call[1]);
            visit(all.get(call[1]), depth + 1);
        }
    };
    for (const arm of skeleton.matchAll(ARM)) {
        if (QUIET.test(arm[1])) continue;
        const body = armBody(skeleton, arm.index);
        if (body) visit(body, 0);
    }
    for (const branch of skeleton.matchAll(CASE)) {
        if (QUIET.test(branch[1])) continue;
        const open = branch.index + branch[0].length - 1;
        visit([open, closing(skeleton, open)], 0);
    }
    return spans;
}

function pressFailViolations(relative, content) {
    const tray = relative.startsWith(HOTKEYS) || relative.startsWith(RUNNER);
    if (!tray && !PLUGIN.test(relative)) return [];
    if (APART.test(relative)) return [];
    const source = serde.production(relative, content);
    if (!source) return [];
    const { skeleton } = source;
    const found = new Map();
    const add = (index, what, use) => {
        const line = skeleton.slice(0, index).split('\n').length;
        if (!found.has(line)) found.set(line, { rule: 'press-fails', line, what, use });
    };
    if (relative.startsWith(HOTKEYS)) {
        for (const run of skeleton.matchAll(RUNS)) add(run.index, 'runs an action from a key without telling the user when it fails', PRESS);
    }
    if (relative.startsWith(RUNNER)) {
        for (const exit of skeleton.matchAll(EXIT)) add(exit.index, 'drops how the program a key started ended', 'its exit status, and tell(..) when it failed');
    }
    if (tray) return [...found.values()].sort((a, b) => a.line - b.line);
    const spans = pressed(skeleton);
    for (const failed of skeleton.matchAll(FAILED)) {
        const open = failed.index + skeleton.slice(failed.index).indexOf('{');
        const tried = skeleton.slice(failed.index, open);
        const ran = spans.some(([from, to]) => from <= failed.index && failed.index < to);
        if (!OPENS.test(tried) && (!ran || ASIDE.test(tried))) continue;
        const block = skeleton.slice(open, closing(skeleton, open) + 1);
        if (LOGS.test(block) && !TELLS.test(block)) add(failed.index, 'only logs why a pressed action failed', TELL);
    }
    for (const failed of skeleton.matchAll(FAILED_ARM)) {
        if (!spans.some(([from, to]) => from <= failed.index && failed.index < to)) continue;
        const arm = armBody(skeleton, failed.index);
        const block = arm ? skeleton.slice(...arm) : '';
        if (LOGS.test(block) && !TELLS.test(block) && !HANDS_ON.test(block)) add(failed.index, 'only logs why a pressed action failed', TELL);
    }
    for (const failed of skeleton.matchAll(ONLY_ASKED)) {
        if (!spans.some(([from, to]) => from <= failed.index && failed.index < to) || ASIDE.test(failed[0]) || CLOSED.test(failed[0])) continue;
        const open = failed.index + failed[0].length - 1;
        if (!TELLS.test(skeleton.slice(open, closing(skeleton, open) + 1))) add(failed.index, 'sees that a pressed action failed and says nothing', TELL);
    }
    for (const { start, end } of source.strings) {
        if (!TRACED.test(content.slice(start, end))) continue;
        if (!spans.some(([from, to]) => from <= start && start < to)) continue;
        if (!TELLS.test(around(skeleton, start))) add(start, 'only traces that a pressed action failed', TELL);
    }
    return [...found.values()].sort((a, b) => a.line - b.line);
}

module.exports = { TREE_RULES, pressFailViolations };
