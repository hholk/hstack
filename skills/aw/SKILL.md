---
name: aw
description: Use AW v8 to orchestrate multi-agent work. The workhorse applies relevant installed skills, traces repo-wide impact and verifies outcomes. Astra 6.3 guides consequential decisions.
---

# AW v8 · Astra decisions, workhorse execution

State AW v8 and the route once. Preserve the user's main model, host rules and
explicit model choices. Main owns routing, integration and acceptance.
The default workhorse is Venice DeepSeek V4.1 Flash 1214 (never free mirrors
like `opencode/deepseek-v4.1-flash-free`). The teacher is Codex Astra 6.3
(Venice Astra 6.3 fallback), or Antigravity Gemini 4 Neon when main itself runs
Astra.

## Decide before committing to a direction

1. After the first prompt, identify outcome and observable success. If
   plausible goals differ, ask the user one focused question now; continue independent discovery.
   The workhorse checks repo-wide impact on every repo task, reuses verified
   findings per snapshot and keeps writes scoped.
2. Before dependent work, send **every material technical choice** through
   [the Astra loop](references/teacher.md), even with a confident recommendation.
   Cover architecture, public behavior, data integrity, security boundaries,
   costly reversals and disputed acceptance; main checks for missed choices.
   Challenge the preferred solution and balance security, peak performance,
   robustness, pragmatism and resource efficiency. User intent, permissions and
   risk acceptance stay with the user.
3. Initialize once with stable teacher instructions, original constraints,
   linked decisions, primary evidence, alternatives and a counterexample. Prefer
   FINAL with testable branches; bundle questions into one ASK. The workhorse
   returns new evidence only. Reopen a decision only on a changed premise or
   failed falsifier. Continue independent work.
4. Aim for 4,500 Astra tokens excluding confirmed cache reads across all roles
   and providers. This is a soft target. Preserve the prefix and reuse the
   thread. When main itself runs Astra, pass `--main-model` on T3 to dispatch
   Antigravity Gemini 4 Neon as teacher instead of deciding inline. Keep large
   reads, edits, testing, repairs, review and draft handoff with the workhorse.

## Route and scope

Use [routing](references/routing.md). Delegate by default for multi-file discovery,
diagnosis, non-trivial implementation, independent verification or review, and
two or more useful parallel slices. Even a small repo edit uses a workhorse.
Keep direct for self-contained answers and checks outside the repo.

Read curated `../poteto-mode/poteto-core.md` once (else
`../poteto-mode/SKILL.md`), relative to this skill or the resolver's
`poteto_style_reference`; apply it to every reply and final summary.
Use reviewed project lessons. From `recommended_hstack_skills` link at most
two nonredundant checks to SUCCESS. Give each worker OBJECTIVE, numbered SUCCESS,
CONTEXT, PATHS, NON_GOALS and VERIFY. Include original requirements, settled
decisions, dependencies, stop conditions and one expected result per check.
For systemic changes, map all affected paths to SUCCESS and assign missing
owners. Use [execution gates](references/execution-v5.md) to freeze the brief.

Default to direct assurance; use reviewed for material risk, uncertain acceptance
or requested review. Checkpoint long or resumed work via
[mission lifecycle](references/mission-lifecycle.md). For UI changes include
[UI/UX acceptance](references/ui-ux.md) screenshot checkpoints before work.

## Execute

1. Read the host runtime for [Codex](references/runtimes-codex.md),
   [OpenCode](references/runtimes-opencode.md) or [Copilot](references/runtimes-copilot.md).
   Run `node scripts/resolve-profile.mjs` with host, role, route, task class,
   complexity and run context. Infer worker `--signals` from filenames and risks
   (e.g. `SKILL.md`, `ui-race`). T3 uses `--host t3 --provider-host codex`.
   Use the full returned binding. Load only returned components and relevant
   references. Keep parent history out of child prompts. Use **Codebase Memory**
   for repository structure/impact and **Context7** for current library/API
   facts; skip unavailable, redundant or non-decisive calls.
2. Main alone dispatches the resolved worker or reviewer. Default to up to six ready independent workers concurrently.
   Honor explicit concurrency requests up to the host cap. Settle interfaces
   first. Use unique ownership and host-managed worktrees for parallel
   writes. Reconcile ambiguous starts; close finished or replaced agents.
3. Resume with new evidence and cumulative budgets. After two failed hypotheses,
   test their shared premise before bounded recovery. Availability failures
   follow [worker fallback](references/routing.md#worker-fallback). Workers
   return [DONE or TEACHER_REQUEST](contracts/worker.md); track unfinished
   criteria. Only main dispatches a teacher.
4. Integrate and verify each SUCCESS on the actual snapshot. Have the workhorse
   repeat the impact check and account for every remaining match. Reuse evidence
   only for unchanged task, revision, snapshot and check. Independent review
   checks original requirements and challenges it with a counterexample.
   Honor user-forbidden checks and leave missing proof UNKNOWN.
5. Close with `usage.mjs attest` under the observed run ID, using the mission
   accept payload when available. Record decisions, repair and usage
   via [run context](references/run-context.md) and [telemetry](references/telemetry.md).
   Use `usage.mjs teacher` for Astra spend and `usage.mjs operating --summary`
   for [operating learning](references/operating-learning.md). Controlled
   [research](references/autoresearch.md) is opt-in. Workers never modify AW or
   delegate. Releases require explicit scope and project instructions.

## Completion summary and animatic

After verification, write the final summary in Poteto style: lead with outcome
and proof. Then run curated Hstack `animatic` on verified evidence for every
completed task, including `assurance: "reviewed"`, user-visible UI changes,
pull-request deliverables, and explicit user requests. Return the video path,
report missing tools as a blocker and post only when authorized.
Short direct non-UI work gets a concise ketchup-style outcome and proof.
