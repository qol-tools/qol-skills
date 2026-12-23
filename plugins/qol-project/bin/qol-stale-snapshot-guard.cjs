'use strict';

const added = require('./rust-added.cjs');
const { SCRIPT_FILE, SKIPPED_PATH, blankCode, closing, escape, squash } = require('./qol-ignored-result-guard.cjs');

const CALL = /(?:(?<![\w$.])|(?<=\.\.\.))((?:[A-Za-z_$][\w$]*\s*\??\.\s*)*[A-Za-z_$][\w$]*)\s*\(/g;
const NOT_A_CALL = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'await', 'typeof', 'super', 'import']);
const FILE_ARGUMENT = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*(?:\(\))?$/;
const ASSIGNMENT = /(?<![\w$.])([A-Za-z_$][\w$]*)((?:\s*\.\s*[\w$]+|\[[^\]\n]*\])*)\s*=(?![=>])/g;
const IDENTIFIER = /(?<![\w$])(?:(?<!\.)|(?<=\.\.\.))[A-Za-z_$][\w$]*/g;
const BLOCKING = /^(?:spawnSync|execSync|execFileSync|fetch)$/;
const READS = /^(?:read|load)(?:$|[A-Z_])/;
const WRITES = /^(?:write|save)(?:$|[A-Z_])/;
const LOCKS = /^lock(?:$|[A-Z_])|[a-z_]Lock(?:$|[A-Z_])/;
const JUMP = /(?<![\w$.])(?:return|throw|continue|break)(?![\w$])/g;
const CASE_LABEL = /(?<![\w$.])(?:case(?![\w$])[^:\n]*|default\s*):/g;
const MUTATORS = 'push|pop|shift|unshift|splice|sort|reverse|fill|set|add|delete|clear';

function lastName(callee) {
    return callee.slice(callee.lastIndexOf('.') + 1);
}

function splitArguments(code, open, close) {
    const parts = [];
    let depth = 0;
    let start = open + 1;
    for (let i = open + 1; i < close; i += 1) {
        const c = code[i];
        if (c === '(' || c === '[' || c === '{') depth += 1;
        else if (c === ')' || c === ']' || c === '}') depth -= 1;
        else if (c === ',' && depth === 0) {
            parts.push({ start, end: i });
            start = i + 1;
        }
    }
    if (code.slice(start, close).trim() !== '') parts.push({ start, end: close });
    return parts;
}

function readCalls(code) {
    const calls = [];
    for (const match of code.matchAll(CALL)) {
        const callee = squash(match[1]).replace(/\?/g, '');
        if (NOT_A_CALL.has(callee) || /\bfunction\s*\*?\s*$/.test(code.slice(Math.max(0, match.index - 12), match.index))) continue;
        const open = match.index + match[0].length - 1;
        const close = closing(code, open);
        if (close < 0) continue;
        if (/^\s*\{/.test(code.slice(close + 1, close + 40))) continue;
        calls.push({ callee, name: lastName(callee), index: match.index, open, close, args: splitArguments(code, open, close) });
    }
    return calls;
}

function expressionEnd(code, from) {
    let depth = 0;
    for (let i = from; i < code.length; i += 1) {
        const c = code[i];
        if (c === '(' || c === '[' || c === '{') depth += 1;
        else if (c === ')' || c === ']' || c === '}') {
            if (depth === 0) return i;
            depth -= 1;
        } else if (depth === 0 && (c === ';' || c === ',')) return i;
        else if (depth === 0 && c === '\n' && /[\w$)\]}'"`]\s*$/.test(code.slice(Math.max(0, i - 40), i)) && !/^\s*(?:[.?:&|+*]|=>)/.test(code.slice(i + 1, i + 200))) return i;
    }
    return code.length;
}

