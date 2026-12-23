'use strict';

const fs = require('node:fs');
const path = require('node:path');
const added = require('./rust-added.cjs');
const { blankCode } = require('./qol-ignored-result-guard.cjs');
const { isJudged, siblingsOf } = require('./qol-key-builder-guard.cjs');

const COPIED_KIT = /[\\/]_kit[\\/]/;
const BLANKED_LITERAL = /\/ +\/([a-z]*)/g;
const FLAGS = /^[dgimsuvy]*$/;
const DECLARATION = /(?:^|\n)(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::\s*RegExp\s*)?=\s*$/;
const WHOLE_VALUE = /^[^\S\n]*(?:[;,\n]|$)/;
const DECLARATION_REACH = 200;
const PARTS = /\\[pP]\{[^}]*\}|\\u\{[^}]*\}|\\u[\dA-Fa-f]{4}|\\x[\dA-Fa-f]{2}|\\[bB]|\\.|\[(?:\\.|[^\]\\])*\]|\(\?(?:[:=!]|<[=!]|<\w+>)|\{\d+(?:,\d*)?\}|[\s\S]/g;
const NOT_A_PART = /^(?:\\[bB]|\(.*|\{\d.*\}|[\^$|)*+?])$/;
const MORE_THAN_FIXED_TEXT = /^(?:[|*+?.]|\{\d.*\}|\[[\s\S]*\]|\\[dDwWsSpP].*)$/;
const RULE_PARTS = 3;
const declaredOnDisk = new Map();

function statesRule(source) {
    const parts = source.match(PARTS);
    return parts.some(part => MORE_THAN_FIXED_TEXT.test(part)) && parts.filter(part => !NOT_A_PART.test(part)).length >= RULE_PARTS;
}

function regexes(content) {
    const code = blankCode(content);
    return [...code.matchAll(BLANKED_LITERAL)].flatMap(match => {
        const close = match.index + match[0].length - match[1].length;
        const source = content.slice(match.index + 1, close - 1);
        if (!FLAGS.test(match[1]) || !statesRule(source)) return [];
        const declared = DECLARATION.exec(code.slice(Math.max(0, match.index - DECLARATION_REACH), match.index));
        const whole = WHOLE_VALUE.test(code.slice(match.index + match[0].length));
        const matching = [...match[1].replace(/[dgy]/g, '')].sort().join('');
        return [{
            key: `/${source}/${matching}`,
            name: declared && whole ? declared[1] : null,
            line: added.lineAt(content, match.index),
        }];
    });
}

function declaredIn(file) {
    if (!declaredOnDisk.has(file)) {
        let content = '';
        try {
            content = fs.readFileSync(file, 'utf8');
        } catch {}
        declaredOnDisk.set(file, regexes(content).filter(({ name }) => name !== null));
    }
    return declaredOnDisk.get(file);
}

function newViolations(file, baseline, content) {
    if (!content || !isJudged(file) || COPIED_KIT.test(file)) return [];
    const written = added.fresh(baseline ? regexes(baseline) : [], regexes(content));
    if (written.length === 0) return [];
    const declared = siblingsOf(file)
        .filter(other => !COPIED_KIT.test(other))
        .flatMap(other => declaredIn(other).map(regex => ({ ...regex, file: other })));
    return written.flatMap(({ key, name, line }) => {
        const owner = declared.find(other => other.key === key);
        if (!owner) return [];
        const subject = name ? `\`${name}\`` : 'an inline regex';
        const where = path.relative(path.dirname(file), owner.file).split(path.sep).join('/');
        return [{ key, line, text: `${subject} is the same pattern as \`${owner.name}\` (${where}:${owner.line})` }];
    });
}

module.exports = { newViolations, formatViolations: added.formatViolations };
