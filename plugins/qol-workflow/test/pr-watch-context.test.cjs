'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HOOK = path.join(__dirname, '..', 'bin', 'pr-watch-context.cjs');
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const { trigger, render, reminderText, silenced, pushDir, parkBinary, isSwitchboard, watchedPullRequests } = require('../bin/pr-watch-context.cjs');

const URL = 'https://github.com/o/r/pull/7';

function fakeExec(branch, pr) {
    return (cmd) => {
        if (cmd === 'git') return branch;
        if (cmd === 'gh') return pr ? JSON.stringify(pr) : null;
        return null;
    };
}

const triggers = [
    ['gh pr create', 'gh pr create --title "feat(x): y" --body z', fakeExec(null), { url: null }],
    ['gh pr ready', 'gh pr ready 7', fakeExec(null), { url: null }],
    ['gh pr merge --auto', 'gh pr merge --auto 7', fakeExec(null), { url: null }],
    ['ready on an open pull request', 'gh pr ready 7', fakeExec(null, { url: URL, state: 'OPEN' }), { url: URL }],
    ['gh pr merge 7 --squash --auto', 'gh pr merge 7 --squash --auto', fakeExec(null), { url: null }],
    ['merge --auto on an open pull request', 'gh pr merge 7 --auto', fakeExec(null, { url: URL, state: 'OPEN' }), { url: URL }],
    ['merge --auto on a merged pull request', 'gh pr merge 7 --auto', fakeExec(null, { url: URL, state: 'MERGED' }), null],
    ['merge --auto by url on a closed pull request', `gh pr merge --auto ${URL}`, fakeExec(null, { url: URL, state: 'CLOSED' }), null],
    ['text inside a heredoc', "python3 - <<'EOF'\ns = 'gh pr merge 7 --auto'\nEOF", fakeExec(null), null],
    ['a real command after a heredoc', "cat <<EOF\nx\nEOF\ngh pr create --title \"a: b\"", fakeExec(null), { url: null }],
    ['a command on the heredoc opening line', "cat <<EOF && gh pr create --title \"a: b\"\nx\nEOF", fakeExec(null), { url: null }],
    ['chained after cd', 'cd wt && gh pr create --title "a: b"', fakeExec(null), { url: null }],
    ['push with an open pull request', 'git push --force-with-lease', fakeExec('feat', { url: URL, state: 'OPEN' }), { url: URL }],
    ['push with a merged pull request', 'git push', fakeExec('feat', { url: URL, state: 'MERGED' }), null],
    ['push without a pull request', 'git push -u origin feat', fakeExec('feat', null), null],
    ['push from main', 'git push', fakeExec('main', { url: URL, state: 'OPEN' }), null],
    ['merge without --auto', 'gh pr merge 7 --squash', fakeExec(null), null],
    ['disable auto', 'gh pr merge --disable-auto 7', fakeExec(null), null],
    ['pr view', 'gh pr view 7', fakeExec(null), null],
    ['the watcher itself', 'node /x/bin/pr-watch.cjs 7 --pretty', fakeExec(null), null],
    ['plain git commit', 'git commit -m x', fakeExec(null), null],
];

for (const [name, command, exec, expected] of triggers) {
    test(`trigger: ${name}`, () => {
        assert.deepEqual(trigger(command, '/repo', exec), expected);
    });
}

test('a -R or --repo flag reaches gh pr view', () => {
    const seen = [];
    const exec = (cmd, args) => { seen.push(args); return JSON.stringify({ url: URL, state: 'OPEN' }); };
    assert.deepEqual(trigger('gh pr ready 6 -R o/r', '/x', exec), { url: URL });
    assert.deepEqual(trigger('gh pr merge 6 --repo=o/r --auto --squash', '/x', exec), { url: URL });
    assert.deepEqual(seen, [
        ['pr', 'view', '6', '--repo', 'o/r', '--json', 'url,state'],
        ['pr', 'view', '6', '--repo', 'o/r', '--json', 'url,state'],
    ]);
});

function kittyLs(id, vars) {
    return JSON.stringify([{ tabs: [{ windows: [{ id, user_vars: vars }] }] }]);
}

