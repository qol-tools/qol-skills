// @generated hook-kit branch-move.mjs sha256:b79fe777c76a862118dc26e31392bc8afe2f0c3a891637bb76628621134d784f - do not edit; change qol-skills/kit-src/hook-kit, then run its scripts/vendor-hook-kit.mjs
import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";

const SHELL = /^(?:\S*\/)?(?:ba|z|da)?sh$/;
const SHELL_SCRIPT_FLAG = /^-[a-zA-Z]*c[a-zA-Z]*$/;
const SHELL_KEYWORDS = new Set(["then", "do", "else", "elif", "if", "while", "until", "!", "{", "time", "builtin", "command"]);
const REDIRECT = /^(?:<<<|<<-|<<|&>>|&>|>>|>&|<&|>\||<>|<|>)/;
const GIT_OPTIONS_WITH_VALUE = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--config-env",
  "--super-prefix",
]);
const KEPT_BRANCHES = new Set(["main", "master"]);
const CREATE_FLAG = {
  checkout: /^(?:--orphan(?:=(.*))?|-[a-zA-Z]*?[bB](.*))$/,
  switch: /^(?:(?:--create|--force-create|--orphan)(?:=(.*))?|-[a-zA-Z]*?[cC](.*))$/,
};
const TRACK_FLAG = /^(?:--track(?:=.*)?|-[a-z]*t)$/;
const DETACH_FLAG = /^(?:--detach|-[a-z]*d[a-z]*)$/;
const RESTORE_FLAG = /^(?:-p|--patch|--ours|--theirs|--pathspec-from-file(?:=.*)?)$/;
const REVISION = /^HEAD$|[~^]|@\{/;
const SHA_LIKE = /^[0-9a-f]{4,40}$/i;
const EXPANSION = /[$`]/;

function lex(src) {
  const steps = [];
  const heredocs = [];
  let at = 0;

  function readHeredocs() {
    for (const doc of heredocs.splice(0)) {
      const lines = [];
      while (at < src.length) {
        let end = src.indexOf("\n", at);
        if (end === -1) end = src.length;
        const line = src.slice(at, end);
        at = end + 1;
        if ((doc.indented ? line.replace(/^\t+/, "") : line) === doc.delimiter) break;
        lines.push(line);
      }
      doc.body = lines.join("\n");
    }
  }

  function subshell() {
    steps.push({ open: true });
    scan(")");
    steps.push({ close: true });
  }

  function backticks() {
    let inner = "";
    while (at < src.length && src[at] !== "`") {
      if (src[at] === "\\" && "`\\$".includes(src[at + 1])) at += 1;
      inner += src[at++];
    }
    at += 1;
    steps.push({ open: true }, ...lex(inner), { close: true });
    return "$()";
  }

  function arithmetic() {
    let depth = 0;
    while (at < src.length) {
      const c = src[at++];
      if (c === "(") depth += 1;
      else if (c === ")" && --depth === 0) return;
    }
  }

  function dollar() {
    at += 1;
    if (src.startsWith("((", at)) {
      arithmetic();
      return "$()";
    }
    if (src[at] !== "(") return "$";
    at += 1;
    subshell();
    return "$()";
  }

  function doubleQuoted() {
    let text = "";
    while (at < src.length && src[at] !== '"') {
      if (src[at] === "\\" && '$`"\\\n'.includes(src[at + 1])) {
        if (src[at + 1] !== "\n") text += src[at + 1];
        at += 2;
      } else if (src[at] === "`") {
        at += 1;
        text += backticks();
      } else if (src[at] === "$") {
        text += dollar();
      } else {
        text += src[at++];
      }
    }
    at += 1;
    return text;
  }

  function scan(closer) {
    let command = { words: [], docs: [] };
    let word = null;
    let redirect = null;

    const append = (text) => {
      word = (word ?? "") + text;
    };
    const endWord = () => {
      if (word === null) return;
      if (redirect === "<<" || redirect === "<<-") {
        const doc = { delimiter: word, indented: redirect === "<<-", body: "" };
        heredocs.push(doc);
        command.docs.push(doc);
      } else if (redirect === "<<<") {
        command.docs.push({ body: word });
      } else if (!redirect) {
        command.words.push(word);
      }
      word = null;
      redirect = null;
    };
    const endCommand = (piped) => {
      endWord();
      redirect = null;
      if (!command.words.length && !command.docs.length) return;
      steps.push({ ...command, piped });
      command = { words: [], docs: [] };
    };

    while (at < src.length) {
      const c = src[at];
      if (c === closer) {
        at += 1;
        break;
      }
      if (c === "\\") {
        if (src[at + 1] !== "\n") append(src[at + 1] ?? "");
        at += 2;
      } else if (c === "'") {
        const end = src.indexOf("'", at + 1);
        const stop = end === -1 ? src.length : end;
        append(src.slice(at + 1, stop));
        at = stop + 1;
      } else if (c === '"') {
        at += 1;
        append(doubleQuoted());
      } else if (c === "`") {
        at += 1;
        append(backticks());
      } else if (c === "$") {
        append(dollar());
      } else if (c === "#" && word === null) {
        const end = src.indexOf("\n", at);
        at = end === -1 ? src.length : end;
      } else if (c === " " || c === "\t" || c === "\r") {
        endWord();
        at += 1;
      } else if (c === "\n") {
        endCommand(false);
        at += 1;
        readHeredocs();
      } else if (c === "<" || c === ">" || (c === "&" && src[at + 1] === ">")) {
        if (/^\d+$/.test(word ?? "")) word = null;
        else endWord();
        redirect = REDIRECT.exec(src.slice(at))[0];
        at += redirect.length;
      } else if (c === "(") {
        at += 1;
        if (redirect) {
          subshell();
          append("$()");
        } else {
          endCommand(false);
          subshell();
        }
      } else if (c === ";" || c === "&" || c === "|" || c === ")") {
        const piped = c === "|" && src[at + 1] !== "|";
        at += c !== ")" && src[at + 1] === c ? 2 : 1;
        if (piped && src[at] === "&") at += 1;
        endCommand(piped);
      } else {
        append(c);
        at += 1;
      }
    }
    endCommand(false);
  }

  scan();
  return steps;
}

