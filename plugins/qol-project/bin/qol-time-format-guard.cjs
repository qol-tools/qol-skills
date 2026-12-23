'use strict';

const fs = require('node:fs');
const path = require('node:path');
const added = require('./rust-added.cjs');
const { blankCode } = require('./qol-ignored-result-guard.cjs');
const { isJudged, siblingsOf } = require('./qol-key-builder-guard.cjs');

const UNIT = '(FullYear|Month|Date|Hours|Minutes|Seconds|Milliseconds)';
const GETTER = new RegExp(`\\.\\s*get(UTC)?${UNIT}\\(\\)`, 'g');
const NAMED_GETTER = new RegExp(`(?<![\\w$.])([A-Za-z_$][\\w$]*)[ \\t]*=[ \\t]*[\\w$.( \\t)]*?\\.get(UTC)?${UNIT}\\(\\)(?!\\s*[*/%-])`, 'g');
const DATE_UNITS = new Set(['FullYear', 'Month', 'Date']);
const TEMPLATE_GAP = /^[^`;{}]*\}([^`{}$]*)\$\{[^`;{}]*$/;
const CONCAT_GAP = /^[^;`{}]*?\+\s*(['"])([^'"\n]*)\1\s*\+[^;`{}]*$/;
const LIST_GAP = /^[^;`{}=[\]]*,[^;`{}=[\]]*$/;
const LIST_JOIN = /^[^;`{}[\],]*(?:,\s*['"]0['"]\s*\))?[^;`{}[\],]*\]\s*(?:\.\s*map\([^;]*?\)\s*)?\.\s*join\(\s*(['"`])([^'"`]*)\1/;
const LONGEST_GAP = 200;
const diskFormats = new Map();

function readText(file) {
    try {
        return fs.readFileSync(file, 'utf8');
    } catch {
        return '';
    }
}

function staysInScope(content, from, to) {
    let depth = 0;
    for (let i = from; i < to; i += 1) {
        if (content[i] === '{') depth += 1;
        else if (content[i] === '}' && --depth < 0) return false;
    }
    return true;
}

function unitReads(content) {
    const reads = [...content.matchAll(GETTER)].map(match => ({
        start: match.index, end: match.index + match[0].length, zone: match[1] ? 'UTC' : 'local', unit: match[2],
    }));
    for (const named of content.matchAll(NAMED_GETTER)) {
        const declared = named.index + named[0].length;
        const name = named[1].replace(/\$/g, '\\$&');
        const next = new RegExp(`(?<![\\w$.])${name}(?![\\w$])(\\s*=(?![=>]))?`, 'g');
        next.lastIndex = declared;
        for (let use = next.exec(content); use && !use[1] && staysInScope(content, declared, use.index); use = next.exec(content)) {
            reads.push({ start: use.index, end: use.index + use[0].length, zone: named[2] ? 'UTC' : 'local', unit: named[3] });
        }
    }
    return reads.sort((a, b) => a.start - b.start);
}

function joint(gap) {
    if (gap.length > LONGEST_GAP) return null;
    const template = TEMPLATE_GAP.exec(gap);
    if (template) return { form: 'template', separator: template[1] };
    const concat = CONCAT_GAP.exec(gap);
    if (concat) return { form: 'concat', separator: concat[2] };
    return LIST_GAP.test(gap) ? { form: 'list', separator: null } : null;
}

function continues(chain, read, link) {
    const last = chain.reads[chain.reads.length - 1];
    return link !== null
        && (chain.form === null || chain.form === link.form)
        && last.zone === read.zone
        && DATE_UNITS.has(last.unit) === DATE_UNITS.has(read.unit)
        && !chain.reads.some(seen => seen.unit === read.unit);
}

function chains(content) {
    const found = [];
    for (const read of unitReads(content)) {
        const chain = found[found.length - 1];
        const link = chain ? joint(content.slice(chain.reads[chain.reads.length - 1].end, read.start)) : null;
        if (chain && continues(chain, read, link)) {
            chain.form = link.form;
            chain.separators.push(link.separator);
            chain.reads.push(read);
        } else {
            found.push({ form: null, separators: [], reads: [read] });
        }
    }
    return found.filter(chain => chain.reads.length > 1);
}

function separatorsOf(content, chain) {
    if (chain.form !== 'list') return chain.separators;
    const joined = LIST_JOIN.exec(content.slice(chain.reads[chain.reads.length - 1].end));
    return joined ? chain.separators.map(() => joined[2]) : null;
}

function timeFormats(content) {
    if (!/\.\s*get(?:UTC)?(?:Month|Minutes|Seconds)\(\)/.test(content)) return [];
    const code = blankCode(content);
    return chains(content).flatMap(chain => {
        const { start } = chain.reads[0];
        const anchor = chain.form === 'template' ? content.lastIndexOf('`', start) : start;
        if (anchor < 0 || code[anchor] !== content[anchor]) return [];
        const separators = separatorsOf(content, chain);
        if (!separators) return [];
        const format = chain.reads.map((read, i) => `${i === 0 ? '' : separators[i - 1]}${read.unit}`).join('');
        return [{ key: `${chain.reads[0].zone} ${format}`, line: added.lineAt(content, start) }];
    });
}

function formatsIn(file) {
    if (!diskFormats.has(file)) diskFormats.set(file, timeFormats(readText(file)));
    return diskFormats.get(file);
}

function newViolations(file, baseline, content) {
    if (!content || !isJudged(file)) return [];
    const fresh = added.fresh(baseline ? timeFormats(baseline) : [], timeFormats(content));
    if (fresh.length === 0) return [];
    const others = siblingsOf(file).flatMap(other => formatsIn(other).map(format => ({ ...format, file: other })));
    return fresh.flatMap(({ key, line }) => {
        const copies = others.filter(other => other.key === key)
            .map(other => `${path.relative(path.dirname(file), other.file).split(path.sep).join('/')}:${other.line}`);
        return copies.length === 0 ? [] : [{ key, line, text: `the ${key} format is also built by hand in ${copies.join(', ')}` }];
    });
}

module.exports = { newViolations, formatViolations: added.formatViolations, timeFormats };