const switchboardCases = [
    ['the switchboard window', { KITTY_WINDOW_ID: '9' }, kittyLs(9, { qol_session_key: 'switchboard' }), true],
    ['a fork window', { KITTY_WINDOW_ID: '9' }, kittyLs(9, { qol_session_key: 'fix-bug' }), false],
    ['an untagged window', { KITTY_WINDOW_ID: '9' }, kittyLs(9, {}), false],
    ['outside kitty', {}, kittyLs(9, { qol_session_key: 'switchboard' }), false],
    ['kitty remote control failing', { KITTY_WINDOW_ID: '9' }, null, false],
];

for (const [name, env, out, expected] of switchboardCases) {
    test(`isSwitchboard: ${name}`, () => {
        assert.equal(isSwitchboard(env, (cmd) => (cmd === 'kitten' ? out : null)), expected);
    });
}

test('watchedPullRequests lists the pull requests of waiting parks only', () => {
    const rows = [
        `park-2\twaiting\tclaude\t/repo\tnode /p/bin/pr-watch.cjs ${URL} --pretty\t-`,
        'park-1\tdelivered\tclaude\t/repo\tnode /p/bin/pr-watch.cjs https://github.com/o/r/pull/8 --pretty\tv1:kitty:x',
        'park-0\twaiting\tclaude\t/repo\t\t-',
    ].join('\n');
    assert.deepEqual([...watchedPullRequests(() => rows)], [URL]);
    assert.deepEqual([...watchedPullRequests(() => null)], []);
});

test('a quoted pull request, repository or folder is read without its quotes', () => {
    const calls = [];
    const url = 'https://github.com/o/r/pull/6';
    const exec = (cmd, args, cwd) => {
        calls.push([cmd, ...args, cwd]);
        return cmd === 'git' ? 'feat' : JSON.stringify({ url, state: 'OPEN' });
    };
    assert.deepEqual(trigger("gh pr ready '6' -R 'o/r'", '/x', exec), { url });
    assert.deepEqual(trigger(`gh pr merge "${url}" --auto`, '/x', exec), { url });
    assert.deepEqual(trigger("git -C '/my wt' push", '/x', exec), { url });
    assert.deepEqual(calls[0], ['gh', 'pr', 'view', '6', '--repo', 'o/r', '--json', 'url,state', '/x']);
    assert.equal(calls[1][3], url);
    assert.equal(calls[2].at(-1), path.resolve('/my wt'));
});

test('pushDir follows git -C and a leading cd', () => {
    assert.equal(pushDir('git -C /wt push', '/repo'), path.resolve('/wt'));
    assert.equal(pushDir('cd ../wt && git push', '/repo/a'), path.resolve('/repo/wt'));
    assert.equal(pushDir('git push', '/repo'), '/repo');
    assert.equal(pushDir("cd '/my wt' && git push", '/repo'), path.resolve('/my wt'));
    assert.equal(pushDir('git -C "/my wt" push', '/repo'), path.resolve('/my wt'));
    assert.equal(pushDir("cd '/wt' && cd app && git push", '/repo'), path.resolve('/wt/app'));
    assert.equal(pushDir("cd '/wt/a' && git -C ../b push", '/repo'), path.resolve('/wt/b'));
});

test('the reminder is read from the qol-monorepo-rules skill block', () => {
    const text = reminderText(PLUGIN_ROOT);
    assert.match(text, /^\[qol-pr-watch\]/);
    assert.match(text, /<qol-workflow>\/bin\/pr-watch\.cjs <pr-url> --pretty/);
    assert.doesNotMatch(text, /inject:pr-watch/);
});

test('render fills the plugin path and a known URL', () => {
    const text = reminderText(PLUGIN_ROOT);
    assert.match(render(text, '/plug', URL), /node \/plug\/bin\/pr-watch\.cjs https:\/\/github\.com\/o\/r\/pull\/7 --pretty/);
    assert.match(render(text, '/plug', null), /node \/plug\/bin\/pr-watch\.cjs <pr-url> --pretty/);
});

test('parkBinary prefers the installed plugin binary and falls back to the bare name', () => {
    assert.equal(parkBinary({ XDG_CONFIG_HOME: '/c' }, '/h', () => true).replace(/\.exe$/, ''), path.join('/c', 'qol-tray', 'plugins', 'qol-cli-sessions', 'qol-cli-sessions'));
    assert.equal(parkBinary({}, '/h', () => false), 'qol-cli-sessions');
});

