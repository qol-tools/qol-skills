import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { agentRecord, saidInContext } from "../context.mjs";

const MARKER = "[some reminder]";
const MB = 1024 * 1024;

const said = (...texts) => ({ type: "attachment", attachment: { type: "hook_additional_context", content: texts } });
const compaction = { type: "user", isCompactSummary: true, message: { role: "user", content: "summary" } };
const plain = { type: "user", message: { role: "user", content: "fix the padding" } };
const filler = (bytes) => ({ type: "user", message: { role: "user", content: "x".repeat(bytes) } });

function project(t) {
  const dir = mkdtempSync(path.join(tmpdir(), "qol-context-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function record(file, entries) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n`);
  return file;
}

function session(t, entries) {
  return { transcript_path: record(path.join(project(t), "s1.jsonl"), entries) };
}

test("a session speaks for its own transcript", (t) => {
  const payload = session(t, [plain]);
  assert.equal(agentRecord(payload), payload.transcript_path);
});

test("a subagent speaks for its own record, also in a deeper folder", (t) => {
  const dir = project(t);
  const transcript_path = path.join(dir, "s1.jsonl");
  const direct = record(path.join(dir, "s1", "subagents", "agent-a1.jsonl"), [plain]);
  const deep = record(path.join(dir, "s1", "subagents", "workflows", "wf", "agent-a2.jsonl"), [plain]);
  assert.equal(agentRecord({ transcript_path, agent_id: "a1" }), direct);
  assert.equal(agentRecord({ transcript_path, agent_id: "a2" }), deep);
  assert.equal(agentRecord({ transcript_path, agent_id: "a3" }), null);
  assert.equal(agentRecord({ transcript_path, agent_id: "../../s1" }), null);
  assert.equal(agentRecord({ agent_id: "a1" }), null);
  assert.equal(agentRecord({}), null);
  assert.equal(agentRecord(undefined), null);
});

test("a reminder is in context only when an attachment text starts with its marker", (t) => {
  assert.equal(saidInContext(session(t, [plain, said(`${MARKER} body`), plain]), MARKER), true);
  assert.equal(saidInContext(session(t, [said("other", `${MARKER} body`)]), MARKER), true);
  assert.equal(saidInContext(session(t, [said(`[autoinject] ${MARKER} quoted`)]), MARKER), false);
  assert.equal(saidInContext(session(t, [plain]), MARKER), false);
  assert.equal(saidInContext(session(t, [said(`${MARKER} body`)]), ["[nothing]", MARKER]), true);
});

test("the marker in a file read, a message or a tool result does not count", (t) => {
  const quoted = [
    { type: "user", message: { role: "user", content: `${MARKER} typed` } },
    { type: "user", message: { role: "user", content: [{ type: "tool_result", content: `${MARKER} read` }] }, toolUseResult: { content: [`${MARKER} read`] } },
    { type: "attachment", attachment: { type: "file", content: [`${MARKER} file`] } },
    { type: "assistant", message: { role: "assistant", content: JSON.stringify(said(`${MARKER} pasted`)) } },
  ];
  assert.equal(saidInContext(session(t, quoted), MARKER), false);
});

test("a compaction forgets what was said before it", (t) => {
  const reminder = said(`${MARKER} body`);
  assert.equal(saidInContext(session(t, [reminder, compaction, plain]), MARKER), false);
  assert.equal(saidInContext(session(t, [reminder, compaction, reminder, plain]), MARKER), true);
});

test("a subagent reads its own record, never its parent's", (t) => {
  const dir = project(t);
  const transcript_path = record(path.join(dir, "s1.jsonl"), [said(`${MARKER} body`)]);
  record(path.join(dir, "s1", "subagents", "agent-a1.jsonl"), [plain]);
  assert.equal(saidInContext({ transcript_path }, MARKER), true);
  assert.equal(saidInContext({ transcript_path, agent_id: "a1" }, MARKER), false);
  assert.equal(saidInContext({ transcript_path, agent_id: "a2" }, MARKER), false);
});

test("lines longer than one read chunk are joined", (t) => {
  const reminder = said(`${MARKER} ${"y".repeat(MB)}`);
  assert.equal(saidInContext(session(t, [plain, reminder, filler(MB)]), MARKER), true);
  assert.equal(saidInContext(session(t, [reminder, filler(3), plain]), MARKER), true);
});

test("a match older than 16 MB is given up on", (t) => {
  const reminder = said(`${MARKER} body`);
  assert.equal(saidInContext(session(t, [reminder, filler(15 * MB)]), MARKER), true);
  assert.equal(saidInContext(session(t, [reminder, filler(17 * MB)]), MARKER), false);
});

test("no record, a missing file and an unreadable path say it is not in context", (t) => {
  assert.equal(saidInContext(undefined, MARKER), false);
  assert.equal(saidInContext({}, MARKER), false);
  assert.equal(saidInContext({ transcript_path: "/nonexistent/s1.jsonl" }, MARKER), false);
  assert.equal(saidInContext({ transcript_path: project(t) }, MARKER), false);
  const file = path.join(project(t), "s1.jsonl");
  writeFileSync(file, "");
  assert.equal(saidInContext({ transcript_path: file }, MARKER), false);
});
