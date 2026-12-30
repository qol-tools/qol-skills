'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { pressFailViolations } = require('../bin/press-fails.cjs');
const { designViolations } = require('../bin/qol-design-guard.cjs');

const KEYS = 'apps/tray/src/hotkeys/listener.rs';
const RUNNER = 'apps/tray/src/plugins/action_executor/execution.rs';
const PLUGIN = 'plugins/fixture/src/app/mod.rs';

const arm = body => `fn run(command: Command) { match command { Command::Mute => { ${body} } Command::Kill => {} } }\n`;

const SILENT = {
    'a key that runs an action itself': [KEYS, 'fn fire() { action_executor::execute_action(&manager, &id, "mute"); }\n'],
    'a key that drops the result': [KEYS, 'fn fire() { let _ = try_execute_action_with_input(&manager, &id, "mute", input); }\n'],
    'a dropped exit status': [RUNNER, 'fn wait() { let _ = child.wait(); }\n'],
    'a logged failure': [PLUGIN, arm('if let Err(error) = mute() { log::warn!("mute failed: {error}"); }')],
    'a logged failure on one line': [PLUGIN, 'fn run(command: Command) { match command { Command::Mute => if let Err(error) = mute() { log::error!("{error}"); }, _ => {} } }\n'],
    'a failure logged in an arm': [PLUGIN, arm('match mute() { Ok(()) => {} Err(error) => log::warn!("{error}"), }')],
    'a failure logged in a block arm': [PLUGIN, arm('match mute() { Ok(()) => {} Err(error) => { log::warn!("{error}"); return; } }')],
    'a failure logged in a helper': [PLUGIN, arm('self.mute();') + 'impl App { fn mute(&self) { if let Err(error) = set() { log::warn!("{error}"); } } }\n'],
    'a failure logged two helpers down': [PLUGIN, arm('mute();') + 'fn mute() { report(set()); }\nfn report(result: Result<()>) { if let Err(error) = result { log::warn!("{error}"); } }\n'],
    'a command with a longer name': [PLUGIN, 'fn run(command: DaemonCommand) { match command { DaemonCommand::Mute(on) => { if let Err(error) = mute(on) { log::warn!("{error}"); } } _ => {} } }\n'],
    'a command read with if let': [PLUGIN, 'fn run(command: Command) { if let Command::Mute(on) = command { if let Err(error) = mute(on) { log::warn!("{error}"); } } }\n'],
    'a command read with matches': [PLUGIN, 'fn run(command: Command) { if matches!(command, Command::Mute) { if let Err(error) = mute() { log::warn!("{error}"); } } }\n'],
    'a failure asked for and dropped': [PLUGIN, arm('if mute().is_err() { reset(); }')],
    'a failure only the trace knows': [PLUGIN, arm('if no_card() { probe!("SOUND", "outcome=failed reason=no_card"); }')],
    'a failure only the trace knows, in a helper': [PLUGIN, arm('without_card(command);') + 'fn without_card(command: Command) { reset(); probe!("SOUND", "event=mute outcome=error"); }\n'],
    'the settings, wherever they open': [PLUGIN, 'fn page() { if let Err(error) = open_plugin_settings_via_tray(ID) { log::warn!("{error}"); } }\n'],
    'the settings through a hook': [PLUGIN, 'fn page(hooks: Hooks) { if let Err(error) = (hooks.open_settings_page)() { log::warn!("{error:#}"); } }\n'],
};

const FINE = {
    'the shared press': [KEYS, 'fn fire() { action_executor::press(&manager, &uid, "mute", input); }\n'],
    'a read exit status': [RUNNER, 'fn wait() { let ended = child.wait(); report_exit(ended); }\n'],
    'a told failure': [PLUGIN, arm('if let Err(error) = mute() { send_failure(&could_not("mute the sound").logged(error)); }')],
    'a told failure in an arm': [PLUGIN, arm('match mute() { Ok(()) => {} Err(error) => send_failure(&could_not("mute the sound").caused_by(&error)), }')],
    'a failure told by a method': [PLUGIN, arm('if let Err(error) = mute() { log::warn!("{error}"); self.tell(&failure); }')],
    'a failure the tray tells': [PLUGIN, arm('if let Err(error) = mute() { log::warn!("{error}"); return ReadResult::Error(error); }')],
    'a failure handed to the caller': [PLUGIN, arm('let area = match area() { Ok(area) => Some(area), Err(error) => { log::warn!("{error}"); None } };')],
    'a failure a window shows': [PLUGIN, arm('if let Err(error) = pair() { log::warn!("{error}"); card.status = text; }')],
    'a stop that failed on the way out': [PLUGIN, 'fn run(command: Command) { match command { Command::Kill => { if let Err(error) = stop() { log::warn!("{error}"); } } _ => {} } }\n'],
    'a state kept for the next start': [PLUGIN, arm('mute(); if let Err(error) = save_state() { log::warn!("{error}"); }')],
    'work nobody pressed': [PLUGIN, 'fn poll() { if let Err(error) = refresh() { log::warn!("{error}"); } }\n'],
    'a failure asked for and told': [PLUGIN, arm('if mute().is_err() { self.fail(id); }')],
    'a window that is already gone': [PLUGIN, arm('if cx.update(|cx| cx.refresh_windows()).is_err() { break; }')],
    'a reader that is already gone': [PLUGIN, arm('if events.send(event).is_err() { return; }')],
    'a told failure that is traced too': [PLUGIN, arm('if no_card() { tell_missing_card("mute the sound"); probe!("SOUND", "outcome=failed reason=no_card"); }')],
    'a helper that only writes the trace': [PLUGIN, arm('let result = mute(); probe_result(&result); self.answer(result);') + 'fn probe_result(result: &Result<()>) { if result.is_err() { probe!("SOUND", "outcome=failed"); } }\n'],
    'work that went well': [PLUGIN, arm('mute(); probe!("SOUND", "outcome=ok");')],
    'test code': [PLUGIN, '#[cfg(test)]\nmod tests { ' + arm('if let Err(error) = mute() { log::warn!("{error}"); }') + ' }\n'],
};

for (const [name, [relative, body]] of Object.entries(SILENT)) {
    test('silent: ' + name, () => {
        const found = pressFailViolations(relative, body);
        assert.strictEqual(found.length, 1, JSON.stringify(found));
        assert.strictEqual(found[0].rule, 'press-fails');
    });
}

for (const [name, [relative, body]] of Object.entries(FINE)) {
    test('fine: ' + name, () => assert.deepStrictEqual(pressFailViolations(relative, body), []));
}

test('the command line, the doctor and other crates answer in their own way', () => {
    const [, body] = SILENT['a logged failure'];
    for (const relative of ['plugins/fixture/src/cli.rs', 'plugins/fixture/src/doctor/mod.rs', 'plugins/keyremap/src/app/mod.rs', 'libs/fixture/src/lib.rs']) {
        assert.deepStrictEqual(pressFailViolations(relative, body), [], relative);
    }
});

test('the guard reports a silent key wherever it stands in the file', () => {
    const [, body] = SILENT['a logged failure'];
    assert.strictEqual(designViolations(PLUGIN, body, '/nowhere').filter(found => found.rule === 'press-fails').length, 1);
});
