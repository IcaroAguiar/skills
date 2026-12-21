import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { git, reviewable } from "./repo.mjs";

export const UNIT_TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$|_test\.(go|py)$|(^|\/)test_[^/]+\.py$/;
export const E2E_TEST_FILE = /(^|\/)(e2e|qa|flows|playwright|cypress|maestro)\/|\.e2e\./;

const MAX_TEST_SCAN_BYTES = 2 * 1024 * 1024;
const CASE_DECLARATION = /^\s*(?:(?:it|test)(?:\.(?:only|skip|todo|concurrent|sequential|fails|each))?\s*\(|Deno\.test\s*\(|(?:async\s+)?def\s+test_[A-Za-z0-9_]+\s*\(|func\s+Test[A-Za-z0-9_]+\s*\(|#\[test\]|@Test\b|func\s+test[A-Za-z0-9_]+\s*\()/;
const MOCK_DECLARATION = /\b(?:vi|jest)\.(?:mock|doMock|spyOn)\s*\(|\bmock\.module\s*\(|\bsinon\.(?:stub|mock)\s*\(|\bmonkeypatch\.setattr\s*\(|@patch\s*\(|\bunittest\.mock\.patch\s*\(/;
const SKIP_DECLARATION = /\b(?:it|test|describe)\.(?:skip|only|todo)\s*\(|@pytest\.mark\.skip\b|\bt\.Skip(?:Now|f)?\s*\(|\bXCTSkip\b/;
const PARAMETRIZED_TEST = /\b(?:it|test|describe)\.(?:each|for)\s*(?:\(|`)|@pytest\.mark\.parametrize\b|\bpytest\.param\s*\(/;

function fileHasParametrizedTests(root, file) {
  const fullPath = join(root, file);
  if (!existsSync(fullPath)) return false;
  const stat = lstatSync(fullPath);
  if (!stat.isFile() || stat.size > MAX_TEST_SCAN_BYTES) return false;
  return PARAMETRIZED_TEST.test(readFileSync(fullPath, "utf8"));
}

function diffLinesForTestFile(root, base, file, addedEntry, from) {
  if (addedEntry === "all") {
    const fullPath = join(root, file);
    if (!existsSync(fullPath)) return { addedLines: [], removedLines: [] };
    const stat = lstatSync(fullPath);
    if (!stat.isFile() || stat.size > MAX_TEST_SCAN_BYTES) return { addedLines: [], removedLines: [] };
    return { addedLines: readFileSync(fullPath, "utf8").split("\n"), removedLines: [] };
  }
  const pathArgs = from && from !== file ? [from, file] : [file];
  const patch = git(root, ["diff", "-U0", "-M", "--no-color", "--no-ext-diff", base, "--", ...pathArgs], { allowFailure: true });
  if (!patch) return { addedLines: [], removedLines: [] };
  const addedLines = [];
  const removedLines = [];
  for (const line of patch.split("\n")) {
    if (line.startsWith("+++") || line.startsWith("---")) continue;
    if (line.startsWith("+")) addedLines.push(line.slice(1));
    else if (line.startsWith("-")) removedLines.push(line.slice(1));
  }
  return { addedLines, removedLines };
}

export function collectTestEvidence(root, base, { added, changed, renamed, created }, { addedCount, sourceLines, checks = [] }) {
  const unit = { files: 0, created: 0, lines: 0, cases: { added: 0, removed: 0, net: 0 }, mocksAdded: 0, skipsAdded: 0 };
  const e2e = { files: 0, created: 0, lines: 0, cases: { added: 0, removed: 0, net: 0 }, mocksAdded: 0, skipsAdded: 0 };
  const mockFiles = new Set();
  const skipFiles = new Set();
  const parametrizedFiles = new Set();
  const seen = new Set();

  for (const file of changed) {
    if (seen.has(file) || !reviewable(file)) continue;
    if (!UNIT_TEST_FILE.test(file) && !/\.e2e\./.test(file)) continue;
    seen.add(file);
    const kind = E2E_TEST_FILE.test(file) ? "e2e" : "unit";
    const bucket = kind === "e2e" ? e2e : unit;
    if (added.has(file)) {
      bucket.files += 1;
      bucket.created += created.has(file) ? 1 : 0;
      bucket.lines += addedCount(file);
    }
    if (kind === "unit" && fileHasParametrizedTests(root, file)) parametrizedFiles.add(file);
    const { addedLines, removedLines } = diffLinesForTestFile(root, base, file, added.get(file), renamed.get(file));
    for (const line of addedLines) {
      if (CASE_DECLARATION.test(line)) bucket.cases.added += 1;
      if (MOCK_DECLARATION.test(line)) {
        bucket.mocksAdded += 1;
        mockFiles.add(file);
      }
      if (SKIP_DECLARATION.test(line)) {
        bucket.skipsAdded += 1;
        skipFiles.add(file);
      }
    }
    for (const line of removedLines) {
      if (CASE_DECLARATION.test(line)) bucket.cases.removed += 1;
    }
  }

  unit.cases.net = unit.cases.added - unit.cases.removed;
  e2e.cases.net = e2e.cases.added - e2e.cases.removed;

  const alerts = [];
  const totalSkips = unit.skipsAdded + e2e.skipsAdded;
  const totalMocks = unit.mocksAdded + e2e.mocksAdded;
  if (totalSkips > 0) alerts.push(`skips/only added (+${totalSkips} in ${[...skipFiles].slice(0, 3).join(", ")})`);
  if (totalMocks > 0) alerts.push(`mocks/stubs added (+${totalMocks} in ${[...mockFiles].slice(0, 3).join(", ")})`);
  if (parametrizedFiles.size > 0) alerts.push(`parametrized/table tests touched (${[...parametrizedFiles].slice(0, 3).join(", ")}); verify case balance with focused test collection`);
  if (unit.cases.net > 0) alerts.push(`unit test cases net +${unit.cases.net} (+${unit.cases.added}/-${unit.cases.removed}); verify each added case covers a real gap`);

  const evidence = {
    unit,
    e2e,
    sourceLines,
    parametrizedFiles: [...parametrizedFiles],
    alerts,
  };
  evidence.evidenceMarkdown = formatTestEvidenceMarkdown(evidence, checks);
  return evidence;
}

function formatCases(cases) {
  if (!cases || (!cases.added && !cases.removed)) return "";
  const sign = cases.net > 0 ? `+${cases.net}` : `${cases.net}`;
  return `, cases +${cases.added}/-${cases.removed} (net ${sign})`;
}

export function formatTests(tests) {
  const group = (name, bucket) => `${name} ${bucket.files} file${bucket.files === 1 ? "" : "s"} (${bucket.created} new, +${bucket.lines} lines${formatCases(bucket.cases)})`;
  const found = ["unit", "e2e"].filter((kind) => tests[kind].files || tests[kind].cases?.removed).map((kind) => group(kind, tests[kind]));
  return `TESTS observe: ${found.length ? `${found.join(", ")}, ` : "no test files in this diff, "}source +${tests.sourceLines} lines`;
}

export function formatTestAlerts(tests) {
  if (!tests?.alerts?.length) return null;
  return `TESTS alerts: ${tests.alerts.join("; ")}`;
}

export function formatTestEvidenceMarkdown(tests, checks = []) {
  const lines = ["### Ephemeral test evidence", ""];
  lines.push(`- Unit diff: ${tests.unit.files} file(s) (${tests.unit.created} new, +${tests.unit.lines} lines${formatCases(tests.unit.cases)})`);
  lines.push(`- E2E/verify diff: ${tests.e2e.files} file(s) (${tests.e2e.created} new, +${tests.e2e.lines} lines${formatCases(tests.e2e.cases)})`);
  lines.push(`- Source added: +${tests.sourceLines} lines`);
  if (checks.length) {
    const summary = checks.map((check) => `${check.name}: ${check.status}`).join(", ");
    lines.push(`- Checks run: ${summary}`);
  }
  if (tests.alerts.length) {
    lines.push(`- Alerts: ${tests.alerts.join("; ")}`);
  }
  return lines.join("\n");
}
