---
name: aw
description: Use AW v9 to orchestrate multi-agent work. The teacher prepares large changes before workers implement and verify specific slices.
---

# AW v9 · Teacher-prepared implementation

State AW v9 and the route once. Preserve the user's main model, host rules and
explicit model choices. Main owns routing, integration and acceptance.
The default workhorse is Venice DeepSeek V4.1 Flash 1214 Unrestricted (never free mirrors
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
   Challenge the preferred solution. User intent, permissions and risk acceptance
   stay with the user.
3. For large changes, main maps decisions to write slices and checks the
   teacher's evidence or assigns read-only probes. The teacher prepares about
   85% of foreseeable choices and resolves every material choice for each ready
   slice. Main verifies facts, freezes steps, checks and stop conditions, and
   runs the dispatch gate before assigning writes. Block only dependent slices.
   Workers follow the brief and stop affected writes on a material contradiction.
4. Initialize the teacher once with stable constraints and linked decisions.
   Reuse the thread with new evidence. Large cases plan for 9,000 tokens and
   allow up to five evidence rounds. Other cases retain 4,500 and two rounds.
   These targets exclude confirmed cache reads. When main runs Astra, pass
   `--main-model` on T3 to use Antigravity Gemini 4 Neon as teacher.

## Route and scope

Use [routing](references/routing.md). Delegate by default for multi-file discovery,
diagnosis, non-trivial implementation, independent verification or review, and
two or more useful parallel slices. Even a small repo edit uses a workhorse.
Keep direct for self-contained answers and checks outside the repo.

Read curated `../poteto-mode/poteto-core.md` once (else
`../poteto-mode/SKILL.md`), relative to this skill or the resolver's
`poteto_style_reference`; apply it to every reply and final summary.
Use reviewed lessons and up to two `recommended_hstack_skills` for SUCCESS.
Give workers OBJECTIVE, numbered SUCCESS, CONTEXT, PATHS, NON_GOALS and VERIFY
with expected results, settled decisions and stop conditions. Map affected paths
to SUCCESS and owners. Freeze the brief with the [execution gates](references/execution-v5.md).

Default to direct assurance; use reviewed for material risk, uncertain acceptance
or requested review. Checkpoint long or resumed work via
[mission lifecycle](references/mission-lifecycle.md). For UI changes include
[UI/UX acceptance](references/ui-ux.md) screenshot checkpoints before work.

## Execute

1. Read the host runtime for [Codex](references/runtimes-codex.md),
   [OpenCode](references/runtimes-opencode.md) or [Copilot](references/runtimes-copilot.md).
   Run `node scripts/resolve-profile.mjs` with host, role, route, task class,
   complexity and run context. Infer worker `--signals` from paths and risks.
   T3 uses `--host t3 --provider-host codex`. Use the full returned binding.
   Load only returned components and relevant references. Exclude parent history.
   Use Codebase Memory for structure and impact and Context7 for current API facts.
2. Main alone dispatches the resolved worker or reviewer. Default to up to six ready independent workers concurrently.
   Honor explicit concurrency requests up to the host cap. Settle interfaces and use
   unique ownership and host-managed worktrees for parallel writes. Reconcile
   ambiguous starts and close finished or replaced agents.
3. Resume with new evidence and cumulative budgets. After two failed hypotheses,
   test their shared premise before bounded recovery. Availability failures
   follow [worker fallback](references/routing.md#worker-fallback). Workers
   return [DONE or TEACHER_REQUEST](contracts/worker.md); track unfinished
   criteria. Only main dispatches a teacher.
4. Verify each SUCCESS on the integrated snapshot and repeat the impact check.
   Reuse evidence only for unchanged task, revision, snapshot and check.
   Review against original requirements with a counterexample. Respect forbidden
   checks and mark missing proof UNKNOWN.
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
