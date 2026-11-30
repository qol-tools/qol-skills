import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { KIND_AGENTS, LANE_AGENTS, LENSES, LENS_NAMES, agentOf, lensLabel } from "../src/lenses.mjs";
import { test } from "./engine-helpers.mjs";

const AGENTS_DIR = fileURLToPath(new URL("../agents", import.meta.url));
const EFFORTS = { opus: ["low", "medium", "high", "xhigh"], sonnet: ["low", "medium", "high", "xhigh"] };
const COLORS = ["red", "blue", "green", "yellow", "purple", "orange", "pink", "cyan"];

function frontmatter(name) {
  const text = fs.readFileSync(path.join(AGENTS_DIR, `${name}.md`), "utf8");
  const head = /^---\n([\s\S]*?)\n---\n/.exec(text)[1];
  return Object.fromEntries(head.split("\n").map((line) => [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1).trim()]));
}

test("every lens and lane role has its own agent", () => {
  assert.equal(new Set(LENSES.map((lens) => lens.agent)).size, LENSES.length);
  const named = [...LENSES.map((lens) => lens.agent), ...Object.values(KIND_AGENTS)].sort();
  assert.deepEqual(named, Object.keys(LANE_AGENTS).sort());
  assert.deepEqual(fs.readdirSync(AGENTS_DIR).sort(), named.map((name) => `${name}.md`).sort());
});

test("each agent file runs the planned model, effort and color, reads only, and never haiku, fable or sonnet max", () => {
  for (const [name, want] of Object.entries(LANE_AGENTS)) {
    const got = frontmatter(name);
    assert.deepEqual([got.name, got.tools, got.model, got.effort, got.color], [name, "Read, Glob, Grep", want.model, want.effort, want.color], name);
    assert.ok(EFFORTS[want.model]?.includes(want.effort), `${name} runs ${want.model} at ${want.effort}`);
    assert.ok(COLORS.includes(want.color), `${name} color ${want.color}`);
  }
});

test("a finder job runs as its lens's agent", () => {
  for (const lens of LENSES) assert.equal(agentOf([lens.name]), lens.agent, lens.name);
});

test("a job's description names its lenses", () => {
  const cases = [
    [["security"], "Security lens"],
    [[...LENS_NAMES], "All lenses"],
  ];
  for (const [lenses, label] of cases) assert.equal(lensLabel(lenses), label);
});
