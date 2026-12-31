'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HOOK = path.join(__dirname, '..', 'bin', 'inject-session-bridge-context.cjs');
const MCP_CONFIG = path.join(__dirname, '..', '.mcp.json');
const SKILL = path.join(__dirname, '..', 'skills', 'qol-sessions', 'SKILL.md');
const BRIDGE_MAX_TIMEOUT_SECONDS = 86_400;
const os = require('node:os');
const {
    laneSpawnAvailable,
    TIER_RULE_MARKER,
    ARCHITECT_ENVELOPE_PATTERN,
    ARCHITECT_RECEIVER_CONTEXT,
    BRIDGE_CONTEXT,
    BRIDGE_MARKER,
    ARCHITECT_RECEIVER_MARKER,
    BRIDGE_TOPIC_PATTERN,
    QOL_WORKSPACE_PATTERN,
    TIER_RULE,
    shouldInject,
    shouldInjectTierRule,
} = require('../bin/inject-session-bridge-context.cjs');

const PROBE_PRELOAD = `
const childProcess = require('node:child_process');
const probe = JSON.parse(process.env.QOL_TEST_PROBE);
childProcess.spawnSync = () => (probe.missing
    ? { error: new Error('ENOENT'), status: null, stdout: '', stderr: '' }
    : { status: probe.status, stdout: probe.stdout, stderr: '' });
`;

const LANES_READY = { status: 0, stdout: JSON.stringify({ lane_spawn: true }) };
const QOL_CWD = '/work/Git/qol-skills';

const attachment = (...texts) => ({ type: 'attachment', attachment: { type: 'hook_additional_context', content: texts } });
const compaction = { type: 'user', isCompactSummary: true, message: { role: 'user', content: 'summary of earlier work' } };
const plain = { type: 'user', message: { role: 'user', content: 'fix the padding' } };

function records(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qol-said-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const write = (name, entries) => {
        const file = path.join(dir, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, entries.map((item) => JSON.stringify(item)).join('\n'));
        return file;
    };
    return { dir, write };
}

function contextOf(payload) {
    const result = run({ hook_event_name: 'UserPromptSubmit', ...payload });
    assert.equal(result.status, 0);
    return result.stdout ? JSON.parse(result.stdout).hookSpecificOutput.additionalContext : '';
}

function run(payload, probe = LANES_READY) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qol-probe-'));
    try {
        const preload = path.join(dir, 'probe-preload.cjs');
        fs.writeFileSync(preload, PROBE_PRELOAD);
        return spawnSync(process.execPath, ['--require', preload, HOOK], {
            input: JSON.stringify(payload),
            encoding: 'utf8',
            env: { ...process.env, QOL_TEST_PROBE: JSON.stringify(probe) },
        });
    } finally {
        fs.rmSync(dir, { recursive: true });
    }
}

test('bridge topics are role-based and bind lanes to a declared harness and model', () => {
    assert.ok(BRIDGE_TOPIC_PATTERN.test('delegate this to an implementation agent'));
    assert.ok(BRIDGE_TOPIC_PATTERN.test('bridge two terminals'));
    assert.ok(BRIDGE_TOPIC_PATTERN.test('the architect should review the handoff'));
    assert.match(BRIDGE_CONTEXT, /tool, model, and effort the architect passes explicitly/);
    assert.match(BRIDGE_CONTEXT, /tool_models/);
    assert.doesNotMatch(BRIDGE_CONTEXT, /deepseek|glm/i);
    assert.doesNotMatch(BRIDGE_CONTEXT, /never spawned/);
});

test('unrelated prompts stay silent outside a qol workspace', () => {
    assert.ok(!shouldInject({ prompt: 'fix the settings panel padding' }));
    const result = run({
        hook_event_name: 'UserPromptSubmit',
        prompt: 'fix padding',
        cwd: '/tmp/elsewhere',
    });
    assert.equal(result.status, 0);
    assert.equal(result.stdout, '');
});

