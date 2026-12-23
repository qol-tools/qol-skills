'use strict';

const added = require('./rust-added.cjs');

const SCRIPT_FILE = /\.(?:[cm]?[jt]sx?)$/;
const SKIPPED_PATH = /(?:^|[\\/])(?:tests?|__tests__|examples|vendor|third_party|node_modules)[\\/]|\.(?:test|spec)\.[cm]?[jt]sx?$|\.d\.ts$/;
const FOR_OF = /\bfor\s*(?:await\s*)?\(\s*(?:const|let|var)\s+[^;()]*?\s+of\s+/g;
const PATH = /^[A-Za-z_$][\w$]*(?:\s*\??\.\s*[A-Za-z_$][\w$]*)*$/;
const DISCARDED_AWAIT = /await\s+([A-Za-z_$][\w$]*(?:\s*\??\.\s*[A-Za-z_$][\w$]*)*)\s*\(/g;
const REGEX_BEFORE = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^']);
const REGEX_KEYWORD = /(?:^|[^\w$])(?:return|typeof|case|do|else|in|of|void|yield|await)$/;

function blankCode(content) {
    const out = content.split('');
    const blank = (from, to) => {
        for (let i = from; i < to; i += 1) if (out[i] !== '\n') out[i] = ' ';
    };
    const interpolations = [];
    const templateText = from => {
        let j = from;
        while (j < content.length) {
            if (content[j] === '\\') j += 2;
            else if (content[j] === '`') {
                blank(from, j);
                return j + 1;
            } else if (content[j] === '$' && content[j + 1] === '{') {
                blank(from, j + 1);
                out[j + 1] = '(';
                interpolations.push(0);
                return j + 2;
            } else j += 1;
        }
        blank(from, content.length);
        return content.length;
    };
    let last = '';
    for (let i = 0; i < content.length; ) {
        const c = content[i];
        const next = content[i + 1];
        if (interpolations.length > 0 && c === '{') interpolations[interpolations.length - 1] += 1;
        if (interpolations.length > 0 && c === '}') {
            if (interpolations[interpolations.length - 1] === 0) {
                interpolations.pop();
                out[i] = ')';
                i = templateText(i + 1);
                last = '`';
                continue;
            }
            interpolations[interpolations.length - 1] -= 1;
        }
        if (c === '/' && next === '/') {
            const end = content.indexOf('\n', i);
            const stop = end < 0 ? content.length : end;
            blank(i, stop);
            i = stop;
            continue;
        }
        if (c === '/' && next === '*') {
            const end = content.indexOf('*/', i + 2);
            const stop = end < 0 ? content.length : end + 2;
            blank(i, stop);
            i = stop;
            continue;
        }
        if (c === '`') {
            i = templateText(i + 1);
            last = content[i - 1] === '{' ? '(' : '`';
            continue;
        }
        if (c === '"' || c === "'") {
            let j = i + 1;
            while (j < content.length && content[j] !== c) {
                if (content[j] === '\\') j += 1;
                else if (content[j] === '\n') break;
                j += 1;
            }
            blank(i + 1, Math.min(j, content.length));
            i = j + 1;
            last = c;
            continue;
        }
        if (c === '/' && (REGEX_BEFORE.has(last) || REGEX_KEYWORD.test(content.slice(Math.max(0, i - 8), i).trimEnd()))) {
            let j = i + 1;
            let inClass = false;
            while (j < content.length && content[j] !== '\n') {
                if (content[j] === '\\') j += 1;
                else if (content[j] === '[') inClass = true;
                else if (content[j] === ']') inClass = false;
                else if (content[j] === '/' && !inClass) break;
                j += 1;
            }
            if (content[j] === '/') {
                blank(i + 1, j);
                i = j + 1;
                last = '/';
                continue;
            }
        }
        if (!/\s/.test(c)) last = c;
        i += 1;
    }
    return out.join('');
}

function closing(code, open) {
    const pairs = { '(': ')', '{': '}', '[': ']' };
    const stack = [];
    for (let i = open; i < code.length; i += 1) {
        const c = code[i];
        if (pairs[c]) stack.push(pairs[c]);
        else if (c === ')' || c === '}' || c === ']') {
            if (stack.pop() !== c) return -1;
            if (stack.length === 0) return i;
        }
    }
    return -1;
}

function iterableEnd(code, from) {
    let depth = 0;
    for (let i = from; i < code.length; i += 1) {
        const c = code[i];
        if (c === '(' || c === '[' || c === '{') depth += 1;
        else if (c === ')' || c === ']' || c === '}') {
            if (depth === 0) return c === ')' ? i : -1;
            depth -= 1;
        }
    }
    return -1;
}

function statementEnd(code, from) {
    let depth = 0;
    for (let i = from; i < code.length; i += 1) {
        const c = code[i];
        if (c === '(' || c === '[' || c === '{') depth += 1;
        else if (c === ')' || c === ']' || c === '}') {
            if (depth === 0) return i;
            depth -= 1;
        } else if (depth === 0 && (c === ';' || c === '\n')) return i;
    }
    return code.length;
}

function enclosingEnd(code, from) {
    let depth = 0;
    for (let i = from; i < code.length; i += 1) {
        const c = code[i];
        if (c === '(' || c === '[' || c === '{') depth += 1;
        else if (c === ')' || c === ']' || c === '}') {
            if (depth === 0) return i;
            depth -= 1;
        }
    }
    return code.length;
}

function previousToken(code, index) {
    let i = index - 1;
    while (i >= 0 && /\s/.test(code[i])) i -= 1;
    if (i < 0) return '';
    return code.slice(i + 1, index).includes('\n') && /[\w$)\]'"`]/.test(code[i]) ? ';' : code[i];
}

function discardedCalls(code, start, end) {
    const body = code.slice(start, end);
    const calls = [];
    for (const match of body.matchAll(DISCARDED_AWAIT)) {
        const before = previousToken(body, match.index);
        if (before !== '' && before !== '{' && before !== '}' && before !== ';') continue;
        if (match.index > 0 && /[\w$.]/.test(body[match.index - 1])) continue;
        calls.push(squash(match[1]));
    }
    return calls;
}

function squash(text) {
    return text.replace(/\s+/g, '');
}

function escape(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function calleePattern(callee) {
    return callee.split(/\??\./).map(escape).join('\\s*\\??\\.\\s*');
}

function readsResult(code, callee) {
    const name = calleePattern(callee);
    const used = new RegExp(`(?:[=(,:?!]|=>|\\breturn|&&|\\|\\|)\\s*\\(?\\s*(?:await\\s+)?\\(?\\s*(?<![\\w$.])${name}\\s*\\(`);
    return used.test(code);
}

function countReturn(code, from, to, iterable) {
    const name = calleePattern(iterable);
    const counted = new RegExp(`\\breturn\\s+\\(?\\s*${name}\\s*\\.\\s*(length|size)\\b`);
    const match = counted.exec(code.slice(from, to));
    return match ? { index: from + match.index, property: match[1] } : null;
}

function scan(file, content) {
    if (!SCRIPT_FILE.test(file) || SKIPPED_PATH.test(file.split('\\').join('/'))) return [];
    const code = blankCode(content);
    const found = [];
    for (const loop of code.matchAll(FOR_OF)) {
        const iterStart = loop.index + loop[0].length;
        const headEnd = iterableEnd(code, iterStart);
        if (headEnd < 0) continue;
        const iterable = squash(code.slice(iterStart, headEnd).trim());
        if (!PATH.test(iterable)) continue;
        let bodyStart = headEnd + 1;
        while (bodyStart < code.length && /\s/.test(code[bodyStart])) bodyStart += 1;
        const braced = code[bodyStart] === '{';
        const bodyEnd = braced ? closing(code, bodyStart) : statementEnd(code, bodyStart);
        if (bodyEnd < 0) continue;
        const calls = discardedCalls(code, braced ? bodyStart + 1 : bodyStart, bodyEnd).filter(callee => readsResult(code, callee));
        if (calls.length === 0) continue;
        const after = braced ? bodyEnd + 1 : bodyEnd;
        const counted = countReturn(code, after, enclosingEnd(code, after), iterable);
        if (!counted) continue;
        for (const callee of new Set(calls)) {
            found.push({
                key: `${callee}\u0000${iterable}`,
                line: added.lineAt(code, counted.index),
                text: `the loop over \`${iterable}\` (line ${added.lineAt(code, loop.index)}) drops what \`${callee}(..)\` returns, then \`return ${iterable}.${counted.property}\` counts every call as a success`,
            });
        }
    }
    return found;
}

function newViolations(file, baseline, content) {
    if (!content) return [];
    const after = scan(file, content);
    if (after.length === 0) return [];
    const before = baseline ? scan(file, baseline) : [];
    return added.fresh(before, after).sort((a, b) => a.line - b.line);
}

module.exports = { newViolations, formatViolations: added.formatViolations, blankCode, closing, escape, squash, SCRIPT_FILE, SKIPPED_PATH };
