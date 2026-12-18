---
name: merge-gate
description: >-
  Land or escalate your own PRs by risk so none sits forgotten: a PR you opened or pushed to with green CI and an approved independent review, and the scheduled sweep of stale PRs. Writing PR bodies: pr.
---

# Merge gate

Every open PR ends **landed** (merged, and any deploy it triggers watched to green), **escalated** (in front of the user so they cannot miss it), or **held** (the user said to wait, or a stack layer whose base is still open). "Aguardando merge" is none of the three.

## 1. Check `main` and read the PR

Before touching an open PR, confirm the default branch is healthy. Then read the PR state:

```bash
gh pr view <pr> --json number,url,isDraft,mergeable,mergeStateStatus,reviewDecision,statusCheckRollup,files,baseRefName,headRefOid
```

Note `headRefOid`: CI and the review belong to that SHA. Know the CI state on the head SHA, whether the review this change owes approved, unresolved threads, mergeability, and the risk class judged from the diff (and the repository's `REVIEW.md` `## Política de risco` when present). `reviewDecision: REVIEW_REQUIRED` or `mergeStateStatus: BLOCKED` means the repository wants a person: escalate and name whose review it waits on.

If a previously approved PR only needs a clean rebase onto a healthy default branch (no new behavior), rebase and let CI re-verify without self-approving.

## 2. Classify the risk

The repository's `REVIEW.md` (`## Política de risco`) takes precedence when present. Otherwise, **irreversible or high-risk** changes wait for the user's explicit yes:
- money and billing;
- clinical or safety-critical values;
- authentication, login, and permissions;
- destructive migrations (dropping or renaming columns or tables) or changes that mutate production data/state;
- deploy/CI changes that alter production access, permissions, or secrets;
- public contracts, secrets/environment config, or an unapproved one-way architecture decision.

Everything else — including additive migrations and non-breaking CI/deploy tweaks when allowed by `REVIEW.md` — is **routine** and lands automatically once `verify`, CI, and the owed independent review pass (unless the repository's process keeps PRs open for human review).

## 3. Land or escalate

- **Review owed and missing**: run `code-review` (using `--consensus` when T0 prints `CONSENSUS advise`), then start this gate again. If consensus reports `unparsedReviewers` or `unverifiedSerious > 0`, verify or escalate those findings before landing.
- **Routine, CI green, owed review approved, no open threads, mergeable**: land it under standing authorization. A stack lands with one `gh stack merge <top PR> --yes`; otherwise `gh pr merge <pr> --squash --match-head-commit <headRefOid>` (or the repository's usual method), so a push after the check cannot land unreviewed. Watch any deploy it triggers until green; a failed deploy is escalated at once. The PostToolUse hook `scripts/closeout_after_merge.py` then reminds you to run `task-closeout`.
- **Risky, blocked by repository rules, or failing a condition you cannot fix**: escalate.

## 4. Sliced review briefing on escalation

When escalating a PR for human approval, never dump a raw diff link and ask "can I merge?". Send a one-line push notification first when the harness has one (`PushNotification`), then a **blocking question** (`AskUserQuestion` in Claude Code, `request_user_input` in Codex) in the user's language that stands alone with these slices:

1. **Identity & gate state**: PR link and title, risk class and why, CI and review state (noting whether consensus review ran), and what merging triggers (e.g., "publica em produção").
2. **Ephemeral test evidence**: the T0 summary (unit case net balance `+A/-R`, E2E/verify coverage, and any mock/skip alerts) without committing a static `TESTING.md`.
3. **Interrogation invariants (3–5 bullets)**: concrete claims about data flow, state transitions, and isolation/security so the user can challenge hot spots directly and skip boilerplate.
4. **Visual / structural slice (when relevant)**: multi-viewport `ui_audit` / visual-critic summary for UI changes, or an optional interactive diff walkthrough (`repo-walkthrough --diff`) when the PR exceeds the size limit.

Options: **Mergear agora (Recomendado)** when the evidence supports it, **Segurar**, **Fechar**. Without a question tool, the escalation is the first line of your final message and the notification is mandatory.

## Sweep

The scheduled sweep runs this gate over all of the user's open PRs:

```bash
gh search prs --author @me --state open --json repository,number,title,url,updatedAt,isDraft --limit 100
```

- Open more than 2 days: land the routine ones that meet every condition, escalate the rest with the sliced briefing.
- Drafts untouched more than 7 days: ask whether to resume, close or keep each.

Escalate in batches of up to four questions per call, highest risk and oldest first, until every escalated PR has an answer. End with a table of landed, escalated and held PRs, or one line when nothing is stale.
