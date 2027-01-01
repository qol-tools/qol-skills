'use strict';

const serde = require('./rust-serde.cjs');
const { callers, told } = require('./could-not.cjs');

const TREE_RULES = ['switch-first'];
const KEYMAP = 'plugins/keyremap/';
const APART = /(?:^|\/)(?:doctor|cli|tests?|benches)(?:\/|\.rs$)|_tests\.rs$|\/build\.rs$/;
const OUTSIDE = /\b(?:system settings|system preferences|windows settings|privacy|permission)\b/i;
const ON = '(?:(?:turn|switch)(?:ed)?\\s+(?:[^\\s.]+\\s+){0,8}?on|enabled?|activated?)\\b';
const ASKS = [
    new RegExp('\\b' + ON + '[^.]*\\b(?:first|before (?:you|this|it)|to (?:use|change|set|pick|choose|edit))\\b', 'i'),
    new RegExp('\\b(?:first|before)\\b[^.]*\\b' + ON, 'i'),
    new RegExp('\\b(?:needs?|requires?|must (?:be|have))\\b[^.]*(?:\\b' + ON + '|\\bto be on\\b(?!\\s+(?:this|that|the|an?|your)\\b))', 'i'),
    /^(?:only|works|available|unavailable)\b[^.]*\b(?:while|when|if|once|until|unless|with)\b[^.]*\b(?:is|are|turn|switch)\b[^.]*\b(?:on|off|enabled|disabled)\b/i,
];
const USE = "no reason text: in the contract, put the option in a section with page = the switch's field, as Bluetooth does, and let it be set while the switch is off";

function switchFirstViolations(relative, content) {
    const source = serde.production(relative, content);
    if (!source || relative.startsWith(KEYMAP) || APART.test(relative)) return [];
    const { skeleton } = source;
    const found = new Map();
    for (const { value, start } of source.strings) {
        if (value.length > 400 || OUTSIDE.test(value) || !/^[A-Z{]/.test(value) || !ASKS.some(form => form.test(value))) continue;
        if (told(callers(skeleton, start))) continue;
        const line = skeleton.slice(0, start).split('\n').length;
        if (!found.has(line)) found.set(line, { rule: 'switch-first', line, what: 'sends the user to another switch ("' + value + '")', use: USE });
    }
    return [...found.values()].sort((a, b) => a.line - b.line);
}

module.exports = { TREE_RULES, switchFirstViolations };
