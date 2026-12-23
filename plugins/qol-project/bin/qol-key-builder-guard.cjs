'use strict';

const fs = require('node:fs');
const path = require('node:path');
const added = require('./rust-added.cjs');
const { SCRIPT_FILE, SKIPPED_PATH, blankCode, closing } = require('./qol-ignored-result-guard.cjs');

const PACKAGE_MARKERS = ['package.json', 'Cargo.toml', path.join('.claude-plugin', 'plugin.json'), '.git'];
const SKIPPED_DIRS = new Set(['node_modules', 'target', 'dist', 'vendor', 'third_party']);
const DECLARATION = /^(?:export\s+(?:default\s+)?)?(?:function\s+([\w$]+)\s*(?:<[^>(]*>\s*)?(?=\()|(?:const|let|var)\s+([\w$]+)\s*=\s*)/gm;
const IDENTIFIER = /(?<![\w$])(?<!(?<!\.\.)\.)[A-Za-z_$][\w$]*/g;
const GLOBALS = new Set(['String', 'Number', 'Boolean', 'JSON', 'Math', 'Object', 'Array', 'encodeURIComponent', 'decodeURIComponent', 'true', 'false', 'null', 'undefined']);
const packageFiles = new Map();
const diskBuilders = new Map();

function splitAt(text, separator) {
    const code = blankCode(text);
    const pieces = [];
    let start = 0;
    for (let i = 0; i < code.length; i += 1) {
        if ('([{'.includes(code[i])) {
            const end = closing(code, i);
            if (end < 0) return [text];
            i = end;
        } else if (code[i] === separator) {
            pieces.push(text.slice(start, i));
            start = i + 1;
        }
    }
    pieces.push(text.slice(start));
    return pieces;
}

function bindings(params) {
    const bound = new Map();
    for (const [index, param] of splitAt(params, ',').entries()) {
        const text = param.trim();
        if (text === '') continue;
        if (text.startsWith('{')) {
            const end = closing(blankCode(text), 0);
            if (end < 0 || !/^\s*(?::|$)/.test(text.slice(end + 1))) return null;
            for (const field of text.slice(1, end).split(',')) {
                if (field.trim() === '') continue;
                const match = /^\s*([\w$]+)\s*(?::\s*([\w$]+)\s*)?$/.exec(field);
                if (!match) return null;
                bound.set(match[2] ?? match[1], { index, path: `.${match[1]}` });
            }
            continue;
        }
        const match = /^([\w$]+)\s*\??\s*(?::[^=]*)?$/.exec(text);
        if (!match) return null;
        bound.set(match[1], { index, path: '' });
    }
    return bound;
}

function unwrapped(text) {
    let inner = text.trim();
    while (inner.startsWith('(') && closing(blankCode(inner), 0) === inner.length - 1) inner = inner.slice(1, -1).trim();
    return inner;
}

function quoted(text) {
    return /^(["'])(?:\\.|(?!\1)[^\\\n])*\1$/.test(text) ? text.slice(1, -1) : null;
}

function templateParts(text) {
    const parts = [];
    let literal = '';
    for (let i = 1; i < text.length; i += 1) {
        if (text[i] === '\\') {
            literal += text.slice(i, i + 2);
            i += 1;
        } else if (text[i] === '`') {
            return i === text.length - 1 ? [...parts, { literal }] : null;
        } else if (text[i] === '$' && text[i + 1] === '{') {
            const inside = text.slice(i + 1);
            const end = closing(blankCode(inside), 0);
            if (end < 0) return null;
            parts.push({ literal }, ...partsOf(inside.slice(1, end)));
            literal = '';
            i += end + 1;
        } else literal += text[i];
    }
    return null;
}

function joinedParts(text) {
    if (!text.startsWith('[')) return null;
    const end = closing(blankCode(text), 0);
    const call = end < 0 ? null : /^\s*\.\s*join\s*\(([\s\S]*)\)$/.exec(text.slice(end + 1));
    const separator = call ? quoted(call[1].trim()) : null;
    if (separator === null) return null;
    const items = splitAt(text.slice(1, end), ',').filter(item => item.trim() !== '');
    if (items.some(item => item.trim().startsWith('...'))) return null;
    return items.flatMap((item, index) => index === 0 ? partsOf(item) : [{ literal: separator }, ...partsOf(item)]);
}

function partsOf(source) {
    const text = unwrapped(source);
    const literal = quoted(text);
    if (literal !== null) return [{ literal }];
    const composed = text.startsWith('`') ? templateParts(text) : joinedParts(text);
    if (composed) return composed;
    const pieces = splitAt(text, '+');
    if (pieces.length > 1 && pieces.some(piece => /^["'`]/.test(piece.trim()))) return pieces.flatMap(partsOf);
    return [{ expression: text }];
}

function normalized(expression, bound, order) {
    const code = blankCode(expression);
    let out = '';
    let last = 0;
    for (const match of code.matchAll(IDENTIFIER)) {
        const param = bound.get(match[0]);
        if (!param) {
            if (GLOBALS.has(match[0])) continue;
            return null;
        }
        if (!order.includes(param.index)) order.push(param.index);
        out += `${expression.slice(last, match.index)}$${order.indexOf(param.index)}${param.path}`;
        last = match.index + match[0].length;
    }
    return (out + expression.slice(last)).replace(/\s+/g, '').replace(/'([^'"\\]*)'/g, '"$1"');
}

function shapeOf(params, body) {
    const bound = bindings(params);
    if (!bound) return null;
    const order = [];
    const expressions = [];
    let shape = '';
    for (const part of partsOf(body)) {
        if (part.literal !== undefined) {
            shape += part.literal;
            continue;
        }
        const expression = normalized(part.expression, bound, order);
        if (expression === null) return null;
        expressions.push(expression);
        shape += `\${${expression}}`;
    }
    if (expressions.length < 2 || order.length === 0) return null;
    if (expressions.some(expression => !/^\$\d+$/.test(expression))) return shape;
    const names = [...bound].filter(([, param]) => order.includes(param.index)).sort((a, b) => order.indexOf(a[1].index) - order.indexOf(b[1].index));
    return `${shape}\u0000${names.map(([name]) => name).join(',')}`;
}

function expressionEnd(code, from) {
    for (let i = from; i < code.length; i += 1) {
        if ('([{'.includes(code[i])) {
            const end = closing(code, i);
            if (end < 0) return code.length;
            i = end;
        } else if (code[i] === ';' || (code[i] === '\n' && /\S/.test(code[i + 1] ?? ''))) return i;
    }
    return code.length;
}

function returned(content, code, open) {
    const end = closing(code, open);
    const start = /^\s*return\b/.exec(code.slice(open + 1, end));
    if (end < 0 || !start) return null;
    const from = open + 1 + start[0].length;
    const statement = splitAt(content.slice(from, end), ';');
    return statement.slice(1).every(rest => rest.trim() === '') ? statement[0] : null;
}

function functionAt(content, code, match) {
    let at = match.index + match[0].length;
    let params;
    const single = match[2] ? /^([\w$]+)\s*=>\s*/.exec(code.slice(at)) : null;
    if (single) {
        params = single[1];
        at += single[0].length;
    } else {
        if (match[2] && code[at] !== '(') return null;
        const end = closing(code, at);
        if (end < 0) return null;
        params = content.slice(at + 1, end);
        const head = (match[2] ? /^\s*(?::[^={]+)?=>\s*/ : /^\s*(?::[^{]+)?(?=\{)/).exec(code.slice(end + 1));
        if (!head) return null;
        at = end + 1 + head[0].length;
    }
    const body = code[at] === '{' ? returned(content, code, at) : content.slice(at, expressionEnd(code, at));
    return body === null ? null : { params, body };
}

function builders(content) {
    const code = blankCode(content);
    return [...code.matchAll(DECLARATION)].flatMap(match => {
        const fn = functionAt(content, code, match);
        const shape = fn && shapeOf(fn.params, fn.body);
        return shape ? [{ name: match[1] ?? match[2], shape, line: added.lineAt(code, match.index) }] : [];
    });
}

function isJudged(file) {
    return SCRIPT_FILE.test(file) && !SKIPPED_PATH.test(file.split('\\').join('/'));
}

function isPackage(dir) {
    return PACKAGE_MARKERS.some(marker => fs.existsSync(path.join(dir, marker)));
}

function packageRoot(file) {
    for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
        if (isPackage(dir)) return dir;
        if (path.dirname(dir) === dir) return null;
    }
}

function filesUnder(dir) {
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
        return [];
    }
    return entries.flatMap(entry => {
        if (entry.name.startsWith('.')) return [];
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return SKIPPED_DIRS.has(entry.name) || isPackage(full) ? [] : filesUnder(full);
        return entry.isFile() && isJudged(full) ? [full] : [];
    });
}

function siblingsOf(file) {
    const root = packageRoot(file);
    if (!root) return [];
    if (!packageFiles.has(root)) packageFiles.set(root, filesUnder(root));
    return packageFiles.get(root).filter(other => other !== file);
}

function buildersIn(file) {
    if (!diskBuilders.has(file)) {
        let content = '';
        try {
            content = fs.readFileSync(file, 'utf8');
        } catch {}
        diskBuilders.set(file, builders(content));
    }
    return diskBuilders.get(file);
}

function newViolations(file, baseline, content) {
    if (!content || !isJudged(file)) return [];
    const own = builders(content).map(builder => ({ ...builder, key: builder.shape }));
    const fresh = added.fresh(baseline ? builders(baseline).map(builder => ({ key: builder.shape })) : [], own);
    if (fresh.length === 0) return [];
    const others = siblingsOf(file).flatMap(other => buildersIn(other).map(builder => ({ ...builder, file: other })));
    return fresh.flatMap(builder => {
        const twin = others.find(other => other.shape === builder.shape) ?? own.find(other => other.shape === builder.shape && other.line !== builder.line);
        if (!twin) return [];
        const where = twin.file ? `${path.relative(path.dirname(file), twin.file).split(path.sep).join('/')}:${twin.line}` : `line ${twin.line}`;
        return [{ key: builder.key, line: builder.line, text: `\`${builder.name}\` builds the same string as \`${twin.name}\` (${where})` }];
    });
}

module.exports = { newViolations, formatViolations: added.formatViolations, isJudged, siblingsOf };
