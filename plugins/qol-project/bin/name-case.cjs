'use strict';

const NAMES_ANYWHERE = ['System Settings', 'Caps Lock', 'Bluetooth'];
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’]*/gu;
const CAPITALISED = /^\p{Lu}[\p{Ll}'’]+$/u;
const LOWERCASE = /^\p{Ll}+$/u;
const LETTER = /[\p{L}\p{N}]/u;
const NEW_SENTENCE = /[.!?:]\s+$/;
const OPENS = /^Open $/;

function spansOf(text, name, allowed) {
    const spans = [];
    for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
        const end = at + name.length;
        if (LETTER.test(text[at - 1] ?? '') || LETTER.test(text[end] ?? '')) continue;
        if (allowed(text.slice(0, at))) spans.push([at, end]);
    }
    return spans;
}

function nameSpans(text, pluginNames) {
    const isPhrase = name => /\s/.test(name);
    const anywhere = [...NAMES_ANYWHERE, ...pluginNames.filter(isPhrase)];
    return [
        ...anywhere.flatMap(name => spansOf(text, name, () => true)),
        ...pluginNames.filter(name => !isPhrase(name)).flatMap(name => spansOf(text, name, before => OPENS.test(before))),
    ];
}

function sentenceCase(text, pluginNames = []) {
    const spans = nameSpans(text, pluginNames);
    return text.replace(WORD, (word, at) => {
        const before = text.slice(0, at);
        if (!LETTER.test(before)) return LOWERCASE.test(word) ? word[0].toUpperCase() + word.slice(1) : word;
        if (NEW_SENTENCE.test(before) || !CAPITALISED.test(word)) return word;
        if (spans.some(([start, end]) => at >= start && at < end)) return word;
        return word.toLowerCase();
    });
}

module.exports = { sentenceCase };