function readFunctions(code) {
    const found = [];
    const add = (name, params, start) => {
        const end = code[start] === '{' ? closing(code, start) : expressionEnd(code, start);
        if (end > start) found.push({ name, start, end, params });
    };
    const addAt = (name, open) => {
        const close = closing(code, open);
        if (close < 0) return;
        const body = /^\s*=>\s*|^\s*(?::[^={}();]+)?(?=\{)/.exec(code.slice(close + 1, close + 200));
        if (body) add(name, { start: open + 1, end: close }, close + 1 + body[0].length);
    };
    for (const match of code.matchAll(/\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/g)) addAt(match[1], match.index + match[0].length - 1);
    for (const match of code.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*[=:]\s*(?:async\s*)?\(/g)) addAt(match[1], match.index + match[0].length - 1);
    for (const match of code.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*[=:]\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>\s*/g)) {
        const start = match.index + match[0].length;
        add(match[1], { start, end: start }, start);
    }
    for (const match of code.matchAll(/(?:^|[;{},\n])[ \t]*(?:(?:async|static)\s+)*([A-Za-z_$][\w$]*)\s*\(/g)) {
        if (!NOT_A_CALL.has(match[1])) addAt(match[1], match.index + match[0].length - 1);
    }
    return found;
}

function defaultsOf(code, fn) {
    const text = code.slice(fn.params.start, fn.params.end);
    return [...text.matchAll(/([A-Za-z_$][\w$]*)\s*(?::[^=,{}()]+)?=\s*([A-Za-z_$][\w$]*)\s*(?=[,})]|$)/g)].map(match => ({ name: match[1], value: match[2] }));
}

function namesReaching(functions, calls, code, seed) {
    const reached = new Set();
    const reaches = name => seed.test(name) || reached.has(name);
    for (let grew = true; grew; ) {
        grew = false;
        for (const fn of functions) {
            if (reached.has(fn.name)) continue;
            const aliases = new Set(defaultsOf(code, fn).filter(item => reaches(item.value)).map(item => item.name));
            if (calls.some(call => call.index >= fn.start && call.index < fn.end && (reaches(call.name) || aliases.has(call.callee)))) {
                reached.add(fn.name);
                grew = true;
            }
        }
    }
    return reaches;
}

function innermost(functions, index) {
    let best = null;
    for (const fn of functions) if (fn.start <= index && index < fn.end && (!best || fn.start > best.start)) best = fn;
    return best;
}

function enclosingBraces(code, from, to) {
    const open = [];
    for (let i = from; i < to; i += 1) {
        if (code[i] === '{') open.push(i);
        else if (code[i] === '}') open.pop();
    }
    return open;
}

function leavesBlock(code, open, close) {
    for (const match of code.slice(open + 1, close).matchAll(JUMP)) {
        const at = open + 1 + match.index;
        if (enclosingBraces(code, open + 1, at).length > 0 || /(?:\)|\belse)\s*$/.test(code.slice(open, at))) continue;
        if (/^[;\s]*$/.test(code.slice(expressionEnd(code, at + match[0].length), close))) return true;
    }
    return false;
}

