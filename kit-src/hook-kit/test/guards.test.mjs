import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { mergeAnswers } from "../guards.mjs";

const KIT = fileURLToPath(new URL("../guards.mjs", import.meta.url));
const deny = (reason) => ({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } });
const context = (text) => ({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: text } });

function run(guards, input = '{"tool_name":"Bash"}') {
  const program = `import { runGuards } from ${JSON.stringify(KIT)}; runGuards([${guards.join(",")}]);`;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", program], { input, encoding: "utf8" });
  return { status: result.status, stderr: result.stderr, answer: result.stdout === "" ? null : JSON.parse(result.stdout) };
}

test("no answer stays silent and one answer passes through as given", () => {
  const block = { decision: "block", reason: "not yet" };
  assert.equal(mergeAnswers([null, undefined]), null);
  assert.equal(mergeAnswers([null, block]), block);
});

test("every denial, context and message reaches the one answer", () => {
  const merged = mergeAnswers([context("rule one"), deny("no\n[a] do x"), null, { ...deny("nor this\n[b] do y"), systemMessage: "b: nor this" }, context("rule two")]);
  assert.deepEqual(merged, {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: "no\n[a] do x\nnor this\n[b] do y",
      additionalContext: "rule one\n\nrule two",
    },
    systemMessage: "b: nor this",
  });
});

test("contexts alone never become a denial", () => {
  assert.deepEqual(mergeAnswers([context("one"), context("two")]), context("one\n\ntwo"));
});

test("a guard that throws does not silence the others", () => {
  const thrower = '() => { throw new Error("broken guard"); }';
  const denied = run([thrower, `() => (${JSON.stringify(deny("no"))})`]);
  assert.deepEqual([denied.status, denied.answer], [0, deny("no")]);
  assert.match(denied.stderr, /broken guard/);
  const alone = run([thrower]);
  assert.deepEqual([alone.status, alone.answer], [1, null]);
});

test("each guard gets the payload, and unreadable input runs none", () => {
  const echo = "(payload) => ({ systemMessage: payload.tool_name })";
  assert.deepEqual(run([echo]).answer, { systemMessage: "Bash" });
  assert.deepEqual(run([echo], "not json"), { status: 0, stderr: "", answer: null });
});
