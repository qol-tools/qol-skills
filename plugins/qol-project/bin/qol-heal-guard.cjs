'use strict';

const serde = require('./rust-serde.cjs');
const added = require('./rust-added.cjs');

const HEAL_FN = /\bfn\s+((?:heal|repair)_\w+)/g;
const HEAL_IMPL = /\bimpl\b[^{};]*?\bHeal\s+for\s+([A-Za-z_][\w:]*)/g;
const HEAL_TRAIT = /\btrait\s+Heal\b/;
const CONFORMANCE = /\bheal\s*::\s*conformance\s*\(/;
const DELAY = /(?<!\bfn\s+)(?:(?<![.\w:])(?:\w+\s*::\s*)*(?:sleep|sleep_until|interval|interval_at|Timer\s*::\s*(?:after|interval|at))|\.\s*timer)\s*\(/g;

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
    for (const match of code.matchAll(DELAY)) {
        const call = match[0].replace(/\s+/g, '');
        add(match.index, `delay:${call}`, `\`${call}\` in a file with impl Heal for; a heal starts from an event, never from a sleep or a timer`);
    }
    return found;
}

function newViolations(file, baseline, content) {
    return added.addedViolations(file, baseline, content, scan);
}

module.exports = { newViolations, formatViolations: added.formatViolations };
