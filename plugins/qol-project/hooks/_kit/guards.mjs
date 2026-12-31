// @generated hook-kit guards.mjs sha256:fc0c5aace2d12373eecfe14bdf8a070b6b57bb0e266490dca8a1111e378726ea - do not edit; change qol-skills/kit-src/hook-kit, then run its scripts/vendor-hook-kit.mjs
import { readHookInput } from "./input.mjs";

function joined(parts, separator) {
  const said = parts.filter(Boolean);
  return said.length === 0 ? undefined : said.join(separator);
}

export function mergeAnswers(answers) {
  const given = answers.filter(Boolean);
  if (given.length < 2) return given[0] ?? null;
  const outputs = given.map((answer) => answer.hookSpecificOutput ?? {});
  const denied = joined(outputs.map((output) => output.permissionDecision === "deny" && output.permissionDecisionReason), "\n");
  const context = joined(outputs.map((output) => output.additionalContext), "\n\n");
  const message = joined(given.map((answer) => answer.systemMessage), "\n");
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      ...(denied && { permissionDecision: "deny", permissionDecisionReason: denied }),
      ...(context && { additionalContext: context }),
    },
    ...(message && { systemMessage: message }),
  };
}

export function runGuards(guards, payload = readHookInput()) {
  if (payload === null) return;
  const answers = [];
  let failed = false;
  for (const guard of guards) {
    try {
      answers.push(guard(payload));
    } catch (error) {
      failed = true;
      console.error(error);
    }
  }
  const answer = mergeAnswers(answers);
  if (answer !== null) process.stdout.write(`${JSON.stringify(answer)}\n`);
  else if (failed) process.exitCode = 1;
}
