import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyFile } from "../src/classify.mjs";
import { CORE_LENSES, LENS_NAMES } from "../src/lenses.mjs";
import { LEVELS, buildPlan, reviewableChanged, suggestLevel, wholeDiff } from "../src/plan.mjs";

function hunkOf({ start = 1, add = 0, remove = 0, before = 0 }) {
  const lines = [...Array(before).fill(" context"), ...Array.from({ length: remove }, (_, index) => `-old ${index}`), ...Array.from({ length: add }, (_, index) => `+new ${index}`)];
  return { header: "@@", old_start: start, old_count: before + remove, new_start: start, new_count: before + add, context: "", lines, added: add, removed: remove };
}

function classified(path, hunks, extra = {}) {
  const file = { path, status: "M", old_path: path, hunks, binary: false, mode_change: false, ...extra };
  return { ...file, ...classifyFile(file) };
}

const source = (path, add, remove = 0) => classified(path, [hunkOf({ add, remove })]);

test("suggestLevel routes excluded-only, docs-only and pure renames to the trivial quick path", () => {
  assert.deepEqual(suggestLevel([classified("yarn.lock", [hunkOf({ add: 50 })])]), { level: "quick", trivial: true, reasons: ["only generated, vendored, lockfile or binary files changed"] });
  assert.equal(suggestLevel([classified("docs/a.md", [hunkOf({ add: 200 })]), classified("img/a.png", [hunkOf({ add: 1 })])]).trivial, true);
  const rename = classified("src/b.js", [], { status: "R", old_path: "src/a.js" });
  assert.deepEqual(suggestLevel([rename]).level, "quick");
  assert.equal(suggestLevel([rename]).trivial, true);
});

test("suggestLevel picks quick, standard, deep and max from size and risk", () => {
  assert.deepEqual(suggestLevel([source("src/a.js", 20, 10)]), { level: "quick", trivial: false, reasons: ["30 changed lines and no high-risk file"] });
  assert.equal(suggestLevel([source("src/a.js", 31)]).level, "standard");
  const deep = suggestLevel([source("src/auth/token.js", 5)]);
  assert.equal(deep.level, "deep");
  assert.match(deep.reasons[0], /src\/auth\/token\.js \(security-path\)/);
  const loosened = classified("src/auth/login.js", [{ ...hunkOf({ remove: 1 }), lines: ['-if (!user) throw new Error("x");'] }]);
  const loosening = suggestLevel([loosened]);
  assert.equal(loosening.level, "deep");
  assert.match(loosening.reasons[1], /validation removed from security-sensitive code/);
  const categories = suggestLevel([source("src/auth/a.js", 5), classified("db/migrations/1.sql", [hunkOf({ add: 2 })]), classified(".github/workflows/ci.yml", [hunkOf({ add: 2 })])]);
  assert.equal(categories.level, "deep");
  assert.match(categories.reasons[1], /3 distinct high-risk categories: ci-config, migration, security-path/);
});

test("reviewableChanged ignores excluded files", () => {
  assert.equal(reviewableChanged([source("src/a.js", 10, 5), classified("yarn.lock", [hunkOf({ add: 900 })])]), 15);
});

test("wholeDiff is one unit of every reviewable file, hunks whole, in path order", () => {
  const files = [source("src/b.js", 100), source("src/a.js", 900), classified("yarn.lock", [hunkOf({ add: 5 })]), classified("src/c.js", [], { status: "R", old_path: "src/z.js" })];
  assert.deepEqual(wholeDiff(files), {
    changed: 1000,
    files: [
      { path: "src/a.js", changed: 900 },
      { path: "src/b.js", changed: 100 },
      { path: "src/c.js", changed: 0 },
    ],
  });
});

