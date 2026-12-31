# Delivery guards: how they work and what they miss

The rules live in `qol-workflow:qol-monorepo-rules`. This file describes the hooks
and the watcher that hold those rules, for a session that changes one of them.
The code is the owner of every detail below: `bin/pr-watch.cjs` (`--help` lists
its flags and exit codes), `bin/pr-watch-context.cjs`, `bin/pr-watch-park-guard.cjs`,
`bin/build-deny-local.cjs` and `hooks/hooks.json` in the qol-workflow plugin.

A Bash call starts one process of this plugin, `bin/bash-guards.cjs`, which runs
every guard its `GUARDS` list names and joins their denials and reminders into
one answer. A new Bash guard exports `answer(payload)`, which returns the hook
output or null, and joins that list instead of `hooks.json`: every hook there
costs a process on every Bash call of every agent.

## The watcher

The watcher polls GitHub inside its own process, so no turn is spent until
there is an outcome. Parking puts it under a detached CLI Sessions process instead of
the harness. The terminal waits open unless parking is on for the session, which
closes it for the wait and resumes it in a new tab afterwards. `qols park` toggles
it for the current terminal, and `session_fork` with `park: true` or
`qols fork --park` starts a fork with it on: `qol sessions parked`
lists parked sessions, and `qol sessions unpark <id>` stops the wait and
resumes the conversation early.

It exits once. Exit 1 covers a failed check or status on the head commit, a merge
conflict, a merge queue removal, or the pull request closed; a failed
`merge queue` status ends the watch the moment the queue run posts it, even while
GitHub still holds the failed entry, and one left by an earlier attempt is
ignored once the pull request is queued again. Exit 5 is still pending after the
`--timeout`. Exit 6 is checks green on a draft, or on a ready pull request with
auto-merge not armed. Exit 7 is a qol-code-review or queue-fix comment posted
after the watcher started that needs you: findings "left for you", a fix commit
the bot pushed to the branch, or a failed review or fix. A pass keeps it
watching; the latest comment supersedes earlier ones.

On a green draft, `live_test` carries the title of the newest completed
`live test` check run: `not needed` (No live test needed), `needed` (Live test
needed), or null when the pull request has no such check, which means design
work waiting for the user. The check always succeeds, so it never holds the
queue; `.github/scripts/live_test.py` in qol-monorepo posts it from
`.github/live-test-paths`. With `--until-ready` a green draft keeps it watching
until it is marked ready.

A push to the branch while it runs is followed, because it always reads the
latest head commit. Checks of an older run of a workflow are ignored once a
newer run of it reports, and a failure seen in the first settle window ends the
watch only if it still holds then, because a rerun takes that long to replace
the checks it supersedes.

An exit 1 for a failed check carries the last lines of the failed steps. While
the rest of the run still runs GitHub serves no run log, so the watcher reads
the failed job's own log, up to its last error line.
Incident (2026-11-29): the watcher of qol-tools/qol#645 exited without the
compile error, its fork waited for the run with `gh run watch`, and the pull
request sat unwatched meanwhile.

## The reminder: `pr-watch-context.cjs`

A PreToolUse hook injects the `inject:pr-watch` block of the skill (the
`inject:pr-watch-subagent` block when the payload has `agent_id`), with the
absolute path filled in, before `gh pr create`, `gh pr ready`,
`gh pr merge --auto`, and a `git push` to a branch with an open pull request.
The whole block is injected once per agent context and again after a compaction;
a later trigger injects one line, `[qol-pr-watch]` with the filled-in watcher
command.
`~/.claude/.qol-pr-watch-reminder-off` silences it. Residual: the hook cannot
see a pull request opened from the web UI or through an API call.

## The park guard: `pr-watch-park-guard.cjs`

