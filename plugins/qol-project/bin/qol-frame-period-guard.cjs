'use strict';

const serde = require('./rust-serde.cjs');
const added = require('./rust-added.cjs');

const SCOPE = [/^libs\/gpui\//, /(?:^|\/)src\/ui\//, /(?:^|\/)[^/]*picker[^/]*(?:\/|\.rs$)/];
const EXEMPT = /^(?:vendor\/gpui|libs\/frame-pacing)\//;
const MILLIS = /\bDuration\s*::\s*from_millis\s*\(\s*(\d[\d_]*)\w*\s*\)/g;
const DIVIDED = /\bDuration\s*::\s*(from_nanos|from_micros)\s*\(\s*(\d[\d_]*)\w*\s*\/\s*(\d[\d_]*)\w*\s*\)/g;
const CONSTANT = /\b(?:const|static)\s+(FRAME_\w+)\s*:\s*([^=;]*)/g;
const TIMED_TYPE = /\b(?:Duration|Instant|[ui](?:8|16|32|64|128|size)|Atomic\w+)\b/;
const TIME_UNIT = /_(?:MS|US|NS|MILLIS|MICROS|NANOS|SECS|HZ|FPS)$/;
const FRAME_MILLIS = new Set(['16', '17', '33']);
const SECOND = { from_nanos: '1000000000', from_micros: '1000000' };

function inScope(file) {
    const relative = added.repoPath(file);
    return !EXEMPT.test(relative) && SCOPE.some(pattern => pattern.test(relative));
}

function digits(text) {
    return text.replace(/_/g, '');
}

function scan(file, content) {
    if (!inScope(file)) return [];
    const source = serde.production(file, content);
    if (!source) return [];
    const code = source.skeleton;
    const found = [];
    const add = (match, shown, text) => found.push({
        key: shown,
        line: added.lineAt(code, match.index),
        text: `${shown} hardcodes a frame period; ${text}`,
    });
    for (const match of code.matchAll(MILLIS)) {
        if (FRAME_MILLIS.has(digits(match[1]))) add(match, match[0].replace(/\s+/g, ''), 'take the period from qol_frame_pacing');
    }
    for (const match of code.matchAll(DIVIDED)) {
        if (digits(match[2]) === SECOND[match[1]]) add(match, match[0].replace(/\s+/g, ''), 'take the period from qol_frame_pacing');
    }
    for (const match of code.matchAll(CONSTANT)) {
        if (!TIMED_TYPE.test(match[2]) && !TIME_UNIT.test(match[1])) continue;
        add(match, `const ${match[1]}`, 'a frame period or budget comes from qol_frame_pacing, not a constant of this crate');
    }
    return found;
}

function newViolations(file, baseline, content) {
    return added.addedViolations(file, baseline, content, scan);
}

module.exports = { newViolations, formatViolations: added.formatViolations };
