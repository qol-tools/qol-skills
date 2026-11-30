export const LENSES = [
  { name: "correctness", label: "Correctness", reviewer: "correctness-reviewer", agent: "correctness-reviewer", core: true, routes: [] },
  { name: "errors", label: "Errors", reviewer: "correctness-reviewer", agent: "errors-reviewer", core: false, routes: ["error-handling", "removed-validation"] },
  { name: "concurrency", label: "Concurrency", reviewer: "correctness-reviewer", agent: "concurrency-reviewer", core: false, routes: ["concurrency"] },
  { name: "security", label: "Security", reviewer: "security-reviewer", agent: "security-reviewer", core: true, routes: [] },
  { name: "data", label: "Data", reviewer: "correctness-reviewer", agent: "data-reviewer", core: false, routes: ["migration", "serialization"] },
  { name: "contracts", label: "Contracts", reviewer: "ux-api-reviewer", agent: "contracts-reviewer", core: true, routes: [] },
  { name: "release", label: "Release", reviewer: "release-ci-reviewer", agent: "release-reviewer", core: false, routes: ["ci-config", "build-config", "dependency-manifest", "mode-change"] },
  { name: "tests", label: "Tests", reviewer: "tests-qa-reviewer", agent: "tests-reviewer", core: true, routes: [] },
  { name: "performance", label: "Performance", reviewer: "performance-reviewer", agent: "performance-reviewer", core: false, routes: ["perf"] },
  { name: "redundancy", label: "Redundancy", reviewer: "redundancy-reviewer", agent: "redundancy-reviewer", core: false, routes: ["refactor", "new-file"], required: ["refactor"] },
  { name: "architecture", label: "Architecture", reviewer: "architecture-reviewer", agent: "architecture-reviewer", core: false, routes: ["api-change", "api-removal", "refactor", "migration"] },
];

export const PLUGIN = "qol-code-review";

export const LANE_AGENTS = {
  "correctness-reviewer": { model: "opus", effort: "high", color: "red" },
  "security-reviewer": { model: "opus", effort: "high", color: "orange" },
  "concurrency-reviewer": { model: "opus", effort: "high", color: "purple" },
  "errors-reviewer": { model: "opus", effort: "medium", color: "yellow" },
  "data-reviewer": { model: "opus", effort: "medium", color: "cyan" },
  "architecture-reviewer": { model: "opus", effort: "medium", color: "blue" },
  "contracts-reviewer": { model: "sonnet", effort: "high", color: "pink" },
  "release-reviewer": { model: "sonnet", effort: "high", color: "yellow" },
  "tests-reviewer": { model: "sonnet", effort: "high", color: "green" },
  "performance-reviewer": { model: "sonnet", effort: "high", color: "cyan" },
  "redundancy-reviewer": { model: "sonnet", effort: "high", color: "green" },
  "context-ledger": { model: "sonnet", effort: "high", color: "blue" },
  "missed-bug-hunter": { model: "opus", effort: "high", color: "pink" },
  "review-verifier": { model: "opus", effort: "high", color: "purple" },
};

export const KIND_AGENTS = { ledger: "context-ledger", hunt: "missed-bug-hunter", verifier: "review-verifier" };

function lensOf(name) {
  return LENSES.find((lens) => lens.name === name);
}

export function agentOf(lenses) {
  return lensOf(lenses[0])?.agent ?? "correctness-reviewer";
}

export function lensLabel(lenses) {
  if (lenses.length === LENS_NAMES.length) return "All lenses";
  return `${lenses.map((name) => lensOf(name)?.label ?? name).join(" + ")} lens`;
}

export const LENS_NAMES = LENSES.map((lens) => lens.name);
export const CORE_LENSES = LENSES.filter((lens) => lens.core).map((lens) => lens.name);

export function requiredLenses(signals) {
  const present = new Set(signals);
  return LENSES.filter((lens) => lens.core || lens.required?.some((signal) => present.has(signal))).map((lens) => lens.name);
}

export function routedLenses(signals) {
  const present = new Set(signals);
  return LENSES.filter((lens) => lens.core || lens.routes.some((signal) => present.has(signal))).map((lens) => lens.name);
}

export function reviewerOf(lens) {
  return LENSES.find((item) => item.name === lens)?.reviewer ?? "correctness-reviewer";
}
