// @generated hook-kit context.mjs sha256:39337d28dc31e19dbe140a32eefe7780a013d247a3c7f8deeb805913c856b6c8 - do not edit; change qol-skills/kit-src/hook-kit, then run its scripts/vendor-hook-kit.mjs
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readSync } from "node:fs";
import path from "node:path";

const AGENT_ID = /^[\w-]+$/;
const CHUNK_BYTES = 256 * 1024;
const MAX_BYTES = 16 * 1024 * 1024;
const NEWLINE = 10;
const NEEDLES = ['"isCompactSummary"', '"hook_additional_context"'];

function findFile(dir, name) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  if (entries.some((entry) => entry.isFile() && entry.name === name)) return path.join(dir, name);
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const found = findFile(path.join(dir, entry.name), name);
    if (found) return found;
  }
  return null;
}

export function agentRecord(payload) {
  const parent = payload?.transcript_path;
  if (!parent) return null;
  if (!payload.agent_id) return parent;
  if (!AGENT_ID.test(payload.agent_id)) return null;
  const dir = path.join(path.dirname(parent), path.basename(parent, ".jsonl"), "subagents");
  const name = `agent-${payload.agent_id}.jsonl`;
  const direct = path.join(dir, name);
  return existsSync(direct) ? direct : findFile(dir, name);
}

function verdict(line, markers) {
  if (!NEEDLES.some((needle) => line.includes(needle))) return null;
  let entry;
  try {
    entry = JSON.parse(line.toString("utf8"));
  } catch {
    return null;
  }
  if (entry?.isCompactSummary === true) return false;
  const attachment = entry?.type === "attachment" ? entry.attachment : null;
  if (attachment?.type !== "hook_additional_context") return null;
  const said = [attachment.content]
    .flat()
    .some((text) => typeof text === "string" && markers.some((marker) => text.startsWith(marker)));
  return said ? true : null;
}

function scanBackwards(fd, markers) {
  let position = fstatSync(fd).size;
  const floor = Math.max(0, position - MAX_BYTES);
  const tail = [];
  while (position > floor) {
    const length = Math.min(CHUNK_BYTES, position - floor);
    position -= length;
    const chunk = Buffer.alloc(length);
    readSync(fd, chunk, 0, length, position);
    let end = length;
    for (let at = chunk.lastIndexOf(NEWLINE); at !== -1; at = end > 0 ? chunk.lastIndexOf(NEWLINE, end - 1) : -1) {
      const found = verdict(Buffer.concat([chunk.subarray(at + 1, end), ...tail]), markers);
      if (found !== null) return found;
      tail.length = 0;
      end = at;
    }
    tail.unshift(chunk.subarray(0, end));
  }
  return position === 0 && verdict(Buffer.concat(tail), markers) === true;
}

export function saidInContext(payload, markers) {
  try {
    const record = agentRecord(payload);
    if (!record) return false;
    const fd = openSync(record, "r");
    try {
      return scanBackwards(fd, [markers].flat());
    } finally {
      closeSync(fd);
    }
  } catch {
    return false;
  }
}
