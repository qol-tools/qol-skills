#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { trigger, armsPullRequest, parkBinary, isSwitchboard, watchedPullRequests } = require('./pr-watch-context.cjs');
const { scriptCommand } = require('./code-mode-script.cjs');

const QOL_PATH_COMPONENT = /(^|[\\/])qol-[^\\/]+([\\/]|$)/;

const HOOK_NAME = 'pr-watch-park-guard';
const WATCHER_RUN = /(^|[\s;&|`(])node\s+\S*pr-watch\.cjs(\s|$)/;
const PARKED_RUN = /(^|[\s;&|`(])\S*qol-cli-sessions(?:\.exe)?\s+park\b[^;&|\n]*\s--\s+node\s+\S*pr-watch\.cjs(\s|$)/;
const WATCHER_HELP = /pr-watch\.cjs\s+(-h|--help)(\s|$)/;
const HOLD = /(^|[\s;&|`(])gh\s+pr\s+merge\s[^;&|\n]*--disable-auto(\s|$)/;
const CODE_MODE_TOOLS = new Set(['REPL', 'Poll']);
const PARK_START = /^\S*qol-cli-sessions(?:\.exe)?\s+park\s/;
const WATCHER_START = /^node\s/;
const HOLD_START = /^gh\s+pr\s+merge\s/;
const TAIL_BYTES = 4 * 1024 * 1024;
const TOOL_USE_ID = /^[\w-]+$/;
const WATCHER_REF = /pr-watch\.cjs\s+(https:\/\/\S+\/pull\/\d+|\d+)(?=\s|$)/;
const BACKGROUND_TASK = /Command running in background with ID: (\w+)/;
const TASK_ENDED = /<task-id>(\w+)<\/task-id>/g;
const LOOKUP_VERBS = new Set(['view', 'list', 'status', 'checks']);
const PIPE_FILTERS = new Set(['jq', 'head', 'tail', 'rg', 'grep', 'cut', 'wc', 'tr']);
const DROPPED_OUTPUT = /^(?:2>&1|(?:[12]|&)?>\s*\/dev\/null)(?=[\s;&|]|$)/;
const WATCHER_PATH = /(^|[\\/])pr-watch\.cjs$/;

function parkCommand(url) {
    const root = process.env.CLAUDE_PLUGIN_ROOT || path.resolve(__dirname, '..');
    return `${parkBinary()} park -- node ${path.join(root, 'bin', 'pr-watch.cjs')} ${url ?? '<pr-url>'} --pretty`;
}

function watcherCommand(url) {
    const root = process.env.CLAUDE_PLUGIN_ROOT || path.resolve(__dirname, '..');
    return `node ${path.join(root, 'bin', 'pr-watch.cjs')} ${url ?? '<pr-url>'} --pretty`;
}

function findFile(dir, name) {
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
        return null;
    }
    const direct = entries.find((entry) => entry.isFile() && entry.name === name);
    if (direct) return path.join(dir, name);
    for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const found = findFile(path.join(dir, entry.name), name);
        if (found) return found;
    }
    return null;
}

function subagentTranscript(payload) {
    const parent = payload?.transcript_path;
    if (!parent || !TOOL_USE_ID.test(payload.agent_id ?? '')) return null;
    const dir = path.join(path.dirname(parent), path.basename(parent, '.jsonl'), 'subagents');
    const name = `agent-${payload.agent_id}.jsonl`;
    const direct = path.join(dir, name);
    return fs.existsSync(direct) ? direct : findFile(dir, name);
}

function readTranscript(file, tail) {
    if (!tail) return fs.readFileSync(file, 'utf8');
    const fd = fs.openSync(file, 'r');
    try {
        const size = fs.fstatSync(fd).size;
        const length = Math.min(size, tail);
        const buffer = Buffer.alloc(length);
        fs.readSync(fd, buffer, 0, length, size - length);
        return buffer.toString('utf8');
    } finally {
        fs.closeSync(fd);
    }
}

function settledArmings(dir = path.join(os.tmpdir(), HOOK_NAME)) {
    const marker = (id) => (TOOL_USE_ID.test(id ?? '') ? path.join(dir, id) : null);
    return {
        has: (id) => Boolean(marker(id)) && fs.existsSync(marker(id)),
        add: (id) => {
            if (!marker(id)) return false;
            try {
                fs.mkdirSync(dir, { recursive: true });
                fs.writeFileSync(marker(id), '');
                return true;
            } catch {
                return false;
            }
        },
    };
}

function watcherMarks(dir = path.join(os.tmpdir(), HOOK_NAME)) {
    const marker = (id) => (TOOL_USE_ID.test(id ?? '') ? path.join(dir, `watch-${id}`) : null);
    return {
        at: (id) => {
            if (!marker(id)) return undefined;
            try {
                return Number(fs.readFileSync(marker(id), 'utf8')) || undefined;
            } catch {
                return undefined;
            }
        },
        add: (id) => {
            if (!marker(id)) return false;
            try {
                fs.mkdirSync(dir, { recursive: true });
                fs.writeFileSync(marker(id), String(Date.now()));
                return true;
            } catch {
                return false;
            }
        },
    };
}

function shellParts(command) {
    const parts = [];
    let part = { words: [], piped: false };
    let word = null;
    let quote = null;
    const endWord = () => {
        if (word !== null) part.words.push(word);
        word = null;
    };
    const endPart = (piped) => {
        endWord();
        if (part.words.length) parts.push(part);
        part = { words: [], piped: piped || (!part.words.length && part.piped) };
    };
    for (let index = 0; index < command.length; index += 1) {
        const char = command[index];
        if (quote === "'") {
            if (char === quote) quote = null;
            else word += char;
            continue;
        }
        if (char === '`' || (char === '$' && command[index + 1] === '(')) return null;
        if (quote) {
            if (char === quote) quote = null;
            else if (char === '\\' && index + 1 < command.length) word += command[++index];
            else word += char;
            continue;
        }
        const dropped = word === null && DROPPED_OUTPUT.exec(command.slice(index));
        if (dropped) {
            index += dropped[0].length - 1;
        } else if (char === "'" || char === '"') {
            quote = char;
            word = word ?? '';
        } else if (char === '\\') {
            const next = command[++index] ?? '';
            if (next !== '\n') word = (word ?? '') + next;
        } else if (char === '#' && word === null) {
            const newline = command.indexOf('\n', index);
            index = (newline === -1 ? command.length : newline) - 1;
        } else if ('<>()'.includes(char)) {
            return null;
        } else if (char === '|') {
            const or = command[index + 1] === '|';
            if (or) index += 1;
            endPart(!or);
        } else if (char === '&') {
            if (command[index + 1] !== '&') return null;
            index += 1;
            endPart(false);
        } else if (char === ';' || char === '\n') {
            endPart(false);
        } else if (/\s/.test(char)) {
            endWord();
        } else {
            word = (word ?? '') + char;
        }
    }
    if (quote) return null;
    endPart(false);
    return parts;
}

function lookupPart({ words: [name, ...args], piped }) {
    if (piped && PIPE_FILTERS.has(name)) return !args.some((arg) => arg.startsWith('--pre'));
    if (name === 'cd') return true;
    if (name === 'gh') return args[0] === 'pr' && LOOKUP_VERBS.has(args[1]) && !args.some((arg) => arg.startsWith('--watch'));
    return name === 'node' && args.length === 2 && WATCHER_PATH.test(args[0]) && (args[1] === '-h' || args[1] === '--help');
}

function readOnlyLookup(command) {
    const parts = shellParts(command);
    return Boolean(parts?.length) && parts.every(lookupPart);
}

function readPayload() {
    try {
        return JSON.parse(fs.readFileSync(0, 'utf8'));
    } catch {
        return null;
    }
}

function unparkedWatcher(command) {
    if (!command || !WATCHER_RUN.test(command) || WATCHER_HELP.test(command)) return false;
    return !PARKED_RUN.test(command);
}

function watcherRun(command) {
    return Boolean(command) && WATCHER_RUN.test(command) && !WATCHER_HELP.test(command);
}

function backgroundWatcher(command, background) {
    return background === true && watcherRun(command) && !PARKED_RUN.test(command);
}

function misplacedWatcher(command, background) {
    return watcherRun(command) && !backgroundWatcher(command, background);
}

const parkedCall = (call) => PARKED_RUN.test(call.command);
const backgroundCall = (call) => backgroundWatcher(call.command, call.background);

function denyUnparked() {
    return {
        hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason:
                'The pull request watcher runs only under a parked session, so no terminal stays open while it waits.\n' +
                `[${HOOK_NAME}] run \`${parkCommand()}\` and end your turn; qol resumes this conversation when the watcher exits`,
        },
    };
}

function denyForegroundWatcher(command) {
    return {
        hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason:
                'A subagent cannot park, and the pull request watcher must not hold your turn, so it runs as a background Bash call.\n' +
                `[${HOOK_NAME}] call Bash with run_in_background true and the bare command \`${watcherCommand(WATCHER_REF.exec(command)?.[1])}\`, then end your turn; Claude Code wakes you when the watcher exits`,
        },
    };
}

