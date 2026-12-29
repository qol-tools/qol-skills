'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { sentenceCase } = require('../bin/name-case.cjs');

const PLUGINS = ['Alt Tab', 'CLI Sessions', 'Explorer', 'Display', 'Voice'];
const CASES = [
    ['Turn Main Light On', 'Turn main light on'],
    ["Set a Light's Color", "Set a light's color"],
    ['Set Double-Click Time', 'Set double-click time'],
    ['Start/Stop Recording', 'Start/stop recording'],
    ['Pair Bluetooth Device', 'Pair Bluetooth device'],
    ['Pair in System Settings', 'Pair in System Settings'],
    ['Copy as PNG', 'Copy as PNG'],
    ['Open Explorer', 'Open Explorer'],
    ['Set Primary Display', 'Set primary display'],
    ['Toggle Voice', 'Toggle voice'],
    ['Alt Tab (Open/Next)', 'Alt Tab (open/next)'],
    ['CLI Sessions: Next Alert', 'CLI Sessions: Next alert'],
    ['Preset 1', 'Preset 1'],
    ['reload', 'Reload'],
    ['macOS keys', 'macOS keys'],
];

test('only the first word and proper names keep a capital', () => {
    for (const [name, wanted] of CASES) assert.equal(sentenceCase(name, PLUGINS), wanted);
});

test('a name in sentence case is left alone', () => {
    for (const [, wanted] of CASES) assert.equal(sentenceCase(wanted, PLUGINS), wanted);
});
