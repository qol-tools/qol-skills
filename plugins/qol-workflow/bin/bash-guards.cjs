#!/usr/bin/env node
'use strict';

const { runGuards } = require('../hooks/_kit/guards.mjs');

const GUARDS = [
    'commit-skill-context',
    'branch-deny-checkout-in-main-clone',
    'branch-deny-pid-branch-name',
    'build-deny-local',
    'worktree-deny-divergent-layout',
    'pr-deny-unconventional-title',
    'pr-watch-context',
    'pr-watch-park-guard',
];

module.exports = { GUARDS };

if (require.main === module) runGuards(GUARDS.map((name) => (payload) => require(`./${name}.cjs`).answer(payload)));