On PreToolUse it denies a watcher run that is not wrapped in
`qol-cli-sessions park --`, and it denies every other tool call while the latest
successful `gh pr create`, `gh pr ready` or `gh pr merge --auto` in the
transcript has no park after it, so a failed check or review always reaches the
agent that opened the pull request at once.
Incident (2026-10-22): the claude review of qol-tools/qol#286 failed while its
session kept building two more pull requests with no watcher, and the user saw
the failure first.
The filter lets through the park itself, `gh pr merge --disable-auto`, and the
`gh pr merge --auto` or `gh pr ready` that follows a create; opening another
pull request waits for the park. A failed park attempt releases it, so a broken
park cannot trap the session. A park spelled through shell variables is not
recognized.
It also lets through a read-only lookup, such as finding the address the deny
asks for: a Bash command in which every part is `gh pr view`, `gh pr list`,
`gh pr status`, `gh pr checks` without `--watch`, a `cd`, a plain filter behind
a pipe, or `pr-watch.cjs --help`. A command that also does anything else, or
writes a file, is judged like any other.
Calls sent in one message are checked before the watcher's own result is in the
transcript, so when the park passes PreToolUse the guard writes a marker file
with the time for the session, and every pull request whose transcript line is
older counts as watched. A pull request opened after the marker needs its own
watcher. Stop does not read the marker, so a watcher that failed to start is
still caught there. An arming that a waiting park already watches, or whose pull request
is closed, is looked up once and remembered as a marker file in the system temp
folder, so the filter calls `gh` once per arming, not once per tool call.
The Bash runner names the guard, and `hooks.json` lists it in a `^(?![Bb]ash$)`
group for every other tool, so it runs once per call (Claude Code also tests a tool's
legacy names, and `bash` is Bash's). Residual: a push to an open pull request is
held only at Stop, because telling it apart needs a network call; a tool call
sent in the same message as the arm command runs before the arm's result lands;
a pull request opened by a call sent after the park in the same message can be
older than the marker, and then only Stop holds it;
a park covers every arming before it, so arming two existing pull requests back
to back and parking one leaves the other unwatched; and like the Stop check it
reads only Claude Code's JSONL transcript.

On Stop it reads the session transcript and blocks ending the turn while the
latest successful `gh pr create`, `gh pr ready`, `gh pr merge --auto`, or push
to a branch with an open pull request has no successful park after it;
`gh pr merge --disable-auto` (the testing or holding exception) releases it. It
blocks once per stop, so a park that keeps failing cannot trap the session. It
never blocks the switchboard session (the kitty window tagged
`qol_session_key=switchboard`, with no `agent_id` in the hook payload), which
park refuses, and it skips a pull request a waiting park in
`qol-cli-sessions parked` already watches, since that watcher follows every
push; the PreToolUse reminder stays silent in both cases. Residual: a harness
whose transcript it cannot read (anything but Claude Code's JSONL) is not held
at Stop.

### Code Mode

In a Code Mode session the only tools are `REPL`, which runs a script, and
`Poll`. The guard runs twice for a script: on the `REPL` call, with the code in
`tool_input.code`, and on each Bash call the script makes, with that command in
`tool_input.command`, often behind `cd '<folder>' &&`. The transcript holds
those inner Bash calls, so a park run from a script releases the session like
any other park.
While a pull request has no watcher, a script goes through only when it is one
call with every value written out, as a `$` template, `$('...')` or
`tools.Bash({...})`, and its command is only the park or
`gh pr merge --disable-auto` (for a subagent, the background watcher in place of
the park). `bin/code-mode-script.cjs` reads the script; anything it does not
recognize stays denied, and the deny shows a script that passes.
Incident (2026-12-28): a Code Mode session marked qol-tools/qol#771 ready, and
the guard then denied every `REPL` and `Poll` call, the park it asked for
included, so the session could not get out.
Residual: arming with `gh pr merge --auto` from a script waits for the park, and
`Poll` waits for it too.

### Subagents

For a call with `agent_id` (a subagent, such as a switchboard fork) the guard
holds the same line with a background watcher in place of the park. Hooks fire
on a subagent's tool calls, and a subagent runs in the switchboard's process, so
the switchboard exemption never applies to it. PreToolUse denies a watcher run
that is wrapped in `qol-cli-sessions park --` or lacks
`tool_input.run_in_background: true`, and the deny names the exact bare command.
An arming counts as watched once a later successful Bash call with
`run_in_background: true` runs `pr-watch.cjs`, or the marker for that agent is
newer than the arming; `gh pr merge --disable-auto`
releases it and a failed watcher start releases it like a failed park. The
subagent's own transcript is
`<parent transcript folder>/<parent session id>/subagents/agent-<agent_id>.jsonl`
(searched recursively under `subagents/` for nested agents), because the
PreToolUse payload's `transcript_path` is the parent's. `SubagentStop` mirrors
Stop on `agent_transcript_path` and blocks once, naming the pull request and the
background command. It does not hold a push made while a watcher started before
it still runs, since that watcher follows every push: the watcher must name the
pull request by its URL, and its background task must have no exit notification
and no `TaskStop` in the transcript.
Incident (2026-11-29): a fork pushed a second commit to qol-tools/qol#645 while
its watcher ran, was held at `SubagentStop`, stopped the watcher, started
another and sent its report a second time.
Residual: a subagent whose transcript the guard cannot find is not held, and a
background watcher started after the arming counts as started without checking
that it still runs.

## The local build guard: `build-deny-local.cjs`

Before a Bash call it denies the cargo and qol compile verbs the file lists
(short forms too), and `qol env up --dev-worktree`, when the cwd, a `cd` or
`--manifest-path` target (relative, `~/` and `$HOME` paths resolved) or an
absolute path in the command is in qol-monorepo or its worktrees. It knows the
repo by its folder name or by a `.github/live-test-paths` file in a folder
above, so a clone with another name, such as `~/git/private/qol` on the Mac, and
the agent worktrees inside it are covered too. It looks past environment
assignments and wrappers such as `nice` and `timeout`, and ignores text inside
quotes, comments and heredoc bodies. A command ending in
` # user approved local build` passes.
Incident (2026-11-01): agents compiled the workspace locally for every check
while the user worked on the same PC, and the user asked that CI do it.
Incident (2026-11-25): on the Mac the clone is named `qol`, the guard never
fired, and agent worktrees filled the disk with build files.
Residual: a compile started by a script, a Makefile, `qac gate` judges or an
editor is not seen, and nothing stops an agent writing the approval comment
without an approval.
