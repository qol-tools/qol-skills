'use strict';

const serde = require('./rust-serde.cjs');

const TREE_RULES = ['empty-list'];
const OWNER = 'libs/runtime/src/absent.rs';
const KEYMAP = 'plugins/keyremap/';
const APART = /(?:^|\/)(?:doctor|cli|tests?|benches)(?:\/|\.rs$)|_tests\.rs$|\/build\.rs$/;
const WORDED = [
    /^Nothing (?:(?:here|found|yet|joined)(?: yet)?[.!]?$|(?:installed|running|connected|set up|saved|to (?:choose|allow|remove|show|see|pick|list|open))\b(?!:))/,
    /^None yet\b/,
    /^No [^.{}]+ yet\b/,
    /^No (?:[\w-]+ ){1,3}(?:is|are) (?:open|connected|running|waiting|here|saved|installed|paired|found)\b/,
    /^This [\w -]+ is empty[.!]?$/,
];
const BARE = /^(?:empty|none)[.!]?$/i;
const NOTHING_LEFT = /(?:(?<![\w.)\]]\s*)\b0\s*=>|\bempty_message\b[\w.()\s]*\.unwrap_or(?:_else)?\(\s*(?:\|\|)?)\s*$/;
const COUNTED = /\bformat!\(\s*"[^"]*"\s*,\s*[\w.]+\.len\(\)\s*,\s*plural\(/g;
const SETTINGS = /^(?:libs\/gpui\/src\/settings_panel|apps\/tray\/src\/settings_surface)\//;
const NAMED = /^No [a-z]/;
const LOOSE = /\byet\b|[.!]$|^No\b|^\s*$/i;
const TOLD = /^(?:bail|anyhow|ensure|panic|unreachable|todo|assert\w*|debug_assert\w*|e?println|e?print|probe\w*|trace|debug|info|warn|error|expect|context|with_context|cancel|fault)$/;
const USE = 'no("saved lights") from qol_runtime: "No" plus what is missing, with no "yet" and no full stop, given to kit.empty(..), settings_empty(..) or a row; how to fill the list goes on the second line';

const COUNT_USE = 'count_label(count, noun) from settings_panel/entry_form.rs: "No folders", "1 folder", "3 folders"';

function caller(skeleton, from) {
    let depth = 0;
    for (let at = from - 1; at >= 0; at--) {
        const c = skeleton[at];
        if (c === ')' || c === ']' || c === '}') depth++;
        else if (c === '(' || c === '[' || c === '{') {
            if (depth > 0) { depth--; continue; }
            const name = skeleton.slice(Math.max(0, at - 80), at).match(/((?:\w+::)*\w+)\s*!?\s*$/);
            return { name: name ? name[1] : '', first: !skeleton.slice(at + 1, from).includes(',') };
        } else if (c === ';' && depth === 0) break;
    }
    return { name: '', first: false };
}

function emptyListViolations(relative, content) {
    const source = serde.production(relative, content);
    if (!source || relative === OWNER || relative.startsWith(KEYMAP) || APART.test(relative)) return [];
    const { skeleton } = source;
    const found = new Map();
    for (const string of source.strings) {
        const { value } = string;
        if (/\n$/.test(value)) continue;
        const { name, first } = caller(skeleton, string.start);
        if (TOLD.test(name.split('::').pop())) continue;
        const loose = /^(?:qol_runtime::)?no$/.test(name) && LOOSE.test(value);
        const row = first && /(?:^|::)Row::new$/.test(name) && NAMED.test(value);
        const bare = BARE.test(value) && (/(?:^|::)settings_tag$/.test(name) && first || NOTHING_LEFT.test(skeleton.slice(Math.max(0, string.start - 160), string.start)));
        if (!loose && !row && !bare && !WORDED.some(form => form.test(value))) continue;
        const line = skeleton.slice(0, string.start).split('\n').length;
        if (!found.has(line)) found.set(line, { rule: 'empty-list', line, what: 'words an empty list by hand ("' + value + '")', use: USE });
    }
    if (SETTINGS.test(relative)) {
        for (const match of skeleton.matchAll(COUNTED)) {
            const line = skeleton.slice(0, match.index).split('\n').length;
            if (!found.has(line)) found.set(line, { rule: 'empty-list', line, what: 'counts a list by hand, so an empty one reads "0 items"', use: COUNT_USE });
        }
    }
    return [...found.values()].sort((a, b) => a.line - b.line);
}

function namesWhatIsMissing(text) {
    const [title, ...rest] = String(text).split(/(?<=\.) /);
    if (!NAMED.test(title) || /\byet\b/.test(text)) return false;
    return rest.length === 0 ? !/[.!]$/.test(title) : /\.$/.test(text);
}

module.exports = { TREE_RULES, OWNER, emptyListViolations, namesWhatIsMissing };
