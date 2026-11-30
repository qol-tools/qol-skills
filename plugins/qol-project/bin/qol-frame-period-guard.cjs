'use strict';

const serde = require('./rust-serde.cjs');
const added = require('./rust-added.cjs');
const motion = require('./qol-motion-guard.cjs');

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

const DECLARATION = /\b(?:const|static)\s+(\w+)\s*:/g;

function declarations(code) {
    const found = [];
    for (const match of code.matchAll(DECLARATION)) {
        let depth = 0;
        let at = match.index + match[0].length;
        for (; at < code.length; at++) {
            const c = code[at];
            if ('([{'.includes(c)) depth++;
            else if (')]}'.includes(c)) depth--;
            else if (depth === 0 && c === ';') break;
        }
        found.push({ name: match[1], start: match.index, end: at });
    }
    return found;
}

function waitsOnlyInQuietLoops(code, index, loops, declared) {
    const owner = declared.find(item => item.start <= index && index < item.end);
    const uses = owner
        ? [...code.matchAll(new RegExp(`\\b${owner.name}\\b`, 'g'))].map(match => match.index).filter(at => at < owner.start || at >= owner.end)
        : [index];
    if (uses.length === 0) return false;
    return uses.every(at => {
        const around = loops.filter(loop => loop.head <= at && at < loop.close);
        return around.length > 0 && around.every(loop => !loop.draws);
    });
}

function scan(file, content) {
    if (!inScope(file)) return [];
    const source = serde.production(file, content);
    if (!source) return [];
    const code = source.skeleton;
    const loops = motion.drawingLoops(code);
    const declared = declarations(code);
    const found = [];
    const add = (match, shown, text) => found.push({
        key: shown,
        line: added.lineAt(code, match.index),
        text: `${shown} hardcodes a frame period; ${text}`,
    });
    for (const match of code.matchAll(MILLIS)) {
        if (FRAME_MILLIS.has(digits(match[1])) && !waitsOnlyInQuietLoops(code, match.index, loops, declared)) add(match, match[0].replace(/\s+/g, ''), 'take the period from qol_frame_pacing');
    }
    for (const match of code.matchAll(DIVIDED)) {
        if (digits(match[2]) === SECOND[match[1]] && !waitsOnlyInQuietLoops(code, match.index, loops, declared)) add(match, match[0].replace(/\s+/g, ''), 'take the period from qol_frame_pacing');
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