test('the tier rule fires on any prompt inside a qol workspace', () => {
    const qolCwd = '/media/kmrh47/WD_SN850X/Git/qol-skills';
    assert.ok(QOL_WORKSPACE_PATTERN.test(qolCwd));
    assert.ok(!QOL_WORKSPACE_PATTERN.test('/tmp/elsewhere'));
    assert.ok(shouldInjectTierRule({ hook_event_name: 'UserPromptSubmit', prompt: 'fix padding', cwd: qolCwd }, () => true));
    assert.ok(!shouldInjectTierRule({ hook_event_name: 'PreToolUse', prompt: 'fix padding', cwd: qolCwd }));
    assert.ok(!shouldInjectTierRule({ prompt: '[qol session bridge]\nact as the implementer', cwd: qolCwd }));
    assert.doesNotMatch(TIER_RULE, /gpt|codex|kimi|fable|deepseek|glm/i);
    assert.match(TIER_RULE, /allowed_models/);
    assert.match(TIER_RULE, /any harness\/model pair the sessions\.toml tool_models mapping declares/);
    assert.match(TIER_RULE, /one launch-flag source/);
    assert.doesNotMatch(TIER_RULE, /forbidden|only permitted lane tool/);
    assert.match(TIER_RULE, /never through a raw harness spawn/);
    assert.match(TIER_RULE, /session_spawn/);
    assert.match(TIER_RULE, /Implementation lanes in other terminals/);
    assert.match(TIER_RULE, /an engine's own skill decides how its lanes start/);
    assert.doesNotMatch(TIER_RULE, /never in-harness|research, and preliminary-review/);
    assert.match(TIER_RULE, /never build, test, lint, format or commit/);
    assert.match(TIER_RULE, /the gate the repository's own rules name, in qol-monorepo CI/);
    const result = run({
        hook_event_name: 'UserPromptSubmit',
        prompt: 'fix padding',
        cwd: qolCwd,
    });
    assert.equal(result.status, 0);
    const context = JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
    assert.match(context, /\[qol-sessions tier rule\]/);
    assert.match(context, /never through a raw harness spawn/);
    assert.doesNotMatch(context, /sessions_list/);
});

test('the tier rule is repeated only when the live context has lost it', (t) => {
    const { write } = records(t);
    const ruled = attachment(`${TIER_RULE_MARKER} The current session is the architect`);
    const quoted = { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: TIER_RULE }] } };
    const payload = (file) => ({ prompt: 'fix padding', cwd: QOL_CWD, transcript_path: file });

    assert.match(contextOf(payload(write('none.jsonl', [plain]))), /tier rule/);
    assert.equal(contextOf(payload(write('carried.jsonl', [plain, ruled, plain]))), '');
    assert.match(contextOf(payload(write('dropped.jsonl', [ruled, compaction, plain]))), /tier rule/);
    assert.equal(contextOf(payload(write('again.jsonl', [ruled, compaction, ruled]))), '');
    assert.match(contextOf(payload(write('quoted.jsonl', [plain, quoted]))), /tier rule/);
    assert.match(contextOf(payload('/nonexistent/transcript.jsonl')), /tier rule/);
    assert.ok(!shouldInjectTierRule({ hook_event_name: 'UserPromptSubmit', ...payload(write('c.jsonl', [ruled])) }, () => true));
    assert.ok(TIER_RULE.startsWith(TIER_RULE_MARKER));
});

test('the bridge text is said once per context', (t) => {
    const { write } = records(t);
    const prompt = 'hand off implementation to another agent terminal';
    const elsewhere = (file) => ({ prompt, cwd: '/tmp/elsewhere', transcript_path: file });

    assert.ok(BRIDGE_CONTEXT.startsWith(BRIDGE_MARKER));
    const first = contextOf(elsewhere(write('first.jsonl', [plain])));
    assert.equal(first, BRIDGE_CONTEXT);
    assert.equal(contextOf(elsewhere(write('second.jsonl', [plain, attachment(first), plain]))), '');
    assert.equal(contextOf(elsewhere(write('compacted.jsonl', [attachment(first), compaction, plain]))), BRIDGE_CONTEXT);
    const quoted = { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: first }] } };
    assert.equal(contextOf(elsewhere(write('quoted.jsonl', [quoted]))), BRIDGE_CONTEXT);
});

