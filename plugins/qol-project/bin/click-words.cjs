'use strict';

const fs = require('node:fs');
const path = require('node:path');
const serde = require('./rust-serde.cjs');
const { OWNER, SHARED, chainEnd, closing, functions, own } = require('./click-walk.cjs');

const TREE_RULES = ['click-words'];
const BOX = /\.\s*(?:bg|border(?:_\w+)?|shadow|size|size_full|w|w_full|min_w|flex_1|flex_grow|inset_0)\s*\(/;
const LIFT = /\.\s*(?:pointable|lit)\s*\(/g;
const PLAIN = /^(?:gpui\s*::\s*)?div\s*\(\s*\)/;
const HELPER = /^([a-z_]\w*)\s*\(/;
const USE = 'kit.word_press(element) with its words drawn by kit.lit_words(rest, ground.ink, |ink| ..), which lights the words and keeps the ground as it is; an element with a box of its own at rest keeps kit.pointable(element, lift)';

function firstArgument(code, open) {
    const end = closing(code, open);
    let at = open + 1;
    while (at < end && code[at] !== ',') at = '([{'.includes(code[at]) ? closing(code, at) + 1 : at + 1;
    return code.slice(open + 1, at).trim();
}

function drawn(element, fns) {
    if (PLAIN.test(element)) return element;
    const name = HELPER.exec(element)?.[1];
    const body = name && fns.find(fn => fn.name === name)?.body.slice(1, -1).trim();
    return body && PLAIN.test(body) ? body + element : null;
}

function clickWordsViolations(relative, content, root) {
    if (relative === OWNER || !root || !fs.existsSync(path.join(root, OWNER))) return [];
    const source = serde.production(relative, content);
    if (!source || !/\bqol_gpui\b|\bgpui\b/.test(source.skeleton) && !relative.startsWith(SHARED + '/')) return [];
    const code = source.skeleton;
    const fns = functions(code);
    const lineOf = at => code.slice(0, at).split('\n').length;
    const found = [];
    for (const match of code.matchAll(LIFT)) {
        const open = match.index + match[0].length - 1;
        const element = drawn(firstArgument(code, open), fns);
        if (!element) continue;
        const end = closing(code, open) + 1;
        if (BOX.test(own(element)) || BOX.test(own(code.slice(end, chainEnd(code, end))))) continue;
        found.push({ rule: 'click-words', line: lineOf(match.index + match[0].search(/\w/)), what: 'lights a box behind words that have no box at rest', use: USE });
    }
    const press = /\.\s*word_press\s*\(/.exec(code);
    if (press && !/\.\s*lit_words\s*\(/.test(code)) {
        found.push({ rule: 'click-words', line: lineOf(press.index), what: 'takes a click on its words but nothing in this file lights them', use: 'kit.lit_words(rest, ground.ink, |ink| ..) inside kit.word_press(element)' });
    }
    return found;
}

module.exports = { TREE_RULES, clickWordsViolations };