test("every level plans exactly one finder job per lens over the whole diff", () => {
  const wide = Array.from({ length: 12 }, (_, index) => source(`src/auth/f${index}.js`, 600));
  const cases = [
    ["quick", [source("src/a.js", 10)], CORE_LENSES],
    ["standard", [source("src/a.js", 50)], CORE_LENSES],
    ["deep", wide, ["correctness", "security", "contracts", "tests"]],
    ["max", wide, LENS_NAMES],
  ];
  for (const [level, files, lenses] of cases) {
    const plan = buildPlan({ diff: wholeDiff(files), files, level });
    assert.deepEqual(plan.jobs.map((job) => [job.id, job.lenses]), lenses.map((lens) => [lens, [lens]]), level);
    assert.deepEqual(plan.lenses, lenses, level);
    assert.equal(plan.verifier_cap, LEVELS[level].verifiers, level);
  }
});

test("a standard plan verifies by agent and runs no ledger or hunt", () => {
  const files = [source("src/a.js", 50)];
  const plan = buildPlan({ diff: wholeDiff(files), files, level: "standard" });
  assert.deepEqual({ solo: plan.solo, verify: plan.verify, verifier_cap: plan.verifier_cap, ledger: plan.ledger, ledger_skipped: plan.ledger_skipped, hunt: plan.hunt, context: plan.context }, {
    solo: false, verify: "agent", verifier_cap: 10, ledger: null, ledger_skipped: null, hunt: null, context: false,
  });
});

test("a solo plan runs every lens in one job and verifies itself", () => {
  const files = [source("src/auth/a.js", 20)];
  const plan = buildPlan({ diff: wholeDiff(files), files, level: "max", solo: true });
  assert.deepEqual(plan.jobs.map((job) => [job.id, job.lenses]), [["all", LENS_NAMES]]);
  assert.deepEqual({ solo: plan.solo, verify: plan.verify, hunt: plan.hunt }, { solo: true, verify: "self", hunt: { id: "hunt", kind: "hunt" } });
});

test("deep routes lenses by signals and builds a ledger only for high-risk files", () => {
  const plain = [source("src/a.js", 40)];
  const quiet = buildPlan({ diff: wholeDiff(plain), files: plain, level: "deep" });
  assert.deepEqual(quiet.lenses, CORE_LENSES);
  assert.equal(quiet.ledger, null);
  assert.equal(quiet.ledger_skipped, "no high-risk file to build a ledger for");
  const locks = classified("src/pool.js", [{ ...hunkOf({ add: 1 }), lines: ["+const lock = new Mutex();"] }]);
  const routed = buildPlan({ diff: wholeDiff([locks]), files: [locks], level: "deep" });
  assert.deepEqual(routed.lenses, ["correctness", "concurrency", "security", "contracts", "tests"]);
  assert.deepEqual(routed.ledger, { id: "ledger", kind: "ledger", items: ["src/pool.js"] });
  assert.equal(routed.ledger_skipped, null);
  assert.equal(routed.jobs.length, 5);
});

test("a finder reads the central file first", () => {
  const files = [source("src/a.js", 10), source("src/b.js", 90), source("src/c.js", 20), source("src/d.js", 30)];
  const plan = buildPlan({ diff: wholeDiff(files), files, level: "deep" });
  for (const job of plan.jobs) assert.deepEqual(job.file_order, ["src/b.js", "src/a.js", "src/c.js", "src/d.js"]);
});

test("a refactor adds the redundancy lens even at the standard level", () => {
  const moved = classified("src/b.js", [hunkOf({ add: 30, remove: 30 })]);
  assert.ok(moved.signals.includes("refactor"));
  const plan = buildPlan({ diff: wholeDiff([moved]), files: [moved], level: "standard" });
  assert.deepEqual(plan.lenses, [...CORE_LENSES.slice(0, 1), "security", "contracts", "tests", "redundancy"].sort((left, right) => LENS_NAMES.indexOf(left) - LENS_NAMES.indexOf(right)));
  assert.equal(buildPlan({ diff: wholeDiff([source("src/a.js", 40)]), files: [source("src/a.js", 40)], level: "standard" }).lenses.includes("redundancy"), false);
});