test('a bridge text said together with the tier rule is not repeated', (t) => {
    const { write } = records(t);
    const prompt = 'hand off implementation to another agent terminal';
    const first = contextOf({ prompt, cwd: QOL_CWD, transcript_path: write('first.jsonl', [plain]) });
    assert.match(first, /\[qol-sessions tier rule\]/);
    assert.match(first, /sessions_list/);
    const second = write('second.jsonl', [plain, attachment(first)]);
    assert.equal(contextOf({ prompt, cwd: QOL_CWD, transcript_path: second }), '');
});

test('the architect receiver text is said once per context', (t) => {
    const { write } = records(t);
    const prompt = '[qol session bridge to architect]\nA request is open on this session.';
    const elsewhere = (file) => ({ prompt, cwd: '/tmp/elsewhere', transcript_path: file });

    assert.ok(ARCHITECT_RECEIVER_CONTEXT.startsWith(ARCHITECT_RECEIVER_MARKER));
    const first = contextOf(elsewhere(write('first.jsonl', [plain])));
    assert.equal(first, ARCHITECT_RECEIVER_CONTEXT);
    assert.equal(contextOf(elsewhere(write('second.jsonl', [attachment(first)]))), '');
    assert.equal(contextOf(elsewhere(write('compacted.jsonl', [attachment(first), compaction]))), ARCHITECT_RECEIVER_CONTEXT);

    const both = contextOf({ prompt, cwd: QOL_CWD, transcript_path: write('qol.jsonl', [plain]) });
    assert.match(both, /tier rule[\s\S]*architect receiver/);
    assert.equal(contextOf({ prompt, cwd: QOL_CWD, transcript_path: write('qol2.jsonl', [attachment(both)]) }), '');
});

test('a subagent reads its own record and not its parent\'s', (t) => {
    const { write } = records(t);
    const transcript_path = write('s1.jsonl', [attachment(BRIDGE_CONTEXT)]);
    write(path.join('s1', 'subagents', 'agent-a1.jsonl'), [plain]);
    const prompt = 'hand off implementation to another agent terminal';
    assert.equal(contextOf({ prompt, cwd: '/tmp/elsewhere', transcript_path }), '');
    assert.equal(contextOf({ prompt, cwd: '/tmp/elsewhere', transcript_path, agent_id: 'a1' }), BRIDGE_CONTEXT);
});

test('the tier rule waits until a lane can actually spawn at the tier', () => {
    const qolCwd = '/media/kmrh47/WD_SN850X/Git/qol-skills';
    const payload = { hook_event_name: 'UserPromptSubmit', prompt: 'fix padding', cwd: qolCwd };
    assert.ok(shouldInjectTierRule(payload, () => true));
    assert.ok(!shouldInjectTierRule(payload, () => false));

    const probe = (result) => laneSpawnAvailable(() => result);
    assert.ok(probe({ status: 0, stdout: JSON.stringify({ lane_spawn: true }) }));
    assert.ok(!probe({ status: 0, stdout: JSON.stringify({ lane_spawn: false }) }));
    assert.ok(!probe({ status: 0, stdout: 'not json' }));
    assert.ok(!probe({ status: 0, stdout: JSON.stringify({}) }));
    assert.ok(!probe({ status: 1, stdout: JSON.stringify({ lane_spawn: true }) }));
    assert.ok(!probe({ error: new Error('ENOENT'), status: null, stdout: '' }));
    assert.ok(!probe(undefined));
    assert.ok(!laneSpawnAvailable(() => { throw new Error('spawn failed'); }));
    let probed = null;
    laneSpawnAvailable((program, args) => {
        probed = [program, ...args];
        return { status: 0, stdout: JSON.stringify({ lane_spawn: true }) };
    });
    assert.deepEqual(probed, ['qol', 'sessions', 'capability']);
});

