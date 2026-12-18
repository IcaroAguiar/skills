import { readJson } from "./repo.mjs";

const SEVERITY_RANK = {
  critical: 3,
  critica: 3,
  "crítica": 3,
  p1: 3,
  high: 2,
  alta: 2,
  p2: 2,
  medium: 1,
  media: 1,
  "média": 1,
  p3: 1,
  low: 0,
  baixa: 0,
  p4: 0,
};

const RANK_LABEL = ["low", "medium", "high", "critical"];

function normalizeSeverity(raw) {
  const key = String(raw ?? "").trim().toLowerCase();
  return Object.hasOwn(SEVERITY_RANK, key) ? key : null;
}

function extractJsonPayload(text) {
  const trimmed = String(text ?? "").trim();
  const whole = readJson(() => trimmed);
  if (whole && Array.isArray(whole.findings)) return whole;
  const blocks = [...trimmed.matchAll(/```json\s*([\s\S]*?)```/gi)];
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const parsed = readJson(() => blocks[index][1]);
    if (parsed && Array.isArray(parsed.findings)) return parsed;
  }
  return null;
}

function detectVerdict(text, parsed) {
  const explicit = typeof parsed?.verdict === "string" ? parsed.verdict.trim().toUpperCase() : null;
  if (explicit) return explicit;
  const raw = String(text ?? "");
  if (/\bREQUEST_CHANGES\b|\bBLOCKED\b/i.test(raw)) return "REQUEST_CHANGES";
  if (/\bAPPROVE_WITH_RESIDUAL_RISK\b/i.test(raw)) return "APPROVE_WITH_RESIDUAL_RISK";
  if (/\bAPPROVE\b/i.test(raw)) return "APPROVE";
  return null;
}

export function extractFindings(text, reviewer) {
  const parsed = extractJsonPayload(text);
  const verdict = detectVerdict(text, parsed);
  if (parsed) {
    const findings = parsed.findings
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
    return { findings, verdict, unparsed: false };
  }

  const results = [];
  let activeSeverity = null;
  for (const rawLine of String(text ?? "").split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const sevMatch = /\b(critical|cr[ií]tica|high|alta|medium|m[eé]dia|low|baixa|P1|P2|P3|P4)\b/i.exec(line);
    const locMatch = /`?([\w.@/-]+\.[A-Za-z0-9]+)(?::(\d+)|\s+linhas?\s+(\d+))`?/i.exec(line);
    if (sevMatch && !locMatch && /^#{1,4}\s|^[-*]\s|\*\*/.test(line)) {
      activeSeverity = normalizeSeverity(sevMatch[1]);
      continue;
    }
    if (!locMatch) continue;
    const key = (sevMatch && normalizeSeverity(sevMatch[1])) || activeSeverity;
    if (!key) continue;
    results.push({
      reviewer,
      severity: RANK_LABEL[SEVERITY_RANK[key]],
      rank: SEVERITY_RANK[key],
      file: locMatch[1],
      line: Number(locMatch[2] ?? locMatch[3]),
      title: line.replace(/^[-*]\s*/, "").slice(0, 200),
      preexisting: /pre-?existing|pr[eé]-?existente/i.test(line),
    });
    if (!sevMatch) activeSeverity = null;
  }

  const rawText = String(text ?? "").trim();
  const cleanZero = /\b0\s+(?:blocking|achados?\s+bloqueantes?)\b/i.test(rawText);
  const unparsed = rawText.length > 0 && results.length === 0 && !cleanZero && verdict !== "APPROVE" && verdict !== "APPROVE_WITH_RESIDUAL_RISK";
  return { findings: results, verdict, unparsed };
}