function enter(dir, target) {
  if (target === undefined) return homedir();
  if (target === "-" || EXPANSION.test(target)) return null;
  const path = target.replace(/^~(?=\/|$)/, homedir());
  if (isAbsolute(path)) return path;
  return dir ? resolve(dir, path) : null;
}

function gitCall(words, dir) {
  const start = words.findIndex((w) => w === "git" || w.endsWith("/git"));
  if (start === -1) return null;
  let i = start + 1;
  let at = dir;
  const options = [];
  while (i < words.length && words[i].startsWith("-")) {
    const option = words[i];
    if (option === "-C") at = enter(at, words[i + 1] ?? "");
    const gitDir = option === "--git-dir" ? words[i + 1] : option.startsWith("--git-dir=") ? option.slice(10) : null;
    if (gitDir && EXPANSION.test(gitDir)) return null;
    if (gitDir) options.push(`--git-dir=${gitDir}`);
    i += GIT_OPTIONS_WITH_VALUE.has(option) ? 2 : 1;
  }
  const name = words[i];
  if (name !== "checkout" && name !== "switch") return null;
  return { name, args: words.slice(i + 1), dir: at, options };
}

function git(call, ...args) {
  return spawnSync("git", ["-C", call.dir, ...call.options, ...args], { encoding: "utf8", timeout: 3000 });
}

function realPath(path) {
  try {
    return realpathSync.native(path);
  } catch {
    return resolve(path);
  }
}

function mainCloneRoot(call) {
  if (!call.dir) return null;
  const found = git(call, "rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir", "--show-toplevel");
  if (found.status !== 0) return null;
  const [gitDir, commonDir, topLevel] = found.stdout.trim().split("\n");
  const common = realPath(commonDir);
  if (realPath(gitDir) !== common) return null;
  if (common.startsWith(realPath(tmpdir()) + sep)) return null;
  return basename(common) === ".git" ? dirname(common) : topLevel;
}