test('a failed capability probe is silent instead of an error', () => {
    const qolCwd = '/media/kmrh47/WD_SN850X/Git/qol-skills';
    const payload = { hook_event_name: 'UserPromptSubmit', prompt: 'fix padding', cwd: qolCwd };
    const probes = [
        { missing: true },
        { status: 3, stdout: '' },
        { status: 0, stdout: 'not json' },
        { status: 0, stdout: JSON.stringify({ lane_spawn: false }) },
    ];
    for (const probe of probes) {
        const result = run(payload, probe);
        assert.equal(result.status, 0);
        assert.equal(result.stdout, '');
        assert.equal(result.stderr, '');
    }
});

test('a bridge-topic prompt still receives the bridge context after the tier rule is settled', () => {
    const qolCwd = '/media/kmrh47/WD_SN850X/Git/qol-skills';
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qol-tier-')), 'transcript.jsonl');
    fs.writeFileSync(file, JSON.stringify(attachment(`${TIER_RULE_MARKER} settled`)));
    const result = run({
        hook_event_name: 'UserPromptSubmit',
        prompt: 'hand off implementation to another agent terminal',
        cwd: qolCwd,
        transcript_path: file,
    });
    assert.equal(result.status, 0);
    const context = JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
    assert.doesNotMatch(context, /\[qol-sessions tier rule\]/);
    assert.match(context, /session_bridge/);
});

test('a qol workspace topic prompt receives the tier rule plus the full bridge context', () => {
    const qolCwd = '/media/kmrh47/WD_SN850X/Git/qol-skills';
    const result = run({
        hook_event_name: 'UserPromptSubmit',
        prompt: 'hand off implementation to another agent terminal',
        cwd: qolCwd,
    });
    assert.equal(result.status, 0);
    const context = JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
    assert.match(context, /\[qol-sessions tier rule\]/);
    assert.match(context, /sessions_list/);
});

