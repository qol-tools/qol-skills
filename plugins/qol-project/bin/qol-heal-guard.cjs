'use strict';

const serde = require('./rust-serde.cjs');
const added = require('./rust-added.cjs');

const HEAL_FN = /\bfn\s+((?:heal|repair)_\w+)/g;
const HEAL_IMPL = /\bimpl\b[^{};]*?\bHeal\s+for\s+([A-Za-z_][\w:]*)/g;
const HEAL_TRAIT = /\btrait\s+Heal\b/;
const CONFORMANCE = /\bheal\s*::\s*conformance\s*\(/;
const DELAY = /(?<!\bfn\s+)(?:(?<![.\w:])(?:\w+\s*::\s*)*(?:sleep|sleep_until|interval|interval_at|Timer\s*::\s*(?:after|interval|at))|\.\s*timer)\s*\(/g;

const TRIGGER = /\bTrigger\s*::\s*(\w+)/g;
const REVERSIBLE = /\bTier\s*::\s*Reversible\b/;
const CONSTANT = /\b[A-Z][A-Z0-9_]*\b/g;

function fnBody(text, name) {
    const start = new RegExp(`\\bfn\\s+${name}\\s*\\(`).exec(text);
    if (!start) return null;
    const open = text.indexOf('{', start.index);
    if (open < 0) return null;
    let depth = 0;
    for (let i = open; i < text.length; i++) {
        if (text[i] === '{') depth++;
        else if (text[i] === '}' && --depth === 0) return { index: start.index, text: text.slice(open, i + 1) };
    }
    return null;
}

function triggersIn(code, text) {
    const named = [...text.matchAll(TRIGGER)].map(match => match[1]);
    if (named.length > 0) return named;
    for (const [name] of text.matchAll(CONSTANT)) {
        const declared = new RegExp(`\\b(?:const|static)\\s+${name}\\s*:[^=;]*=([^;]*);`).exec(code);
        const listed = declared ? [...declared[1].matchAll(TRIGGER)].map(match => match[1]) : [];
        if (listed.length > 0) return listed;
    }
    return [];
}

function startupOnly(code, impls, add) {
    impls.forEach((match, at) => {
        const end = at + 1 < impls.length ? impls[at + 1].index : code.length;
        const block = code.slice(match.index, end);
        const tier = fnBody(block, 'tier');
        const triggers = fnBody(block, 'triggers');
        if (!tier || !triggers || !REVERSIBLE.test(tier.text)) return;
        const listed = triggersIn(code, triggers.text);
        if (listed.length === 0 || listed.some(trigger => trigger !== 'Startup')) return;
        const name = match[1].split('::').pop();
        add(match.index + triggers.index, `startup-only:${name}`, `impl Heal for ${name} is Tier::Reversible and lists only Trigger::Startup; the host can turn the setting back while qol runs, so list the event that checks it again`);
    });
}

function scan(file, content) {
    if (serde.isTestFile(file)) return [];
    const { skeleton } = serde.lexRust(content);
    const spans = serde.testSpans(skeleton);
    const code = serde.blankSpans(skeleton, spans);
    if (HEAL_TRAIT.test(code)) return [];
    const found = [];
    const add = (index, key, text) => found.push({ key, line: added.lineAt(code, index), text });
    const impls = [...code.matchAll(HEAL_IMPL)];
    if (impls.length === 0) {
        for (const match of code.matchAll(HEAL_FN)) {
            add(match.index, `fn:${match[1]}`, `fn ${match[1]} is a hand-rolled heal; implement the Heal contract (qol_host_fixes::heal::Heal) instead`);
        }
        return found;
    }
    if (!spans.some(([start, end]) => CONFORMANCE.test(skeleton.slice(start, end)))) {
        for (const match of impls) {
            const name = match[1].split('::').pop();
            add(match.index, `impl:${name}`, `impl Heal for ${name} has no heal::conformance(..) call in a test of this file`);
        }
    }
    startupOnly(code, impls, add);
    for (const match of code.matchAll(DELAY)) {
        const call = match[0].replace(/\s+/g, '');
        add(match.index, `delay:${call}`, `\`${call}\` in a file with impl Heal for; a heal starts from an event, never from a sleep or a timer`);
    }
    return found;
}

function newViolations(file, _baseline, content) {
    return added.treeViolations(file, content, scan);
}

module.exports = { newViolations, formatViolations: added.formatViolations };
