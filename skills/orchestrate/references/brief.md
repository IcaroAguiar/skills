# Brief template

Save each brief as `<orchestration folder>/briefs/<task-id>.md`.

Write it in the repository's language. A worker that has to guess will guess differently from its siblings, so fill every section.

The kickoff message stays short. It is the worker contract line, then one line that points to the brief:

```text
Read <absolute path of this skill>/references/worker.md before anything else.

Then read your full brief at <orchestration folder>/briefs/<task-id>.md and follow it. It is your task: <task-id> · <title> (issue #<n>), on branch <branch> of this worktree.
```

## Template

```markdown
# Task <id> · <title>

<Two or three lines on the product, then what is already on the base branch, by task id and module path, so the worker knows what to reuse.>

This task delivers <one paragraph: the concrete pieces>.

The acceptance criteria are in issue **#<n>** (`gh issue view <n>`) and in section <id> of `<plan path>`. The PR closes that issue.

## Read first
- `AGENTS.md`, `README.md` and the module conventions doc.
- The plan file, including its sections on tests and decisions.
- The ADRs and plan sections that decided things for this task.
- The modules this task extends or imitates, by path.
- The shared packages it must use (logger, errors, crypto, storage …), by path.

## Structure decided by the user
<Quote the structural decisions that apply: module layout, package ownership, naming. Say where new code goes and how it may touch other modules (for example, only through functions exported from their index).>

## Boundaries with other tasks
<Name each parallel thread, what it owns, and the seams between them: who creates a shared file, what this task must not edit, and what to do when the other lands first.>

## Rules
- The confidential, read-only areas, and fictitious data only (`@example.invalid`, generated documents, documentation IP ranges). Test passwords are generated at run time. Commits carry no AI attribution. Code language.
- Allowed files: <list of paths and globs>. Small registration edits in <entry files> are expected.
- **Parallel wave.** <Neighbours and their areas.> Do not invade their scope. Commit small and often.
- **Target design only:** no compatibility layer for the old shape; a new internal API migrates its callers and deletes the old one in the same wave.
- Project invariants the reviews already enforced (quote them), for example "side-effect callbacks are required, never optional".
- **Migrations / ordered artifacts:** generate them only at the end, after merging the base. The orchestrator lands PRs one at a time and will ask you to regenerate when another lands first.
- **Tests.** No useless unit tests: nothing that repeats another layer, a catalog variation or an internal detail.
  - Name the existing sweeps and parity checks that already cover new routes and channels.
  - Essential protection stays and grows with the feature: e2e and verify scenarios of the critical flows of this task, isolation, security, leaks, data loss, money and clinical values.
  - Any other new case names the failure it catches and why no existing protection does.
  - Compare the cases entering and leaving before pushing.
- **Services with their own project and ports:** `export <PORT VARS>`; `docker compose -p <slug> -f <compose file> up -d --wait`; app ports <a, b, c>; `down -v` with the same `-p` at the end.
- Shared machine: stop only your PIDs, never `pkill`/`killall` by pattern. <Environment quirks, e.g. "if X is empty, prefix commands with `source ~/.profile &&`".>
- If an architecture or product decision outside the plan comes up, stop that part and describe it in the report with the option you recommend.

## Proofs
- <The full gate command> with the services above, with its real output.
- <Drift checks: migrations, generated code.>
- <E2E suites that must pass.>
- <Verify scenarios of the features this task delivers, from the feature map.>
- <UI tasks: video and screenshots at the given widths, saved outside the repo at <path>, plus a side-by-side with the approved design.>

## Delivery
- PR to <base> titled `<type(scope): subject>`.
- Body in <language>, up to 40 lines, with the sections `Why`, `What changed`, `Scope`, `Tradeoffs`, `Blast Radius`, `Verification`, ending with `Closes #<n>`.
- Do not merge.
- Final report in <user language>: PR link and SHA; proofs with real output; test cases in and out, with reasons; functions exported from other modules and why; decisions outside the plan; what was left without proof.
```

## Review-fix rounds

Send the request to the same thread (`t3_thread_send`, mode `auto`). Include:
- the numbered findings, each with its evidence (`file:line`, a failing command and its output, or the rule it breaks) and what to do;
- the rule that applies from now on, when the finding is a pattern (for example, "make it required everywhere");
- "rerun the proofs, push to the same branch, reply with the new head".

Start a fresh thread only when the original is gone or its context is spent. That thread gets the brief path, the PR, the reviewed head SHA and the findings.