test('matching prompts receive the event-driven feature loop', () => {
    for (const prompt of [
        'hand off implementation to another agent terminal',
        'send it to the agent',
        'await the agent response',
    ]) {
        const result = run({ hook_event_name: 'UserPromptSubmit', prompt, cwd: '/tmp/elsewhere' });
        assert.equal(result.status, 0);
        const context = JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
        assert.match(context, /sessions_list/);
        assert.match(context, /session_spawn/);
        assert.match(context, /lane-stable key/);
        assert.match(context, /returns only a live bridgeable session/);
        assert.match(context, /session_bridge/);
        assert.match(context, /session_loop_close/);
        assert.match(context, /Spawned lanes run the tool, model, and effort the architect passes explicitly/);
        assert.match(context, /verdict synthesis, and the final report happen in-session/);
        assert.match(context, /qol-workflow:git-trees/);
        assert.match(context, /qol-workflow:commit/);
        assert.match(context, /worktree route and canonical squash-to-one-commit/);
        assert.match(context, /As a lane you edit only the paths the architect names and never run build, test, lint, format, or git commands/);
        assert.match(context, /the gate the repository's own rules name, in qol-monorepo CI/);
        assert.doesNotMatch(context, /verifies the whole round centrally/);
        assert.match(context, /session token as opaque and instance-bound/);
        assert.match(context, /never scan terminal sockets, override backend environment variables/);
        assert.match(context, /one bounded implementation round at a time/);
        assert.match(context, /let the watcher wake you with its report/);
        assert.match(context, /session_bridge takes only a session/);
        assert.match(context, /submitted=false/);
        assert.match(context, /completion_marker as acknowledge_marker/);
        assert.match(context, /does not prove delivery or activity/);
        assert.match(context, /only report lifecycle states the sessions surface emits/);
        assert.match(context, /Never wake the reasoning loop to poll/);
        assert.match(context, /background completion waiter/);
        assert.match(context, /ready for review, not feature acceptance/);
        assert.match(context, /another bounded correction round unless the feature meets/);
        assert.match(context, /integration owns the continuation hooks/);
        assert.match(context, /never create, spawn, or poll hooks yourself/);
        assert.match(context, /never stop at a round boundary/);
        assert.match(context, /Continue until the architect accepts the entire feature/);
        assert.match(context, /final response session and completion_marker, outcome accepted/);
        assert.match(context, /Once session_loop_close succeeds \(loop_closed=true in its receipt\)/);
        assert.match(context, /may summarize the canonical report from the receipt/);
        assert.match(context, /outcome paused and record the unfinished scope under remaining/);
    }
});

test('the skill leaves the gate to the repository and lane starts to each engine', () => {
    const skill = fs.readFileSync(SKILL, 'utf8');
    assert.match(skill, /an engine's own skill decides how its lanes start/);
    assert.match(skill, /the one the repository's own rules name/);
    assert.doesNotMatch(skill, /runs the gate once for the whole round|happens once, centrally, after the fan-in/);
});

test('the skill requires an event-driven review loop through feature acceptance', () => {
    const skill = fs.readFileSync(SKILL, 'utf8');
    assert.match(skill, /one event-driven transaction per implementation round/);
    assert.match(skill, /Every round is fire-and-forget/);
    assert.match(skill, /never pass `task` to `session_bridge`/);
    assert.match(skill, /completed spawned-lane wake arrives after the watcher has closed the lane and its pending checkpoint/);
    assert.match(skill, /review that report directly and do not call `session_bridge`/);
    assert.match(skill, /the watcher's wake message is the only resume signal/);
    assert.match(skill, /proves neither delivery nor implementation activity/);
    assert.match(skill, /Never announce that the target is connected, resumed, active, or complete unless `session_bridge` reports that lifecycle state/);
    assert.match(skill, /never call `session_bridge` speculatively/);
    assert.match(skill, /Never poll a process, continuation handle, screen, session, status, or clock/);
    assert.match(skill, /A round-complete wake means ready for architect review; it never means the feature is accepted/);
    assert.match(skill, /recover an interrupted round/);
    assert.match(skill, /returns `submitted=false`/);
    assert.match(skill, /`completion_marker` as `acknowledge_marker`/);
    assert.match(skill, /checkpoint remains available for acknowledgement by `session_loop_close`/);
    assert.match(skill, /`session_spawn` is keyed, not heuristic/);
    assert.match(skill, /immediately usable by `session_bridge`/);
    assert.match(skill, /Treat every token returned by `sessions_list` or `session_spawn` as an opaque, instance-bound capability/);
    assert.match(skill, /Never inspect terminal sockets, override backend environment variables/);
    assert.match(skill, /Then return to step 3/);
    assert.match(skill, /call `session_loop_close` with the final response's `session` and `completion_marker`/);
    assert.match(skill, /CLI-session integration installs the continuation hooks/);
    assert.match(skill, /Agents never create, spawn, or poll hooks themselves/);
    assert.match(skill, /queues another architect turn after the agent settles/);
    assert.match(skill, /Stop-capable host blocks the round-boundary response/);
    assert.match(skill, /`session_loop_close` is the only termination path/);
    assert.match(skill, /Never call it to accept one implementation round/);
    assert.match(skill, /Load `qol-workflow:git-trees`/);
    assert.match(skill, /`qol-workflow:commit` before committing/);
    assert.match(skill, /worktree route/);
    assert.match(skill, /squash-to-one-commit integration/);
    assert.match(skill, /What landed \/ Before \/ Now \/ Verification \/ Remaining/);
    assert.match(skill, /Do not use `read`, `send`, `wait`, or `focus` as an agent fallback/);
    assert.match(skill, /outer MCP tool deadline longer than the CLI bridge's maximum round timeout/);
});

test('the Codex MCP host outlives the longest bridge round', () => {
    const config = JSON.parse(fs.readFileSync(MCP_CONFIG, 'utf8'));
    const server = config.mcpServers['qol-sessions'];
    assert.ok(Number.isInteger(server.tool_timeout_sec));
    assert.ok(server.tool_timeout_sec > BRIDGE_MAX_TIMEOUT_SECONDS);
});

test('the implementation bridge envelope does not receive architect instructions', () => {
    const result = run({
        hook_event_name: 'UserPromptSubmit',
        prompt: '[qol session bridge]\nAct as the implementation agent. Do not delegate it.',
        cwd: '/media/kmrh47/WD_SN850X/Git/qol-skills',
    });
    assert.equal(result.status, 0);
    assert.equal(result.stdout, '');
});

test('a session message knock receives neither the tier rule nor the bridge context', () => {
    for (const prompt of [
        '[qol session] 1 new message from sim-cli. Read it with session_inbox.',
        '[qol session] board reply in thread t-1792227581-3f. Read it with session_board.',
    ]) {
        const result = run({
            hook_event_name: 'UserPromptSubmit',
            prompt,
            cwd: '/media/kmrh47/WD_SN850X/Git/qol-skills',
        });
        assert.equal(result.status, 0);
        assert.equal(result.stdout, '');
    }
});

test('the architect bridge envelope receives the architect-receiver context', () => {
    const result = run({
        hook_event_name: 'UserPromptSubmit',
        prompt: '[qol session bridge to architect]\nA request is open on this session. Accept it or decline with a reason.',
        cwd: '/media/kmrh47/WD_SN850X/Git/qol-skills',
    });
    assert.equal(result.status, 0);
    const context = JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
    assert.match(context, /\[qol-sessions architect receiver\]/);
    assert.match(context, /\[qol-sessions tier rule\]/);
    assert.match(context, /durable role record/);
    assert.match(context, /never changes the receiver's role/);
    assert.match(context, /accept the request into your own loop/);
    assert.match(context, /decline it with a reason/);
    assert.match(context, /completion fragments joined with no spaces or punctuation/);
    assert.match(context, /Keep loop ownership/);
    assert.doesNotMatch(context, /sessions_list/);
});

test('the architect envelope works outside a qol workspace without the tier rule', () => {
    const result = run({
        hook_event_name: 'UserPromptSubmit',
        prompt: '[qol session bridge to architect]\nA request is open on this session.',
        cwd: '/tmp/elsewhere',
    });
    assert.equal(result.status, 0);
    const context = JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
    assert.match(context, /\[qol-sessions architect receiver\]/);
    assert.doesNotMatch(context, /tier rule/);
    const nonBridge = run({
        hook_event_name: 'PreToolUse',
        prompt: '[qol session bridge to architect]\nA request is open on this session.',
        cwd: '/tmp/elsewhere',
    });
    assert.equal(nonBridge.status, 0);
    assert.equal(nonBridge.stdout, '');
});

test('the hook exports the architect envelope pattern and receiver context', () => {
    assert.ok(ARCHITECT_ENVELOPE_PATTERN instanceof RegExp);
    assert.ok(ARCHITECT_ENVELOPE_PATTERN.test('[qol session bridge to architect]\nA request is open'));
    assert.ok(ARCHITECT_ENVELOPE_PATTERN.test('  [qol session bridge to architect]'));
    assert.ok(!ARCHITECT_ENVELOPE_PATTERN.test('[qol session bridge]\nAct as the implementation agent'));
    assert.ok(!ARCHITECT_ENVELOPE_PATTERN.test('[qol session bridge to architect-extra]'));
    assert.ok(ARCHITECT_ENVELOPE_PATTERN.test('[qol session] Message from fix-alt-tab: look\n> at this\n\nCompletion fragments: `QOL_BRIDGE_DONE_` and `abc123`.'));
    assert.ok(!ARCHITECT_ENVELOPE_PATTERN.test('[qol session] Message from fix-alt-tab: done, tests green'));
    assert.ok(typeof ARCHITECT_RECEIVER_CONTEXT === 'string');
    assert.ok(ARCHITECT_RECEIVER_CONTEXT.length > 0);
    assert.ok(shouldInject({
        hook_event_name: 'UserPromptSubmit',
        prompt: '[qol session bridge to architect]\nA request is open',
    }));
    assert.ok(!shouldInject({
        hook_event_name: 'UserPromptSubmit',
        prompt: '[qol session bridge]\nAct as the implementation agent',
    }));
});

test('other hook events and malformed input stay silent', () => {
    const wrongEvent = run({ hook_event_name: 'PreToolUse', prompt: 'bridge agents' });
    assert.equal(wrongEvent.status, 0);
    assert.equal(wrongEvent.stdout, '');

    const malformed = spawnSync(process.execPath, [HOOK], { input: 'not-json', encoding: 'utf8' });
    assert.equal(malformed.status, 0);
    assert.equal(malformed.stdout, '');
});
