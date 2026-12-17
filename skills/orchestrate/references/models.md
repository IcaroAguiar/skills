# Accounts and models

`orchestrator_capabilities` is the source of truth for which providers, models and options are installed.

This file holds only the rules that do not depend on preference:
- **Who plays each role** comes from the user (SKILL.md, section 2).
- **Without an answer**, workers inherit this thread's model and effort.

## Account boundaries (strict)

The user's account rules live outside the skill, in a local file: read `~/.config/agent-review/local.md` first. It maps each group of repositories to the providers allowed there.
- Never cross accounts, and never borrow quota from another account, including when you delegate.
- A provider failure inside a restricted account is `BLOCKED`, not a reason to switch accounts.
- When the user names a model that the account does not allow, say so and offer the allowed ones.
- Without that file, ask the user which accounts and providers each repository may use, before the first launch.

## Technical constraints

- `gemini-pro-orchestrator-neon` runs only as a top-level thread. Never use it as a worker or a reviewer.
- Never route Claude through `antigravity`. Personal Claude is always `claudeAgent`.
- Some providers default to a low reasoning level when none is passed (`gpt-6.2-sol` defaults to `low`). When the user chose a model but no level, ask once, or inherit this thread's level.
- Retired or unavailable: `gemini-4-argon-*` (replaced by Neon on 2026-11-23).

## What to put in the roles question

- **Cross-family review.** The reviewer comes from a different model family than the author. When the orchestrator's family differs from the worker's, the orchestrator can review the PR itself.
- **Model strengths seen in practice**, so the user can choose:
  - Gemini 4 Neon for structural and backend work;
  - Opus for screens built from an approved design;
  - GPT for surgical backend fixes.
- **Escalation.** When a worker fails twice with the same error, either raise its effort once or hand the task to a stronger model with full file access. Ask first if the user fixed that role.