test('render fills the park binary', () => {
    assert.match(render(reminderText(PLUGIN_ROOT), '/plug', URL, '/bin/qcs'), /`\/bin\/qcs park -- node \/plug\/bin\/pr-watch\.cjs/);
});

test('the reader flag silences the reminder', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-watch-flag-'));
    assert.equal(silenced({}, home), false);
    fs.mkdirSync(path.join(home, '.claude'));
    fs.writeFileSync(path.join(home, '.claude', '.qol-pr-watch-reminder-off'), '');
    assert.equal(silenced({}, home), true);
});

function runHook(command, env = {}) {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'qol-pr-watch-home-'));
    return spawnSync('node', [HOOK], {
        input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: home }),
        encoding: 'utf8',
        env: { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: '', CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT, KITTY_WINDOW_ID: '', ...env },
    });
}

test('the hook emits PreToolUse additionalContext before gh pr create', () => {
    const result = runHook('gh pr create --title "feat(x): y"');
    assert.equal(result.status, 0);
    const out = JSON.parse(result.stdout);
    assert.equal(out.hookSpecificOutput.hookEventName, 'PreToolUse');
    assert.match(out.hookSpecificOutput.additionalContext, new RegExp(`node ${PLUGIN_ROOT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/bin/pr-watch\\.cjs`));
});

test('the hook stays silent on unrelated commands and bad input', () => {
    assert.equal(runHook('ls').stdout, '');
    const bad = spawnSync('node', [HOOK], { input: 'not json', encoding: 'utf8' });
    assert.equal(bad.status, 0);
    assert.equal(bad.stdout, '');
});

test('the subagent reminder is read from its own skill block', () => {
    const text = reminderText(PLUGIN_ROOT, true);
    assert.match(text, /^\[qol-pr-watch\]/);
    assert.match(text, /run_in_background: true/);
    assert.match(text, /<qol-workflow>\/bin\/pr-watch\.cjs <pr-url> --pretty/);
    assert.doesNotMatch(text, /park --|<qol-cli-sessions>|inject:pr-watch/);
    assert.notEqual(text, reminderText(PLUGIN_ROOT));
});

test('the subagent reminder keeps the exit code handling', () => {
    const text = reminderText(PLUGIN_ROOT, true);
    for (const needle of [/Exit 1\b/, /Exit 7\b/, /Exit 6\b/, /Exit 0\b/, /--until-ready/, /gh pr merge --auto/, /one-line report/]) assert.match(text, needle);
});

test('a missing subagent block is silent', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-watch-root-'));
    fs.mkdirSync(path.join(root, 'skills', 'qol-monorepo-rules'), { recursive: true });
    fs.writeFileSync(path.join(root, 'skills', 'qol-monorepo-rules', 'SKILL.md'), '<!-- inject:pr-watch:start -->\nx\n<!-- inject:pr-watch:end -->');
    assert.equal(reminderText(root, false), 'x');
    assert.equal(reminderText(root, true), '');
});

function runSubagentHook(command, env = {}, payload = {}) {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'qol-pr-watch-sub-'));
    return spawnSync('node', [HOOK], {
        input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: home, agent_id: 'a1b2c3', agent_type: 'project-fork', ...payload }),
        encoding: 'utf8',
        env: { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: '', CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT, KITTY_WINDOW_ID: '', ...env },
    });
}

test('the hook injects the background-watcher text into a subagent', () => {
    const result = runSubagentHook('gh pr create --title "feat(x): y"');
    assert.equal(result.status, 0);
    const text = JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
    assert.match(text, /run_in_background: true/);
    assert.match(text, new RegExp(`node ${PLUGIN_ROOT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/bin/pr-watch\\.cjs`));
    assert.doesNotMatch(text, /park --/);
});

test('the hook still injects the park text without agent_id', () => {
    const text = JSON.parse(runHook('gh pr create --title "feat(x): y"').stdout).hookSpecificOutput.additionalContext;
    assert.match(text, /park -- node/);
});

test('the switchboard exemption does not cover a subagent', { skip: process.platform === 'win32' }, () => {
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'qol-kitten-'));
    const kitten = path.join(bin, 'kitten');
    fs.writeFileSync(kitten, `#!/bin/sh\necho '${kittyLs(9, { qol_session_key: 'switchboard' })}'\n`, { mode: 0o755 });
    const env = { KITTY_WINDOW_ID: '9', PATH: `${bin}:${process.env.PATH}` };
    assert.equal(runHook('gh pr create --title "feat(x): y"', env).stdout, '');
    assert.match(runSubagentHook('gh pr create --title "feat(x): y"', env).stdout, /run_in_background: true/);
});

test('the reader flag silences the subagent reminder too', () => {
    const config = fs.mkdtempSync(path.join(os.tmpdir(), 'qol-pr-watch-flag-sub-'));
    fs.writeFileSync(path.join(config, '.qol-pr-watch-reminder-off'), '');
    assert.equal(runSubagentHook('gh pr create --title "a: b"', { CLAUDE_CONFIG_DIR: config }).stdout, '');
});

test('the subagent reminder stays silent on unrelated commands', () => {
    assert.equal(runSubagentHook('ls').stdout, '');
});

const attachment = (...texts) => ({ type: 'attachment', attachment: { type: 'hook_additional_context', content: texts } });
const compaction = { type: 'user', isCompactSummary: true, message: { role: 'user', content: 'summary' } };
const plain = { type: 'user', message: { role: 'user', content: 'open it' } };

function records(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-watch-said-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return (name, entries) => {
        const file = path.join(dir, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, entries.map((entry) => JSON.stringify(entry)).join('\n'));
        return file;
    };
}

function said(payload, env = {}) {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'qol-pr-watch-said-'));
    const result = spawnSync('node', [HOOK], {
        input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'gh pr create --title "a: b"' }, cwd: home, ...payload }),
        encoding: 'utf8',
        env: { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: '', CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT, KITTY_WINDOW_ID: '', ...env },
    });
    fs.rmSync(home, { recursive: true, force: true });
    assert.equal(result.status, 0);
    return result.stdout ? JSON.parse(result.stdout).hookSpecificOutput.additionalContext : '';
}

