# Claude Code Adapter

Use this when the `qol-code-review` skill runs in Claude Code and the user asks for reviewer agents, a review board, delegated reviewers, parallel reviewers, or one agent per point.

## Contract

- Use Claude Code subagents instead of Codex `multi_agent_v1` tools.
- Prefer real Claude Code agent definitions from plugin `agents/` when present.
- Claude Code subagents are Markdown files with YAML frontmatter and a Markdown system prompt body.
- For read-only reviewers, use read-only tools only.
- If a named reviewer agent file is missing, invoke an available built-in/read-only subagent with the reviewer role expressed in the prompt.
- Do not rely on Codex `.codex/agents/*.toml` files or `multi_agent_v1` tools.

## Agent file shape

```markdown
---
name: correctness-reviewer
description: Reviews patches for regressions, edge cases, idempotency, release semantics, and contract drift.
tools: Read, Glob, Grep, Bash
model: inherit
---

Review code like an owner. Produce findings first with file/line evidence, severity, confidence, impact, and required action.
```

## Plugin-agent constraints

Claude Code plugin subagents can be distributed through a plugin `agents/` directory, but plugin subagents do not support every frontmatter field. Do not depend on plugin-level `hooks`, `mcpServers`, or `permissionMode` for reviewer correctness. If those are required, the agent belongs in `.claude/agents/` or `~/.claude/agents/`.

## Engine lanes

A review of a git change runs through the review engine, and every job it lists is one lane. Each job names its agent, its description, and the model and effort that agent runs.

| Agent | Runs | Model, effort |
|---|---|---|
| `qol-code-review:correctness-reviewer` | correctness lens | opus, high |
| `qol-code-review:security-reviewer` | security lens | opus, high |
| `qol-code-review:concurrency-reviewer` | concurrency lens | opus, high |
| `qol-code-review:errors-reviewer` | errors lens | opus, medium |
| `qol-code-review:data-reviewer` | data lens | opus, medium |
| `qol-code-review:architecture-reviewer` | architecture lens | opus, medium |
| `qol-code-review:contracts-reviewer` | contracts lens | sonnet, high |
| `qol-code-review:release-reviewer` | release lens | sonnet, high |
| `qol-code-review:tests-reviewer` | tests lens | sonnet, high |
| `qol-code-review:performance-reviewer` | performance lens | sonnet, high |
| `qol-code-review:redundancy-reviewer` | redundancy lens | sonnet, high |
| `qol-code-review:context-ledger` | ledger job | sonnet, high |
| `qol-code-review:missed-bug-hunter` | hunt job | opus, high |
| `qol-code-review:review-verifier` | verifier jobs | opus, high |

`src/lenses.mjs` owns this table; the agent files carry it in their frontmatter, and `doctor` and the tests fail when the two differ. `opus` and `sonnet` are aliases, so every lane runs the newest model of that family the installed Claude Code knows; never write a versioned model id here.
No lane runs haiku, fable, sonnet at max, or opus above xhigh.
Each finder job is one lens over the whole reviewable diff, so a stage never lists more than one job per lens.
All lanes start in fresh context with Read, Glob and Grep only. They read a diff that its author controls, so they have no shell and no write tool, and they write nothing: each replies with one JSON object.

1. Run `next <run-dir>` and read `jobs` from its JSON.
2. In one message, call the Agent tool once per job: `subagent_type` set to the job's `agent`, `description` set to the job's `description` (such as `Security lens c01 p2 PR 654`), and `prompt` set to the job's `prompt` exactly as printed. Never split a stage's jobs across messages, so every lane runs at once.
3. For each finished lane, pipe its reply unchanged to `submit <run-dir> <job-id> --agent-id <the agent id the Agent tool returned>`.
4. Run `next <run-dir>` again. A reply that `submit` rejected is a lane to spawn again with the same agent, description and prompt.

When the plugin agents are unavailable, use a built-in read-only subagent such as `Explore`, and never `general-purpose`, whose shell and write tools an attacker-controlled diff could steer. Never fork the session into a lane, because a lane must not see the conversation.

## Sequence

1. Capture the review scope.
2. Select 2-5 independent reviewers from the shared catalog.
3. Invoke the matching Claude Code subagents.
4. Keep reviewers independent and read-only unless edits were explicitly requested.
5. Synthesize in the parent thread using the shared severity rubric.

## Fallback

If Claude Code subagents are unavailable, state that clearly and run a single-thread review. Do not pretend a review board ran.
