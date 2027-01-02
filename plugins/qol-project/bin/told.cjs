'use strict';

const rust = require('./rust-serde.cjs');

const REPLY = 'ReadResult';
const QUEUED = { type: REPLY, name: 'Command' };
const ASKED = /\b[A-Z]\w*::ask\b|\bAnswer\b|\banswer\b/;
const CARD = /\b(send_banner|send_notification|send_notification_with_layout)\s*\(/;
const CATCH_ALL = /^\s*(?:[a-z]\w*|Some\s*\(\s*[a-z]\w*\s*\))\s*$/;
const DEPTH = 5;

function bodyEnd(text, from) {
    let depth = 0;
    for (let at = from; at < text.length; at++) {
        const ch = text[at];
        if ('([{'.includes(ch)) depth++;
        if (')]}'.includes(ch) && --depth < 0) return at;
        if (ch === ',' && depth === 0) return at;
        if (ch === '}' && depth === 0 && text.slice(from, at).trimStart().startsWith('{')) return at + 1;
    }
    return text.length;
}

function patternStart(text, arrow) {
    let depth = 0;
    for (let at = arrow - 1; at >= 0; at--) {
        const ch = text[at];
        if (')]'.includes(ch)) depth++;
        if ('(['.includes(ch) && --depth < 0) return at + 1;
        if (depth === 0 && ',{}'.includes(ch)) {
            if (ch === '}' && /^\s*(?:\||if\b|$)/.test(text.slice(at + 1, arrow))) {
                at = text.lastIndexOf('{', at);
                continue;
            }
            return at + 1;
        }
    }
    return 0;
}

function armsOf(file, lexed) {
    const { skeleton, strings } = lexed;
    return [...skeleton.matchAll(/=>/g)].map(({ index }) => {
        const from = patternStart(skeleton, index);
        const end = bodyEnd(skeleton, index + 2);
        return {
            file,
            at: from,
            pattern: skeleton.slice(from, index),
            literals: strings.filter(string => string.start >= from && string.start < index).map(string => string.value),
            body: skeleton.slice(index + 2, end),
        };
    });
}

function translated(arms) {
    return arms.flatMap(({ pattern, body }) => {
        const own = pattern.match(/^\s*([A-Z]\w*)::([A-Z]\w*)/);
        const reply = body.match(/^\s*\{?\s*ReadResult::(\w+)/);
        return own && reply && own[1] !== REPLY ? [{ type: own[1], name: own[2], reply: reply[1] }] : [];
    });
}

function functionsOf(file, lexed) {
    return [...lexed.skeleton.matchAll(/\bfn\s+(\w+)/g)].flatMap(match => {
        const open = lexed.skeleton.slice(match.index).search(/[{;]/) + match.index;
        if (lexed.skeleton[open] !== '{') return [];
        const head = lexed.skeleton.slice(match.index, open);
        return [{ file, at: match.index, name: match[1], returns: head.match(/->([\s\S]*)/)?.[1] ?? '', answers: false, body: lexed.skeleton.slice(open, rust.matchForward(lexed.skeleton, open)) }];
    });
}

function readPlugin(files, read) {
    const out = { arms: [], functions: new Map(), skeletons: new Map(), queued: [QUEUED] };
    for (const file of files) {
        const lexed = rust.production(file, read(file) ?? '');
        if (!lexed) continue;
        out.skeletons.set(file, lexed.skeleton);
        out.arms.push(...armsOf(file, lexed));
        for (const fn of functionsOf(file, lexed)) out.functions.set(fn.name, [...(out.functions.get(fn.name) ?? []), fn]);
    }
    const own = translated(out.arms);
    const replies = new RegExp(`\\b(?:${[REPLY, ...new Set(own.map(({ type }) => type))].join('|')})\\b`);
    for (const fn of [...out.functions.values()].flat()) fn.answers = replies.test(fn.returns);
    out.queued.push(...own.filter(({ reply }) => reply === QUEUED.name));
    return out;
}

function answeringBody(plugin, arm) {
    const owner = [...plugin.functions.values()].flat().find(fn => fn.file === arm.file && fn.at < arm.at && arm.at < fn.at + fn.body.length + 400 && fn.body.includes(arm.body));
    return Boolean(owner?.answers);
}

function steps(plugin, node) {
    const called = [...node.body.matchAll(/(?<![.\w])(?:\w+::)*([a-z_]\w*)\s*\(/g)].flatMap(([, name]) => plugin.functions.get(name) ?? []).filter(fn => fn.answers || node.follow);
    const named = [...node.body.matchAll(/\b[A-Z]\w*::([A-Z]\w*)\b(?!\s*::)/g)].map(([, name]) => name);
    const arms = named.flatMap(name => plugin.arms.filter(arm => new RegExp(`::${name}\\b`).test(arm.pattern) && answeringBody(plugin, arm)));
    return [...called, ...arms];
}

function startOf(plugin, id) {
    const named = plugin.arms.filter(arm => arm.literals.includes(id));
    if (named.some(arm => answeringBody(plugin, arm))) return named;
    const caught = plugin.arms.filter(arm => CATCH_ALL.test(arm.pattern) && answeringBody(plugin, arm) && /\b[A-Z]\w*::/.test(arm.body));
    return [...named, ...caught];
}

function trail(plugin, id) {
    let front = startOf(plugin, id);
    const seen = new Set(front);
    for (let depth = 0; depth < DEPTH && front.length; depth++) {
        const next = front.flatMap(node => steps(plugin, node)).filter(node => !seen.has(node));
        next.forEach(node => seen.add(node));
        front = [...new Set(next)];
    }
    return [...seen];
}

function lineOf(plugin, node) {
    const text = plugin.skeletons.get(node.file);
    return text.slice(0, node.at + text.slice(node.at).search(/\S/)).split('\n').length;
}

function spot(plugin, nodes, wanted) {
    const node = nodes.find(({ body }) => wanted.test(body));
    return node ? { file: node.file, line: lineOf(plugin, node) } : null;
}

function queuedAt(plugin, id) {
    const nodes = trail(plugin, id);
    const queued = new RegExp(`\\b(?:${plugin.queued.map(({ type, name }) => `${type}::${name}`).join('|')})\\s*(?:\\(|\\))`);
    return spot(plugin, nodes.filter(({ body }) => !ASKED.test(body)), queued);
}

function cardAt(plugin, id) {
    return spot(plugin, trail(plugin, id), CARD);
}

function shownVerbs(source) {
    const body = source.match(/fn seen\(self\) -> Seen \{([\s\S]*?)\n    \}/)?.[1];
    if (!body) return null;
    const shown = body.match(/([\s\S]*?)=>\s*Seen::OnScreen/)?.[1] ?? '';
    return new Set([...shown.matchAll(/Self::(\w+)/g)].map(([, name]) => name.replace(/\B[A-Z]/g, letter => `-${letter}`).toLowerCase()));
}

module.exports = { cardAt, queuedAt, readPlugin, shownVerbs };
