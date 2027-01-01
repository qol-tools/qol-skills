'use strict';

const serde = require('./rust-serde.cjs');

const LABELS = { linux: 'Linux', macos: 'macOS', windows: 'Windows' };
const SYSTEMS = Object.keys(LABELS);
const REST = /^(?:unsupported|fallback|other)$/;
const SESSIONS = /\/(?:x11|wayland)[^/]*(?:\/|\.rs$)/;
const APART = /(?:^|\/)(?:doctor|cli|tests?|benches|examples)(?:\/|\.rs$)|_tests?\.rs$/;
const TYPE = 'NotHere';
const MADE = /\bNotHere\s*::\s*new\s*\(/g;
const REFUSES = /^(?:return\s+)?(?:(?:\w+\s*::\s*)*bail\s*!\s*[({[]|Err\s*\()/;
const PASSES_ON = /^(?:\w+\s*::\s*)*(\w+)\s*\([^()]*\)$/;
const IGNORED = /^(?:let\s+_\s*=\s*[^;]+;\s*)+/;

function closing(skeleton, open) {
    let depth = 0;
    for (let at = open; at < skeleton.length; at++) {
        const c = skeleton[at];
        if (c === '{' || c === '(' || c === '[') depth++;
        else if (c === '}' || c === ')' || c === ']') { depth--; if (depth === 0) return at; }
    }
    return skeleton.length;
}

function adapterOf(file) {
    return /\/platform\/([^/]+?)(?:\.rs)?(?:\/|$)/.exec(file)?.[1] ?? null;
}

function systemsOf(file, files, listed) {
    if (SESSIONS.test(file)) return [];
    const adapter = adapterOf(file);
    if (SYSTEMS.includes(adapter)) return listed.filter(system => system === adapter);
    if (!adapter || !REST.test(adapter)) return [];
    const folder = file.slice(0, file.indexOf('/platform/') + '/platform/'.length);
    const own = new Set(files.filter(other => other.startsWith(folder)).map(adapterOf));
    return listed.filter(system => !own.has(system));
}

function functions(skeleton) {
    const traits = [...skeleton.matchAll(/\btrait\s+\w+[^{;]*\{/g)].map(match => {
        const open = match.index + match[0].length - 1;
        return [open, closing(skeleton, open)];
    });
    const found = [];
    for (const match of skeleton.matchAll(/\bfn\s+(\w+)/g)) {
        const open = match.index + skeleton.slice(match.index).search(/[{;]/);
        if (skeleton[open] !== '{') continue;
        const end = closing(skeleton, open);
        found.push({
            name: match[1],
            index: match.index,
            open,
            end,
            byDefault: traits.some(([from, to]) => match.index > from && match.index < to),
            body: skeleton.slice(open + 1, end).trim().replace(IGNORED, '').replace(/;$/, '').trim(),
        });
    }
    return found;
}

function refusing(all) {
    const alone = body => REFUSES.test(body) && closing(body, body.search(/[({[]/)) === body.length - 1;
    const own = all.filter(fn => !fn.byDefault);
    const refused = new Set(own.filter(fn => alone(fn.body)));
    for (let grown = true; grown;) {
        grown = false;
        const names = new Set([...refused].map(fn => fn.name));
        for (const fn of own) {
            if (refused.has(fn) || !names.has(PASSES_ON.exec(fn.body)?.[1])) continue;
            refused.add(fn);
            grown = true;
        }
    }
    return refused;
}

function said(skeleton, all) {
    const names = new Set([TYPE]);
    for (const match of skeleton.matchAll(/\b(?:const|static)\s+(\w+)\s*:\s*(?:\w+\s*::\s*)*NotHere\b/g)) names.add(match[1]);
    const speaks = body => [...body.matchAll(/\w+/g)].some(word => names.has(word[0]));
    for (let grown = true; grown;) {
        grown = false;
        for (const fn of all) {
            if (names.has(fn.name) || !speaks(fn.body)) continue;
            names.add(fn.name);
            grown = true;
        }
    }
    return speaks;
}

function claims(source) {
    return [...source.skeleton.matchAll(MADE)].map(match => {
        const open = match.index + match[0].length - 1;
        const end = closing(source.skeleton, open);
        const list = source.skeleton.indexOf('[', open);
        const stop = list < 0 || list > end ? open : closing(source.skeleton, list);
        const actions = source.strings.filter(text => text.start > open && text.end <= stop).map(text => text.value);
        return { index: match.index, end, actions };
    });
}

function refusals({ files, read, listed }) {
    const raw = [];
    const made = [];
    for (const file of files) {
        if (APART.test(file)) continue;
        const systems = systemsOf(file, files, listed);
        if (!systems.length) continue;
        const source = serde.production(file, read(file) ?? '');
        if (!source) continue;
        const { skeleton } = source;
        const line = index => skeleton.slice(0, index).split('\n').length;
        const all = functions(skeleton);
        const named = claims(source);
        for (const claim of named) made.push({ file, line: line(claim.index), systems, actions: claim.actions });
        const refused = refusing(all);
        const speaks = said(skeleton, all);
        for (const fn of all) {
            if (!refused.has(fn) || speaks(fn.body)) continue;
            raw.push({ file, line: line(fn.index), systems, what: 'fn ' + fn.name + ' only refuses' });
        }
        const inside = at => named.some(claim => at > claim.index && at < claim.end) || [...refused].some(fn => at > fn.open && at < fn.end);
        for (const text of source.strings) {
            const own = systems.find(system => new RegExp('^' + LABELS[system] + ' (?:has no|does not|cannot|can.t|never)\\b').test(text.value));
            if (!own || /\{/.test(text.value) || inside(text.start)) continue;
            raw.push({ file, line: line(text.start), systems, what: '"' + text.value + '"' });
        }
    }
    return { raw, made };
}

module.exports = { LABELS, SYSTEMS, refusals };