function hasRef(call, ref) {
  return git(call, "rev-parse", "--verify", "--quiet", ref).status === 0;
}

function isBranch(call, name) {
  if (hasRef(call, `refs/heads/${name}`)) return true;
  return git(call, "for-each-ref", "--count=1", `refs/remotes/*/${name}`).stdout.trim() !== "";
}

function isRestoreOrRevision(call, target) {
  if (hasRef(call, `${target}^{commit}`) || SHA_LIKE.test(target)) return true;
  if (existsSync(resolve(call.dir, target))) return true;
  return git(call, "ls-files", "--error-unmatch", "--", target).status === 0;
}

function withoutRemote(name) {
  const short = name.replace(/^refs\/remotes\//, "");
  return short.slice(short.indexOf("/") + 1);
}

function createdBranch(name, args) {
  for (const [i, arg] of args.entries()) {
    const flag = CREATE_FLAG[name].exec(arg);
    if (flag) return flag[1] || flag[2] || args[i + 1] || null;
  }
  return undefined;
}

function movedTo(call) {
  const end = call.args.indexOf("--");
  if (end !== -1 && end < call.args.length - 1) return null;
  const args = end === -1 ? call.args : call.args.slice(0, end);
  const flags = args.filter((a) => a !== "-" && a.startsWith("-"));
  const operands = args.filter((a) => a === "-" || !a.startsWith("-"));

  const created = createdBranch(call.name, args);
  if (created !== undefined) return { branch: created };
  if (flags.some((f) => RESTORE_FLAG.test(f) || DETACH_FLAG.test(f))) return null;
  const [target] = operands;
  if (target === undefined) return null;
  if (flags.some((f) => TRACK_FLAG.test(f))) return { branch: withoutRemote(target) };
  if (operands.length > 1 || KEPT_BRANCHES.has(target)) return null;
  if (target === "-" || target.startsWith("@{-")) return { branch: null };
  if (REVISION.test(target)) return null;
  if (isBranch(call, target)) return { branch: target };
  if (hasRef(call, `refs/remotes/${target}`)) {
    const branch = withoutRemote(target);
    return KEPT_BRANCHES.has(branch) ? null : { branch };
  }
  return isRestoreOrRevision(call, target) ? null : { branch: target };
}

function gitMove(words, dir) {
  const call = gitCall(words, dir);
  if (!call) return null;
  const root = mainCloneRoot(call);
  if (!root) return null;
  const moved = movedTo(call);
  return moved && { root, call, branch: moved.branch };
}

function shellScripts(words, docs) {
  const shell = words.findIndex((w) => SHELL.test(w));
  if (shell === -1) return [];
  const rest = words.slice(shell + 1);
  const flag = rest.findIndex((w) => SHELL_SCRIPT_FLAG.test(w));
  if (flag === -1) return docs.map((doc) => doc.body);
  const script = rest.slice(flag + 1).find((w) => !w.startsWith("-"));
  return script ? [script] : [];
}

export function findMove(script, cwd) {
  let dir = cwd;
  let piped = [];
  const outer = [];
  for (const step of lex(script)) {
    if (step.open) {
      outer.push(dir);
    } else if (step.close) {
      dir = outer.pop();
    } else {
      const docs = [...piped, ...step.docs];
      piped = step.piped ? docs : [];
      const words = step.words.slice(step.words.findIndex((w) => !SHELL_KEYWORDS.has(w)));
      if (words[0] === "cd") {
        dir = enter(dir, words.slice(1).find((w) => w === "-" || !w.startsWith("-")));
        continue;
      }
      const move = gitMove(words, dir) ?? shellScripts(words, docs).map((s) => findMove(s, dir)).find(Boolean);
      if (move) return move;
    }
  }
  return null;
}

export function worktreeCommand({ root, call, branch }) {
  const known = branch && !EXPANSION.test(branch) ? branch : null;
  const name = known ?? "<branch>";
  const create = known && !isBranch(call, known) ? "-b " : "";
  return `git worktree add ../worktrees/${name}/${basename(root)} ${create}${name}`;
}