function flowsTo(code, unitStart, from, to) {
    if (/(?<![\w$.])(?:return|throw)(?![\w$])[^;{}\n]*$/.test(code.slice(unitStart, from))) return false;
    let shared = unitStart;
    for (const open of enclosingBraces(code, unitStart, from)) {
        const close = closing(code, open);
        if (close < 0 || close > to) {
            shared = open + 1;
            continue;
        }
        if (leavesBlock(code, open, close)) return false;
        const otherwise = /^\s*else\b[^{;]*\{/.exec(code.slice(close + 1));
        if (otherwise && closing(code, close + otherwise[0].length) > to) return false;
    }
    const depth = at => enclosingBraces(code, shared, at).length;
    return ![...code.slice(from, to).matchAll(CASE_LABEL)].some(match => depth(from + match.index) === 0);
}

function identifiers(code, start, end) {
    const names = new Set();
    for (const match of code.slice(start, end).matchAll(IDENTIFIER)) {
        const at = start + match.index;
        const isKey = /^\s*:/.test(code.slice(at + match[0].length, end)) && /[{,]\s*$/.test(code.slice(start, at));
        if (!isKey) names.add(match[0]);
    }
    return names;
}

function dependsOn(code, name, write, block, assignments) {
    const seen = new Set();
    const pending = write.args.slice(1).map(({ start, end }) => identifiers(code, start, end));
    while (pending.length > 0) {
        for (const next of pending.pop()) {
            if (next === name) return true;
            if (seen.has(next)) continue;
            seen.add(next);
            for (const item of assignments) {
                if (item.name !== next || item.end <= block.close || item.index >= write.index) continue;
                pending.push(identifiers(code, Math.max(item.start, block.close + 1), item.end));
            }
        }
    }
    return false;
}

function isRestore(code, name, read, write) {
    const value = write.args[1];
    if (code.slice(value.start, value.end).trim() !== name) return false;
    const path = `(?<![\\w$.])${escape(name)}(?:\\s*\\.\\s*[\\w$]+|\\[[^\\]\\n]*\\])`;
    const changed = new RegExp(`${path}*\\s*=(?![=>])|${path}*\\s*\\.\\s*(?:${MUTATORS})\\s*\\(|\\bdelete\\s+${path}|\\bassign\\(\\s*${escape(name)}(?![\\w$])`);
    return !changed.test(code.slice(read.end, write.index));
}

function holdsLock(code, lock, read, write, unit) {
    const inside = code.slice(lock.open, lock.close);
    if (lock.open < read.index && write.index < lock.close) return true;
    if (unit && new RegExp(`(?<![\\w$.])${escape(unit.name)}(?![\\w$])`).test(inside)) return true;
    const isScoped = /=>|\bfunction\b/.test(inside);
    return !isScoped && lock.index < read.index && lock.index >= (unit ? unit.start : 0);
}

function scan(file, content) {
    if (!SCRIPT_FILE.test(file) || SKIPPED_PATH.test(file.split('\\').join('/'))) return [];
    const code = blankCode(content);
    const calls = readCalls(code);
    const declared = readFunctions(code);
    const blocks = namesReaching(declared, calls, code, BLOCKING);
    const reads = namesReaching(declared, calls, code, READS);
    const writes = namesReaching(declared, calls, code, WRITES);
    const locked = calls.filter(call => LOCKS.test(call.name));
    const fileOf = call => (call.args.length > 0 ? squash(code.slice(call.args[0].start, call.args[0].end)) : '');
    const assignments = [...code.matchAll(ASSIGNMENT)].map(match => {
        const start = match.index + match[0].length;
        return { name: match[1], whole: match[2] === '', index: match.index, start, end: expressionEnd(code, start) };
    });
    const found = [];
    for (const read of assignments) {
        if (!read.whole) continue;
        const source = calls.find(call => call.index >= read.start && call.close < read.end && reads(call.name) && !blocks(call.name) && FILE_ARGUMENT.test(fileOf(call)));
        if (!source) continue;
        const target = fileOf(source);
        const unit = innermost(declared, read.index);
        const unitStart = unit ? unit.start : 0;
        const inUnit = call => innermost(declared, call.index) === unit;
        const aliases = new Set(unit ? defaultsOf(code, unit).filter(item => blocks(item.value)).map(item => item.name) : []);
        const later = calls.filter(call => call.index > read.end && inUnit(call));
        const sameFileWrites = later.filter(call => call.args.length > 1 && writes(call.name) && !reads(call.name) && fileOf(call) === target);
        for (const write of sameFileWrites) {
            if (locked.some(lock => holdsLock(code, lock, read, write, unit))) continue;
            const block = later.find(call => call.close < write.index && (blocks(call.name) || aliases.has(call.callee)) && flowsTo(code, unitStart, call.index, write.index)
                && !assignments.some(item => item.whole && item.name === read.name && item.index > call.index && item.index < write.index
                    && !identifiers(code, item.start, item.end).has(read.name)));
            if (!block || !dependsOn(code, read.name, write, block, assignments)) continue;
            if (isRestore(code, read.name, read, write)) continue;
            found.push({
                key: `${read.name}\u0000${target}\u0000${write.callee}`,
                line: added.lineAt(code, write.index),
                text: `\`${write.callee}(${target}, ..)\` writes back \`${read.name}\`, read from \`${target}\` on line ${added.lineAt(code, read.index)}, before \`${block.callee}(..)\` blocked on line ${added.lineAt(code, block.index)}`,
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

module.exports = { newViolations, formatViolations: added.formatViolations };