const forms = [
    ['session', {}, /park -- node/],
    ['subagent', { agent_id: 'a1b2c3' }, /^\[qol-pr-watch\] [^`]*`node /],
];

for (const [name, agent, command] of forms) {
    test(`the full text is said once per context for a ${name}, then one short line`, (t) => {
        const write = records(t);
        const sub = agent.agent_id;
        const payload = (file, entries) => {
            const transcript_path = write(path.join(file, 's1.jsonl'), sub ? [plain] : entries);
            if (sub) write(path.join(file, 's1', 'subagents', `agent-${sub}.jsonl`), entries);
            return { ...agent, transcript_path };
        };

        const full = said(payload('first', [plain]));
        assert.match(full, /Exit 1\b/);

        const short = said(payload('second', [attachment(full), plain]));
        assert.doesNotMatch(short, /Exit 1\b|\n/);
        assert.match(short, /^\[qol-pr-watch\] /);
        assert.match(short, command);
        assert.ok(short.includes(`${PLUGIN_ROOT}/bin/pr-watch.cjs <pr-url> --pretty`));
        assert.ok(short.length < 250);

        assert.equal(said(payload('after-short', [attachment(full), attachment(short)])), short);
        assert.equal(said(payload('only-short', [attachment(short)])), full);
        assert.equal(said(payload('compacted', [attachment(full), compaction, plain])), full);
        const quoted = { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: full }] } };
        assert.equal(said(payload('quoted', [quoted])), full);
        assert.equal(said({ ...agent }), full);
    });
}

const SKIP_WIN = process.platform === 'win32' && 'the stand-in gh is a shell script';

test('the short line carries the pull request the command is about', { skip: SKIP_WIN }, (t) => {
    const write = records(t);
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'qol-gh-'));
    t.after(() => fs.rmSync(bin, { recursive: true, force: true }));
    fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\necho '${JSON.stringify({ url: URL, state: 'OPEN' })}'\n`, { mode: 0o755 });
    const env = { PATH: `${bin}:${process.env.PATH}` };
    const command = { tool_input: { command: 'gh pr ready 7' } };
    const full = said({ ...command, transcript_path: write('first.jsonl', [plain]) }, env);
    const short = said({ ...command, transcript_path: write('second.jsonl', [attachment(full)]) }, env);
    assert.ok(short.includes(`pr-watch.cjs ${URL} --pretty`));
});

test('a subagent does not count the parent record', (t) => {
    const write = records(t);
    const full = said({ agent_id: 'a1' });
    const transcript_path = write('s1.jsonl', [attachment(full)]);
    write(path.join('s1', 'subagents', 'agent-a1.jsonl'), [plain]);
    assert.equal(said({ agent_id: 'a1', transcript_path }), full);
});
