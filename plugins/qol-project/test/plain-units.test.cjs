'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { OWNER, plainUnitsViolations } = require('../bin/plain-units.cjs');
const { designViolations, newViolations } = require('../bin/qol-design-guard.cjs');

const WINDOW = 'plugins/fixture/src/ui/view.rs';

const source = body => `use gpui::*;\n${body}\n`;
const findings = (body, relative = WINDOW) => plainUnitsViolations(relative, source(body));

const BY_HAND = {
    'short minutes': 'fn age(secs: u64) -> String { format!("{}m", secs / 60) }',
    'spaced minutes': 'fn age(minutes: u64) -> String { format!("{minutes} min") }',
    'an age in one sentence': 'fn age(secs: u64) -> String { format!("{} h ago", secs / HOUR) }',
    'an age around another part': 'fn age(secs: u64) -> String { format!("Synced {} ago", long_age(secs)) }',
    'a time left': 'fn left(secs: u64) -> String { format!("{secs} s left") }',
    'seconds after a name': 'fn age(secs: u64) -> String { format!("{secs}s") }',
    'seconds with a tenth': 'fn age(secs: f64) -> String { format!("{:.1}s", secs) }',
    'a spelled out unit': 'fn age(secs: u64) -> String { plural((secs / 60) as usize, "minute", "minutes") }',
    'a unit beside its division': 'fn age(secs: u64) -> String { let (count, unit) = (secs / 3_600, "hour"); join(count, unit) }',
    'a unit glued on': 'fn age(minutes: u64) -> String { minutes.to_string() + " min ago" }',
    'just now': 'fn age(secs: u64) -> String { if secs < 60 { return "just now".to_string(); } rest(secs) }',
    'kilobytes': 'fn size(bytes: u64) -> String { format!("{} kB", bytes / 1_000) }',
    'binary megabytes': 'fn size(bytes: u64) -> String { format!("{:.1} MiB", bytes as f64 / MIB) }',
    'minutes typed into a sentence': 'const CHECKS: &str = "looks for a newer build every 10 minutes";',
    'hours typed into a sentence': 'const CHECKS: &str = "3 hours after each startup";',
    'a typed size in steps of 1024': 'const HELD: &str = "holds about 160 MiB";',
    'a typed size without its space': 'const HELD: &str = "holds about 160MB";',
    'a list of units': 'const UNITS: [&str; 3] = ["KB", "MB", "GB"];',
};

const FINE = {
    'the shared parts': 'fn told(secs: u64, bytes: u64) -> String { format!("Synced {} · {} left · {}", format_ago(secs), format_duration(secs), format_bytes(bytes)) }',
    'a clock': 'fn at(time: NaiveDateTime) -> String { time.format("%H:%M").to_string() }',
    'a media length': 'fn length(secs: u64) -> String { format!("{}:{:02}", secs / 60, secs % 60) }',
    'a plural name': 'fn names(name: &str) -> String { format!("{name}s and {kind}s") }',
    'a typed time and size in the shared form': 'const CHECKS: &str = "every 10 min, 5 h or 3 days, about 160 MB";',
    'a clock with 24 hours': 'const CLOCK: &str = "use 24-hour time";',
    'a typed setting of another program': 'const LINE: &str = "OnStartupSec=60min";',
    'a typed limit': 'const LONG: &str = "passed the 1 MiB output limit";',
    'another count': 'fn rows(count: usize) -> String { plural(count, "row", "rows") }',
    'a size on screen': 'fn wide(w: u32, h: u32) -> String { format!("{w} × {h}") }',
    'a log line': 'fn tell(ms: u64) { log::info!("took {} s", ms / 1000); }',
    'an error': 'fn wait(secs: u64) -> Result<()> { bail!("no answer after {} seconds", secs) }',
    'an error text in a value': 'fn wait(secs: u64) -> String { format!("the daemon did not answer within {} s", secs) }',
    'a unit that is read': 'fn scale(unit: &str) -> u64 { match unit { "kB" => 1_000, "MB" => 1_000_000, _ => 1 } }',
    'a setting of another program': 'fn line(minutes: u64) -> String { format!("RandomizedDelaySec={}min", minutes) }',
    'test code': '#[cfg(test)]\nmod tests { fn age() -> String { format!("{} min ago", 5) } }',
};

for (const [name, body] of Object.entries(BY_HAND)) {
    test(`by hand: ${name}`, () => {
        const found = findings(body);
        assert.strictEqual(found.length, 1, JSON.stringify(found));
        assert.strictEqual(found[0].rule, 'plain-units');
    });
}

for (const [name, body] of Object.entries(FINE)) {
    test(`fine: ${name}`, () => assert.deepStrictEqual(findings(body), []));
}

test('the owner and the text of a command line stay free', () => {
    for (const place of [OWNER, 'plugins/fixture/src/cli.rs', 'plugins/keyremap/src/ui/view.rs']) {
        assert.deepStrictEqual(findings(BY_HAND['spaced minutes'], place), [], place);
    }
});

test('a long line of open braces is read at once', () => {
    const started = Date.now();
    findings(`fn age() -> String { format!("${'{'.repeat(20000)}") }`);
    assert.ok(Date.now() - started < 1000);
});

test('an edit that leaves an age by hand in the file is denied', () => {
    const existing = source(BY_HAND['spaced minutes']);
    const count = found => found.filter(v => v.rule === 'plain-units').length;
    assert.strictEqual(count(designViolations(WINDOW, existing, '/nowhere')), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, `${existing}fn other() {}\n`, '/nowhere')), 1);
    assert.strictEqual(count(newViolations(WINDOW, existing, source(FINE['the shared parts']), '/nowhere')), 0);
});
