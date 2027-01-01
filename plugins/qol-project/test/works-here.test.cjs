'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { refusals } = require('../bin/works-here.cjs');

const MAC = 'plugins/demo/src/platform/macos.rs';

function judged(sources, listed = ['linux', 'macos', 'windows']) {
    return refusals({ files: Object.keys(sources), read: file => sources[file], listed });
}

function raw(source, file = MAC) {
    return judged({ [file]: source }).raw.map(entry => entry.what);
}

test('a function that can only refuse is found however it refuses', () => {
    for (const body of [
        'bail!("no lamp")',
        'anyhow::bail!("no lamp");',
        'Err(anyhow!("no lamp"))',
        'return Err(Error::Unsupported);',
        'let _ = name;\n    Err("no lamp".into())',
    ]) assert.deepEqual(raw(`fn light() -> Result<()> {\n    ${body}\n}\n`), ['fn light only refuses'], body);
    assert.deepEqual(raw('fn light() -> Result<()> {\n    refuse()\n}\n\nfn refuse() -> Result<()> {\n    bail!("no lamp")\n}\n'), ['fn light only refuses', 'fn refuse only refuses']);
});

test('a function that does something first is no refusal', () => {
    for (const body of [
        'let lamp = find()?;\n    bail!("{lamp} is broken")',
        'if missing() {\n        bail!("no lamp");\n    }\n    Ok(())',
        'Err(find()).or_else(retry)',
        'Ok(())',
    ]) assert.deepEqual(raw(`fn light() -> Result<()> {\n    ${body}\n}\n`), [], body);
});

test('a refusal said through NotHere carries its actions', () => {
    const source = 'const NO_LAMP: NotHere = NotHere::new(&["light", "dim"], "macOS has no lamp");\n\nfn light() -> Result<()> {\n    Err(NO_LAMP.into())\n}\n\nfn dim() -> Result<()> {\n    refuse()\n}\n\nfn refuse() -> Result<()> {\n    Err(NO_LAMP.into())\n}\n';
    const { raw: bare, made } = judged({ [MAC]: source });
    assert.deepEqual(bare, []);
    assert.deepEqual(made, [{ file: MAC, line: 1, systems: ['macos'], actions: ['light', 'dim'] }]);
});

test('a sentence about the whole system belongs in NotHere', () => {
    assert.deepEqual(raw('fn why() -> Option<&str> {\n    Some("macOS has no lamp")\n}\n'), ['"macOS has no lamp"']);
    assert.deepEqual(raw('fn why() -> Option<&str> {\n    Some("macOS {name} is off")\n}\n'), []);
});

test('the default of a trait and a session adapter are no refusals', () => {
    const refusing = 'fn light(&self) -> Result<()> {\n        bail!("no lamp")\n    }';
    assert.deepEqual(raw(`trait Lamp {\n    ${refusing}\n}\n`), []);
    assert.deepEqual(raw(`${refusing}\n`, 'plugins/demo/src/platform/linux/x11.rs'), []);
    assert.deepEqual(raw(`${refusing}\n`, 'plugins/demo/src/doctor/platform/macos.rs'), []);
    assert.deepEqual(raw(`${refusing}\n`, 'plugins/demo/src/lamp.rs'), []);
});

test('a fallback speaks for the listed systems without an adapter', () => {
    const files = { 'plugins/demo/src/platform/linux.rs': 'fn light() {}\n', 'plugins/demo/src/platform/fallback.rs': 'fn light() -> Result<()> {\n    bail!("no lamp")\n}\n' };
    assert.deepEqual(judged(files).raw.map(entry => entry.systems), [['macos', 'windows']]);
    assert.deepEqual(judged(files, ['linux', 'windows']).raw.map(entry => entry.systems), [['windows']]);
    assert.deepEqual(judged(files, ['linux']).raw, []);
});