function textOf(content) {
    if (typeof content === 'string') return content;
    if (!Array.isArray(content)) return '';
    return content.map((block) => (typeof block?.text === 'string' ? block.text : '')).join('\n');
}

function bashCalls(transcript) {
    const results = new Map();
    const tasks = new Map();
    const ended = new Set();
    const calls = [];
    for (const line of transcript.split('\n')) {
        if (!line.includes('"tool_') && !line.includes('<task-id>')) continue;
        let entry;
        try {
            entry = JSON.parse(line);
        } catch {
            continue;
        }
        const content = entry?.message?.content;
        if (entry?.type === 'user') {
            for (const task of textOf(content).matchAll(TASK_ENDED)) ended.add(task[1]);
        }
        if (!Array.isArray(content)) continue;
        for (const block of content) {
            if (block?.type === 'tool_use' && block.name === 'Bash' && typeof block.input?.command === 'string') {
                calls.push({ id: block.id, command: block.input.command, cwd: entry.cwd, background: block.input.run_in_background === true, at: Date.parse(entry.timestamp) });
            } else if (block?.type === 'tool_use' && block.name === 'TaskStop' && typeof block.input?.task_id === 'string') {
                ended.add(block.input.task_id);
            } else if (block?.type === 'tool_result') {
                results.set(block.tool_use_id, block.is_error !== true);
                tasks.set(block.tool_use_id, BACKGROUND_TASK.exec(textOf(block.content))?.[1]);
            }
        }
    }
    return calls.map((call) => {
        const task = tasks.get(call.id);
        return { ...call, ok: results.get(call.id) === true, running: call.background && task !== undefined && !ended.has(task) };
    });
}

