'use strict';

const TEMPLATE = '`(?:[^`\\\\$\\n]|\\$(?!\\{))*`';
const TEXT = `(?:'[^'\\\\\\n]*'|"[^"\\\\\\n]*"|${TEMPLATE})`;
const SHELL_CALL = `\\$(?:(?<template>${TEMPLATE})|\\(\\s*(?<text>${TEXT})\\s*(?:,\\s*\\d+\\s*)?\\))`;
const TOOL_CALL = `tools(?:\\.Bash|\\[\\s*(?:'Bash'|"Bash")\\s*\\])\\(\\s*\\{(?<fields>(?:${TEXT}|[^'"\`{}])*)\\}\\s*\\)`;
const READERS = '(?:\\s*\\.(?:(?:nothrow|quiet|text|lines|json)\\(\\s*\\)|timeout\\(\\s*\\d+\\s*\\)|\\w+\\b(?!\\s*[(`])))*';
const CALL = `(?<open>\\(\\s*)?(?:await\\s+)?(?:${SHELL_CALL}|${TOOL_CALL})${READERS}(?<close>\\s*\\)${READERS})?`;
const ONE_CALL = new RegExp(`^\\s*(?:(?:const|let|var)\\s+(?<name>\\w+)\\s*=\\s*)?${CALL}\\s*;?\\s*(?:\\k<name>(?:\\.\\w+)*\\s*;?\\s*)?$`);
const FIELD = new RegExp(`\\s*(?:(\\w+)|'(\\w+)'|"(\\w+)")\\s*:\\s*(${TEXT}|\\d+|true|false)\\s*(?:,\\s*|$)`, 'y');
const FIELDS = new Set(['command', 'description', 'timeout', 'run_in_background']);

const MAX_SCRIPT = 2000;
const LONG_GAP = /\s{16}/;

const LEADING_CD = /^\s*cd\s+(?:'[^'\n]*'|"[^"$`\\\n]*"|[^\s;&|<>`$()'"\\#]+)\s*&&\s*/;
const MERGED_STDERR = /\s2>&1\s*$/;
const SHELL_SYNTAX = /[;&|<>`$()#\n\r]/;

function bashFields(source) {
    const fields = new Map();
    FIELD.lastIndex = 0;
    while (FIELD.lastIndex < source.length) {
        const match = FIELD.exec(source);
        if (!match) return null;
        const key = match[1] ?? match[2] ?? match[3];
        if (!FIELDS.has(key) || fields.has(key)) return null;
        fields.set(key, match[4]);
    }
    return fields;
}

function onlyBashCall(code) {
    const source = typeof code === 'string' ? code.trim() : '';
    if (source.length > MAX_SCRIPT || LONG_GAP.test(source)) return null;
    const groups = ONE_CALL.exec(source)?.groups;
    if (!groups || Boolean(groups.open) !== Boolean(groups.close)) return null;
    const literal = groups.template ?? groups.text;
    if (literal) return { command: literal.slice(1, -1), background: false };
    const fields = bashFields(groups.fields.trim());
    const command = fields?.get('command');
    if (!command || !/^['"`]/.test(command)) return null;
    return { command: command.slice(1, -1), background: fields.get('run_in_background') === 'true' };
}

function onlyCommand(line) {
    const command = line.replace(LEADING_CD, '').replace(MERGED_STDERR, '').trim();
    return command && !SHELL_SYNTAX.test(command) ? command : null;
}

function scriptCommand(code) {
    const call = onlyBashCall(code);
    const command = call && onlyCommand(call.command);
    return command ? { command, background: call.background } : null;
}

module.exports = { scriptCommand };
