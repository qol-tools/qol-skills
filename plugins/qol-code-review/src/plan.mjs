import { HIGH_SIGNALS } from "./classify.mjs";
import { LENS_NAMES, requiredLenses, routedLenses } from "./lenses.mjs";

export const MAX_CHANGED = 8000;
export const QUICK_LINES = 30;
export const LEVEL_NAMES = ["quick", "standard", "deep", "max"];
export const LEVELS = {
  quick: { lenses: "core", ledger: false, hunt: false, context: false, verifiers: 5 },
  standard: { lenses: "core", ledger: false, hunt: false, context: false, verifiers: 10 },
  deep: { lenses: "routed", ledger: true, hunt: false, context: true, verifiers: 15 },
  max: { lenses: "all", ledger: true, hunt: true, context: true, verifiers: 20 },
};

const HIGH = new Set(HIGH_SIGNALS);
const byPath = (left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
const changedOf = (file) => file.added + file.removed;

export function reviewableChanged(files) {
  return files.filter((file) => !file.excluded).reduce((sum, file) => sum + changedOf(file), 0);
}

export function suggestLevel(files) {
  const reviewable = files.filter((file) => !file.excluded);
  const changed = reviewableChanged(files);
  if (reviewable.length === 0) {
    return { level: "quick", trivial: true, reasons: ["only generated, vendored, lockfile or binary files changed"] };
  }
  const high = reviewable.filter((file) => file.tier === "high");
  const plain = (file) => ["docs", "asset"].includes(file.kind) || (file.status === "R" && changedOf(file) === 0 && !file.signals.includes("mode-change"));
  if (high.length === 0 && reviewable.every(plain)) {
    return { level: "quick", trivial: true, reasons: ["only docs, assets or pure renames changed"] };
  }
  if (high.length === 0) {
    if (changed <= QUICK_LINES) return { level: "quick", trivial: false, reasons: [`${changed} changed lines and no high-risk file`] };
    return { level: "standard", trivial: false, reasons: [`no high-risk file across ${changed} changed lines`] };
  }
  const named = high.slice(0, 6).map((file) => `${file.path} (${file.signals.filter((signal) => HIGH.has(signal)).join(", ")})`);
  const reasons = [`high-risk files: ${named.join("; ")}${high.length > 6 ? `; and ${high.length - 6} more` : ""}`];
  const loosened = high.filter((file) => file.signals.includes("security-path") && file.signals.includes("removed-validation"));
  if (loosened.length > 0) reasons.push(`validation removed from security-sensitive code: ${loosened.map((file) => file.path).join(", ")}`);
  const categories = new Set(high.flatMap((file) => file.signals.filter((signal) => HIGH.has(signal))));
  if (categories.size >= 3) reasons.push(`${categories.size} distinct high-risk categories: ${[...categories].sort().join(", ")}`);
  return { level: "deep", trivial: false, reasons };
}

export function wholeDiff(files) {
  const reviewable = files.filter((file) => !file.excluded).sort(byPath);
  return {
    changed: reviewable.reduce((sum, file) => sum + changedOf(file), 0),
    files: reviewable.map((file) => ({ path: file.path, changed: changedOf(file) })),
  };
}

function fileOrder(diff) {
  const paths = diff.files.map((file) => file.path);
  if (paths.length === 0) return paths;
  const central = [...diff.files].sort((left, right) => right.changed - left.changed || byPath(left, right))[0].path;
  return [central, ...paths.filter((path) => path !== central)];
}

function lensesFor(diff, config, filesByPath) {
  if (config.lenses === "all") return [...LENS_NAMES];
  const signals = diff.files.flatMap((file) => filesByPath.get(file.path)?.signals ?? []);
  return config.lenses === "core" ? requiredLenses(signals) : routedLenses(signals);
}

export function buildPlan({ diff, files, level, solo = false }) {
  const config = LEVELS[level];
  const filesByPath = new Map(files.map((file) => [file.path, file]));
  const lenses = lensesFor(diff, config, filesByPath);
  const finder = (id, jobLenses) => ({ id, kind: "finder", lenses: jobLenses, file_order: fileOrder(diff) });
  const jobs = solo ? [finder("all", lenses)] : lenses.map((lens) => finder(lens, [lens]));
  const highFiles = files.filter((file) => !file.excluded && file.tier === "high").map((file) => file.path);
  const ledger = config.ledger ? (highFiles.length > 0 ? { id: "ledger", kind: "ledger", items: highFiles } : null) : null;
  return {
    level,
    solo,
    lenses,
    jobs,
    ledger,
    ledger_skipped: config.ledger && !ledger ? "no high-risk file to build a ledger for" : null,
    hunt: config.hunt ? { id: "hunt", kind: "hunt" } : null,
    context: config.context,
    verify: solo ? "self" : "agent",
    verifier_cap: config.verifiers,
  };
}