function stillWatches(calls, before, url, watches) {
    if (!url) return false;
    return calls.slice(0, before).some((call) => call.ok && call.running && watches(call) && WATCHER_REF.exec(call.command)?.[1] === url);
}

function unparkedPullRequest(calls, cwd, exec, watches = parkedCall) {
    let watched;
    for (let index = calls.length - 1; index >= 0; index -= 1) {
        const call = calls[index];
        if (!call.ok) continue;
        if (watches(call) || HOLD.test(call.command)) return null;
        const hit = trigger(call.command, call.cwd || cwd, exec);
        if (!hit) continue;
        if (stillWatches(calls, index, hit.url, watches)) return null;
        watched ??= watchedPullRequests(exec);
        if (!hit.url || !watched.has(hit.url)) return hit;
    }
    return null;
}

function unparkedArming(calls, cwd, exec, settled, watches = parkedCall, watcherPassed = undefined) {
    let watched;
    for (let index = calls.length - 1; index >= 0; index -= 1) {
        const call = calls[index];
        if (watches(call)) return null;
        if (!call.ok) continue;
        if (HOLD.test(call.command)) return null;
        if (!armsPullRequest(call.command) || settled.has(call.id)) continue;
        if (call.at < watcherPassed) return null;
        const hit = trigger(call.command, call.cwd || cwd, exec);
        if (hit && !hit.url) return hit;
        if (hit) {
            watched ??= watchedPullRequests(exec);
            if (!watched.has(hit.url)) return hit;
        }
        settled.add(call.id);
    }
    return null;
}

function scriptLetsThrough(code, subagent) {
    const call = scriptCommand(code);
    if (!call) return false;
    if (readOnlyLookup(call.command)) return true;
    if (WATCHER_HELP.test(call.command)) return false;
    if (HOLD_START.test(call.command)) return HOLD.test(call.command);
    if (subagent) return WATCHER_START.test(call.command) && backgroundCall(call);
    return PARK_START.test(call.command) && parkedCall(call);
}

function letsThrough(payload, subagent) {
    const tool = payload.tool_name || payload.tool;
    if (tool === 'REPL') return scriptLetsThrough(payload.tool_input?.code, subagent);
    if (tool !== 'Bash') return false;
    const command = payload.tool_input?.command ?? '';
    const watch = subagent ? backgroundWatcher(command, payload.tool_input?.run_in_background) : PARKED_RUN.test(command);
    return watch || HOLD.test(command) || armsPullRequest(command) === 'arm' || readOnlyLookup(command);
}

function scriptHint(payload, command, background) {
    if (!CODE_MODE_TOOLS.has(payload.tool_name || payload.tool)) return '';
    const flag = background ? ', run_in_background: true' : '';
    return `; in Code Mode write a script that is only \`await tools.Bash({ command: '${command.replaceAll('\\', '/')}'${flag} })\``;
}