export function mergeConsensus(reviews, { nearLines = 10 } = {}) {
  const groups = [];
  const unparsedReviewers = [];
  const blockingVerdicts = [];

  for (const review of reviews) {
    const { findings, verdict, unparsed } = extractFindings(review.text, review.provider);
    const hasSeriousFinding = findings.some((item) => !item.preexisting && item.rank >= 2);
    const unresolvedBlockingVerdict = verdict === "REQUEST_CHANGES" && !hasSeriousFinding;
    if (unparsed || unresolvedBlockingVerdict) unparsedReviewers.push({ provider: review.provider, verdict });
    if (unresolvedBlockingVerdict) blockingVerdicts.push(review.provider);
    for (const finding of findings) {
      const match = groups.find((group) =>
        group.file === finding.file &&
        group.preexisting === finding.preexisting &&
        (group.line === null || finding.line === null || Math.abs(group.line - finding.line) <= nearLines));
      if (match) {
        const prev = match.byReviewer.get(finding.reviewer);
        if (!prev || finding.rank > prev.rank) match.byReviewer.set(finding.reviewer, finding);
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
          byReviewer: new Map([[finding.reviewer, finding]]),
          items: [finding],
        });
      }
    }
  }

  const minVotesToBlock = reviews.length >= 2 ? 2 : 1;
  const normalized = groups
    .map((group) => {
      const reviewers = [...group.byReviewer.keys()];
      const seriousReviewers = [...group.byReviewer.values()].filter((item) => item.rank >= 2).map((item) => item.reviewer);
      return {
        file: group.file,
        line: group.line,
        severity: group.severity,
        preexisting: group.preexisting,
        reviewers,
        votes: reviewers.length,
        seriousVotes: seriousReviewers.length,
        agreed: reviewers.length >= 2,
        blocking: !group.preexisting && seriousReviewers.length >= minVotesToBlock,
        title: group.items[0]?.title ?? "",
      };
    })
    .sort((a, b) => Number(b.blocking) - Number(a.blocking) || b.seriousVotes - a.seriousVotes || b.votes - a.votes || SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0));

  const agreed = normalized.filter((item) => item.agreed);
  const singleReviewer = normalized.filter((item) => !item.agreed);
  const unverifiedSerious = singleReviewer.filter((item) => !item.preexisting && SEVERITY_RANK[item.severity] >= 2).length;
  const agreedBlocking = normalized.filter((item) => item.blocking).length;
  const blockingCount = unparsedReviewers.length > 0 && agreedBlocking === 0 ? Math.max(blockingVerdicts.length, unparsedReviewers.length) : agreedBlocking + blockingVerdicts.length;

  const lines = [
    `# Consensus Review (${reviews.length} reviewer${reviews.length === 1 ? "" : "s"})`,
    "",
    `- Reviewers: ${reviews.map((r) => `${r.provider} (${r.model ?? "unknown"})`).join(", ")}`,
    `- Blocking findings (${reviews.length >= 2 ? "critical/high agreed by 2+ reviewers" : "single-reviewer fallback, critical/high"}): ${blockingCount}`,
    `- Unverified serious single-reviewer findings (verify or escalate): ${unverifiedSerious}`,
    `- Single-reviewer findings total: ${singleReviewer.length}`,
  ];
  if (unparsedReviewers.length) {
    lines.push(`- Unparsed reviewer output (fail-closed, manual inspection required): ${unparsedReviewers.map((u) => `${u.provider}${u.verdict ? ` (${u.verdict})` : ""}`).join(", ")}`);
  }
  lines.push("");

  if (agreed.length) {
    lines.push("## Agreed findings", "");
    for (const item of agreed) {
      const loc = item.line ? `${item.file}:${item.line}` : item.file;
      const tag = item.blocking ? "BLOCKING" : item.preexisting ? "pre-existing" : "agreed";
      lines.push(`- [${item.severity.toUpperCase()} | ${tag} | ${item.votes}/${reviews.length} (${item.seriousVotes} serious): ${item.reviewers.join(", ")}] ${loc} — ${item.title}`);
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
    unverifiedSerious,
    unparsedReviewers,
    agreed,
    singleReviewer,
    markdown: `${lines.join("\n").trimEnd()}\n`,
  };
}
