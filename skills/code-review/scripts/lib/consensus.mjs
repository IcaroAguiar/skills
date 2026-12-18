import { readJson } from "./repo.mjs";

const SEVERITY_RANK = {
  critical: 3,
  p1: 3,
  high: 2,
  p2: 2,
  medium: 1,
  p3: 1,
  low: 0,
  p4: 0,
};

const RANK_LABEL = ["low", "medium", "high", "critical"];

function normalizeSeverity(raw) {
  const key = String(raw ?? "").trim().toLowerCase();
  return Object.hasOwn(SEVERITY_RANK, key) ? key : null;
}

export function extractFindings(text, reviewer) {
  const parsed = readJson(() => text);
  if (parsed && Array.isArray(parsed.findings)) {
    return parsed.findings
      .filter((item) => item && typeof item.file === "string" && item.file.trim())
      .map((item) => {
        const key = normalizeSeverity(item.severity) ?? "low";
        return {
          reviewer,
          severity: RANK_LABEL[SEVERITY_RANK[key]],
          rank: SEVERITY_RANK[key],
          file: item.file.trim(),
          line: Number.isInteger(item.line) ? item.line : null,
          title: String(item.title ?? item.why ?? "").trim().slice(0, 200),
          preexisting: Boolean(item.preexisting),
        };
      });
  }
  const results = [];
  for (const rawLine of String(text ?? "").split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const sevMatch = /\b(critical|high|medium|low|P1|P2|P3|P4)\b/i.exec(line);
    const locMatch = /`?([\w.@/-]+\.[A-Za-z0-9]+):(\d+)`?/.exec(line);
    if (!sevMatch || !locMatch) continue;
    const key = normalizeSeverity(sevMatch[1]);
    if (!key) continue;
    results.push({
      reviewer,
      severity: RANK_LABEL[SEVERITY_RANK[key]],
      rank: SEVERITY_RANK[key],
      file: locMatch[1],
      line: Number(locMatch[2]),
      title: line.replace(/^[-*]\s*/, "").slice(0, 200),
      preexisting: /pre-?existing|pr[eé]-?existente/i.test(line),
    });
  }
  return results;
}

export function mergeConsensus(reviews, { nearLines = 10 } = {}) {
  const groups = [];
  for (const review of reviews) {
    const findings = extractFindings(review.text, review.provider);
    for (const finding of findings) {
      const match = groups.find((group) =>
        group.file === finding.file &&
        group.preexisting === finding.preexisting &&
        (group.line === null || finding.line === null || Math.abs(group.line - finding.line) <= nearLines));
      if (match) {
        if (!match.reviewers.includes(finding.reviewer)) match.reviewers.push(finding.reviewer);
        if (finding.rank > match.rank) {
          match.rank = finding.rank;
          match.severity = finding.severity;
        }
        if (match.line === null && finding.line !== null) match.line = finding.line;
        match.items.push(finding);
      } else {
        groups.push({
          file: finding.file,
          line: finding.line,
          severity: finding.severity,
          rank: finding.rank,
          preexisting: finding.preexisting,
          reviewers: [finding.reviewer],
          items: [finding],
        });
      }
    }
  }

  const minVotesToBlock = reviews.length >= 2 ? 2 : 1;
  const normalized = groups
    .map((group) => ({
      file: group.file,
      line: group.line,
      severity: group.severity,
      preexisting: group.preexisting,
      reviewers: group.reviewers,
      votes: group.reviewers.length,
      agreed: group.reviewers.length >= 2,
      blocking: !group.preexisting && group.reviewers.length >= minVotesToBlock && group.rank >= 2,
      title: group.items[0]?.title ?? "",
    }))
    .sort((a, b) => Number(b.blocking) - Number(a.blocking) || b.votes - a.votes || SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0));

  const agreed = normalized.filter((item) => item.agreed);
  const singleReviewer = normalized.filter((item) => !item.agreed);
  const blockingCount = normalized.filter((item) => item.blocking).length;

  const lines = [
    `# Consensus Review (${reviews.length} reviewer${reviews.length === 1 ? "" : "s"})`,
    "",
    `- Reviewers: ${reviews.map((r) => `${r.provider} (${r.model ?? "unknown"})`).join(", ")}`,
    `- Blocking findings (${reviews.length >= 2 ? "critical/high agreed by 2+ reviewers" : "single-reviewer fallback, critical/high"}): ${blockingCount}`,
    `- Single-reviewer findings (non-blocking without independent verification): ${singleReviewer.length}`,
    "",
  ];

  if (agreed.length) {
    lines.push("## Agreed findings", "");
    for (const item of agreed) {
      const loc = item.line ? `${item.file}:${item.line}` : item.file;
      const tag = item.blocking ? "BLOCKING" : item.preexisting ? "pre-existing" : "agreed";
      lines.push(`- [${item.severity.toUpperCase()} | ${tag} | ${item.votes}/${reviews.length}: ${item.reviewers.join(", ")}] ${loc} — ${item.title}`);
    }
    lines.push("");
  }

  if (singleReviewer.length) {
    lines.push("## Single-reviewer findings", "");
    for (const item of singleReviewer) {
      const loc = item.line ? `${item.file}:${item.line}` : item.file;
      lines.push(`- [${item.severity.toUpperCase()} | 1/${reviews.length}: ${item.reviewers[0]}] ${loc} — ${item.title}`);
    }
    lines.push("");
  }

  for (const review of reviews) {
    lines.push(`## Raw review: ${review.provider} (${review.model ?? "unknown"})`, "", review.text.trim(), "");
  }

  return {
    reviewerCount: reviews.length,
    blockingCount,
    agreed,
    singleReviewer,
    markdown: `${lines.join("\n").trimEnd()}\n`,
  };
}