function denyUntilParked(hit, payload) {
    return {
        hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason:
                'A pull request you opened or armed has no watcher, so a failed check or review would reach no one. Park on it before anything else.\n' +
                `[${HOOK_NAME}] run \`${parkCommand(hit.url)}\`, or \`gh pr merge --disable-auto <number>\` if the user is testing or holding it${scriptHint(payload, parkCommand(hit.url), false)}`,
        },
    };
}

function denyUntilWatched(hit, payload) {
    return {
        hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason:
                'A pull request you opened or armed has no watcher, so a failed check or review would reach no one. Start its watcher in the background before anything else.\n' +
                `[${HOOK_NAME}] call Bash with run_in_background true and \`${watcherCommand(hit.url)}\`, or run \`gh pr merge --disable-auto <number>\` if the user is testing or holding it${scriptHint(payload, watcherCommand(hit.url), true)}`,
        },
    };
}

function blockSubagentStop(hit) {
    return {
        decision: 'block',
        reason:
            `The pull request ${hit.url ?? 'you opened or pushed'} is not being watched yet. Start its watcher in the background before ending your turn: Bash with run_in_background true and \`${watcherCommand(hit.url)}\`. ` +
            `If the user said they are testing or holding it, run \`gh pr merge --disable-auto <number>\` instead. [${HOOK_NAME}]`,
    };
}

function blockStop(hit) {
    return {
        decision: 'block',
        reason:
            `A pull request you opened or pushed is not being watched yet. Park this session on its watcher before ending the turn: \`${parkCommand(hit.url)}\`. ` +
            `If the user said they are testing or holding it, run \`gh pr merge --disable-auto <number>\` instead. [${HOOK_NAME}]`,
    };
}

function decide(payload, read = readTranscript, exec, env = process.env, settled = settledArmings(), locate = subagentTranscript, marks = watcherMarks()) {
    if (!QOL_PATH_COMPONENT.test(payload?.cwd || process.cwd())) return null;
    const event = payload?.hook_event_name;
    const subagent = Boolean(payload?.agent_id);
    const watches = subagent ? backgroundCall : parkedCall;
    const owner = subagent ? payload?.agent_id : payload?.session_id;
    if (event === 'PreToolUse') {
        const bash = (payload.tool_name || payload.tool) === 'Bash';
        const command = payload.tool_input?.command ?? '';
        if (bash && subagent && misplacedWatcher(command, payload.tool_input?.run_in_background)) return denyForegroundWatcher(command);
        if (bash && !subagent && unparkedWatcher(command)) return denyUnparked();
        const startsWatcher = subagent
            ? backgroundWatcher(command, payload.tool_input?.run_in_background)
            : PARKED_RUN.test(command) && !WATCHER_HELP.test(command);
        if (bash && startsWatcher) marks.add(owner);
        const file = subagent ? locate(payload) : payload.transcript_path;
        if (!file || letsThrough(payload, subagent)) return null;
        let transcript;
        try {
            transcript = read(file, TAIL_BYTES);
        } catch {
            return null;
        }
        const hit = unparkedArming(bashCalls(transcript), payload.cwd || process.cwd(), exec, settled, watches, marks.at(owner));
        if (!hit) return null;
        if (subagent) return denyUntilWatched(hit, payload);
        return isSwitchboard(env, exec) ? null : denyUntilParked(hit, payload);
    }
    if (event === 'Stop' || event === 'SubagentStop') {
        const file = event === 'SubagentStop' ? payload.agent_transcript_path : payload.transcript_path;
        if (payload.stop_hook_active || !file) return null;
        let transcript;
        try {
            transcript = read(file);
        } catch {
            return null;
        }
        const hit = unparkedPullRequest(bashCalls(transcript), payload.cwd || process.cwd(), exec, watches);
        if (!hit) return null;
        if (event === 'SubagentStop') return blockSubagentStop(hit);
        return isSwitchboard(env, exec) ? null : blockStop(hit);
    }
    return null;
}

function main() {
    const decision = decide(readPayload());
    if (decision) process.stdout.write(JSON.stringify(decision));
    return 0;
}

module.exports = { decide, unparkedWatcher, misplacedWatcher, readOnlyLookup, bashCalls, unparkedPullRequest, unparkedArming, settledArmings, watcherMarks, subagentTranscript };

if (require.main === module) {
    try {
        process.exit(main());
    } catch {
        process.exit(0);
    }
}
