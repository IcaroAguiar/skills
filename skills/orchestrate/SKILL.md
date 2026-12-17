---
name: orchestrate
description: >-
  Run a project as orchestrator: plan phases, interview the user on structure, brief worker threads on other models, review, local CI, merge, keep the board and survive restarts. Also picks models and accounts: "orquestra", "delega", "paraleliza", "qual modelo usar".
---

# Orchestrate

The orchestrator plans, takes decisions with the user, briefs workers, reviews, verifies and lands. Workers write the code. The orchestrator writes code only for trivial merge conflicts or a few lines of review cleanup.

Pick the size of the setup:
- **A small change:** do it inline, without this skill.
- **One delegated unit:** use sections 1 and 4, then review and land it with `merge-gate`.
- **An objective with several tasks or days of work:** use the whole loop below.

## 1. Accounts and models

- Call `orchestrator_capabilities` once per thread.
- Read [references/models.md](references/models.md). It has the account boundaries (strict) and the few technical constraints on providers.
- Fix no model and no reasoning level by yourself. Ask the user about roles during setup (section 2).
- Without an answer, every worker inherits this thread's model and effort: omit `modelSelection` at launch.

## 2. Set up once per objective

1. Create the orchestration folder **outside the repository** (for example in the thread's scratch folder) with `scripts/init.sh <folder>`.
   - It copies `ci-local.sh`, `board.sh` and `vigia.sh`, and creates `config.env`, `notas.md` and `briefs/`.
   - Fill `config.env`: the repo, the full gate command, the Compose file and project, the port rewrites and, for a GitHub Project, its owner and number.
2. **Roles and models.** Ask the user, in one question round, who plays each role and whether they have preferences:
   - implementation (structure, backend);
   - screens from an approved design;
   - review of each PR;
   - how many workers may run in parallel.
   Offer "inherit this thread's model and effort" as an option, and recommend a reviewer from a different model family than the author. Record the answers in `notas.md`. Apply them to every launch until the user changes them, including the reasoning level the user named or none at all.
3. **Tracking.** Ask the user where progress is tracked.
   - **GitHub Project:** issues and PRs live in the same place, and `board.sh` moves the items.
   - **Linear:** easier to follow, with cycles and a mobile app. It only works when a Linear MCP or CLI is connected; check with `t3_mcp_servers_read` or the harness equivalent. If it is not connected, say so and offer to connect it (`t3_mcp_server_update`). PRs close Linear issues with the issue key in the body.
   Either way:
   - one milestone or cycle per phase;
   - one issue per task, with acceptance criteria;
   - a status for each step (to do, doing, review, done) and the thread that works the item.
   The board is the user's view of the run; keep it current.
4. **Authority.** Record in `notas.md` and in memory what the user authorized, verbatim, with the date. The question that matters is whether the orchestrator may merge PRs that pass review and the local CI without asking.
   - Without that authorization, every landing goes through `merge-gate`.
   - Risky changes still need the user's yes: auth, money, clinical values, destructive migrations, public contracts.

## 3. Plan and decide

- **Phase plan.** Write each phase plan in the repo (for example `docs/plan/phase-N.md`). It holds tasks, waves, dependencies, the executor of each task and acceptance criteria, and lands through a docs PR.
  - Each phase states a **done-predicate**: a check anyone can run that says yes or no (for example, "`pnpm check:full` passes on main and the five critical e2e flows pass"). Without one, "done" is an opinion.
- **Interview the user** on structural and product decisions: folders, packages, module boundaries, tools, data rules.
  - Use the harness question tool: `AskUserQuestion` in Claude Code, `request_user_input` in Codex.
  - Ask at most 4 questions per round. Put the recommended option first, and give each option its how and its why.
  - Never bury a decision inside a plan for approval.
  - Record the answers in an ADR or in the plan.
- **Mid-run decisions.** When a decision comes up during a wave, take it to the user before the task that depends on it starts, not at merge time.
  - Take reversible choices inside the plan yourself, then report them.
- **Fan-out order.** Land shared contracts, schema and foundations before fanning out.
- **Current versions.** Before the stack is locked, check the latest stable release of the runtime, the language and each main dependency at the source (registry, release notes). Pick the newest stable unless a real incompatibility says otherwise, and record each choice with its evidence in the decision log.
- **Verification skill and feature map.** When the repo has no scripted way to drive the app as a user does, an early foundation task creates one with the `create-verification-skill` skill.
  - For a port or a rewrite, it starts from a **feature map of the old system**: every feature the user relies on, each one with a scenario that proves it.
  - Each phase's done-predicate includes "the scenarios of this phase's features pass". This is the proof that nothing was lost.
  - At each phase close, audit the verify skill against the code ("audit the verify skill") so the map stays honest.

## 4. Brief and launch a wave

- **Briefs.** Write one brief per task from [references/brief.md](references/brief.md), in `briefs/<id>.md`.
  - The kickoff message is two lines: read [references/worker.md](references/worker.md) (by absolute path), then read the brief.
- **Wave size.** Use the parallel limit the user gave. Without one, run at most 4 workers at once.
  - Each thread owns a disjoint set of files.
  - Each brief names its neighbours and the seams between them: who creates a shared file, and who waits for whom.
- **Isolation.** Each thread gets its own Compose project and port block. Record them in the `notas.md` table.
- **Launch.** Use `t3_thread_launch` with:
  - the model and effort the user chose for the role, or no `modelSelection`, so the worker inherits this thread's;
  - a worktree from `origin/<default>` (`startFromOrigin: true`) and a named branch;
  - `runtimeMode` set to what the work needs;
  - `notifyOnCompletion: true`;
  - `delegatedFrom` set to this thread;
  - a `clientRequestId`, reused when retrying.
- **Bookkeeping.** Run `board.sh <issue> doing "<id> · <model>"`, then append the launch to `notas.md`.
- **Ordering inside a task.** When a task depends on another that is still running, order the work inside the brief (for example "do X and Y now, and Z after I tell you T landed"). Do not serialize the whole wave.

## 5. Review and land each PR, one at a time

1. **Review the diff** against the brief and against the patterns already on the base. Look for these drift patterns:
   - infrastructure copied instead of the shared package;
   - keys or secrets outside the official mechanism;
   - optional callbacks that silently skip a side effect (make them required);
   - a second implementation of a rule that already exists;
   - files outside the allowed list;
   - types that allow an illegal state (an optional field that is really required, a string where a brand or union belongs), or external data used without parsing at the boundary;
   - a compatibility layer or an old API kept alive next to the new one;
   - useless unit tests: duplicates of another layer, catalog variations, internal details;
   - an essential protection removed: an e2e of a critical flow, a verify scenario, isolation, leaks, data loss, money or clinical values.
   A same-family author gets a cross-family reviewer (see models.md).
2. **Findings** go back to the same thread as numbered requests (`t3_thread_send`, mode `auto`). Then move the item to `review`.
   - Each finding carries its evidence: `file:line`, a failing command with its output, or the rule it breaks. A suspicion without evidence is checked first, not sent.
   - A finding that is really a debt and not a blocker becomes an issue on the board.
   - **A repeated error becomes a check.** When the same kind of finding shows up a second time (in any PR), open a task to encode it in the repo, in this order of preference: a structure that makes it impossible, a type, a lint rule whose message names the fix, a test. The task proves the check fails on the past mistake. Keep a table in `notas.md` of rule → where it is enforced. The review list above is the symptom; the check is the cure.
3. **Local CI.** Run `ci-local.sh <branch>` in the background.
   - It merges the branch over the fresh base in a throwaway worktree and runs the full gate against fresh services.
   - It prints the tested `HEAD` of each branch, `TREE=` and `EXIT=`.
   - Run drift checks (migrations, codegen) in the integration worktree when `POST_CHECK_CMD` does not already cover them.
4. **Merge** only when the PR head still equals the tested head. Use squash with `--delete-branch`. Then pull and check that the base tree equals `TREE`. If another PR landed in between, the trees differ: rerun the CI.
5. **Do not idle on what passed.** A PR that meets its criteria, under the user's merge authority, is merged in the same turn, and the next ready task is launched in that turn too. Never end a turn with a mergeable PR or a free slot while a ready task waits. Structural and product decisions still go to the user.
6. **After each merge:**
   - `board.sh <issue> done`;
   - settle the finished threads (see "Settle" below);
   - append to `notas.md`;
   - tell running threads that touch the same areas to merge the base (and to regenerate ordered artifacts such as migrations);
   - clean the worker's worktree (see "Clean worktrees" below).
7. **Report to the user** (see "Report" below). Keep the status doc in the repo current through small docs PRs.

### Settle

Do this without being asked, right after each merge and whenever a thread's work ends:
- list the open threads with `t3_thread_list` (`settled: false`);
- settle with `t3_thread_organize` (`action: "settle"`) every thread that is `completed` and whose work is done: PR merged, design approved, or research delivered;
- keep active the threads that are still running, waiting on the user, or have an open PR;
- settle this thread too when the whole objective ends.

### Clean worktrees

After a merge and its settle, remove the worker's worktree with `git worktree remove <path>` (never `--force`) only when all of these hold:
- the branch is merged (or its PR closed) and the worktree has no uncommitted or unpushed work;
- no running thread uses it (`t3_thread_list`, `t3_worktree_list` or the harness equivalent).
Dirty work is never deleted: report it to the user and leave it. Then `git worktree prune`, and note the `df -h` result in `notas.md`.

### Report

Every report to the user, after a merge, a tick with news or a phase close, follows this shape:
- **Open with what waits on the user**: decisions, approvals, blockers. If nothing waits, say so in one line.
- Plain words. No hashes, paths, run ids or counts unless the user needs them to act.
- One bullet per thing; what landed in one line each.
- Each decision brought to the user carries: the recommended choice, what it changes, the evidence, and the risk.
- Bring up only the decisions that change the architecture or the product; reversible choices are reported, not asked.

## 6. Keep running unattended

- **`notas.md` is the run's memory.** Append to it after every event. Re-read it after a compaction or a restart, and trust it over the summary.
- **Decision log.** Every decision the orchestrator takes or receives goes into the `## Decisions` table of `notas.md` as one row: `when | phase | decision | why | evidence | result`.
  - Evidence is a pointer: a PR, a CI run, a commit, `file:line`, a user's message quoted verbatim.
  - The log only grows. A wrong row is never edited: a new row supersedes it and says which.
  - `result` is filled later, when the outcome is known (landed, reverted, superseded).
- **Hourly round.** Once the first wave is out, schedule a round every hour (`/loop` or `ScheduleWakeup` in Claude Code, `schedule_task` in T3, or the harness equivalent). Each round:
  - checks every worker by its side effects, not by its claims: new commits, pushes, PR updates, last activity time;
  - a worker silent for more than an hour without a reason is stuck: read its thread, then resume it ("inspect your worktree, continue, do not redo") or replace it with a fresh thread that gets the brief and the state;
  - answers workers waiting on the orchestrator;
  - lands what is ready (section 5);
  - stays silent when nothing changed; otherwise sends a report (see "Report").
  The round is a safety net. The primary wake signals are below.
- **Wake signals.**
  - `notifyOnCompletion` fires only for a thread's first run. Threads that you resume or message do not notify.
  - For those, start `vigia.sh pr <branches>…` or `vigia.sh head <branch> <sha>` as a background command, then register the wait (`t3_background_wait`, or the harness equivalent).
  - Wait on background work. Never poll with `sleep` loops in the foreground.
- **After a harness restart:**
  - list the threads and their status;
  - check each worktree for uncommitted work;
  - check `ps` and `docker ps` for leftovers, and bring down a stale integration Compose with `down -v`;
  - restart the watchers the restart killed;
  - resume cancelled workers with "inspect your worktree, continue from where you stopped, do not redo".
- **Shared machine.**
  - Run `df -h` before a CI run. Storage errors in tests usually mean a full disk.
  - Clean up only what is yours, or what the user approved, with non-forced removals.
  - Never `pkill`/`killall` by pattern.
- **Fresh worktrees** need dependencies installed before a push, when the repo has a pre-push hook. Respect the hooks; never skip them.
- **Safe stop.** Only when the user asks to stop or pause ("para", "pausa", "stop"; never on "segue" or "continua"):
  1. send every running worker an order to stop writing: commit what is in progress as `wip: <what>` on its branch, push it, and leave a resume note in the PR or the thread (done, missing, next step);
  2. stop the round and the watchers;
  3. write a resume point in `notas.md`: each thread, its branch and head, what is half done, what to do first on return;
  4. bring down the orchestration's Compose projects;
  5. tell the user it is safe and where the resume point is.
  To resume: re-read `notas.md`, restart the round and watchers, and send each worker its resume note.

## 7. Close a phase

- All of the phase's issues are done.
- The milestone is closed and the status doc is updated.
- The phase's done-predicate is run and passes; its output is the evidence.
- The orchestration's integration worktree and Compose project are removed, and so are the merged workers' worktrees.
- **Trail review.** A model from another family than this thread reads the phase's decision log and its evidence pointers, and lists decisions whose evidence is weak, missing or contradicted. Its findings go to the user in an **"Atenção"** section of the report.
- **Reflection.** Mine the phase for the user's corrections, repeated findings and stuck workers. Turn each into a proposed edit to this skill, to `worker.md`/`brief.md` or to the repo's checks, and present them as a list to accept, reject or leave for later. Apply only the accepted ones. Skill edits are made where the skill's source lives (for `~/.agents`, on the machine that syncs it), never only in a synced copy.
- Every finished thread is settled, and so is this one when nothing else remains.
- A report goes to the user (see "Report"): what waits on them, what shipped, the "Atenção" section, the open debts with their issues, the reflection proposals, and the next phase's decisions to interview on.
