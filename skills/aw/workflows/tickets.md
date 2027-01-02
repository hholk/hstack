# Spec-to-tickets workflow (DeepSeek worker frontier)

Use for multi-ticket features, new project slices, or when the user asks to run
the full planning-to-implementation workflow (`grill` → `spec` → `tickets` →
worker execution → `h-code-review`). Keep bounded single-slice edits on `direct`
instead.

## 1. Plan in one unbroken main session

Keep intake, spec, and ticket splitting in the same main context so every
decision carries forward before any worker starts:

1. **Grill open decisions:** Use `grill-with-docs` (or `grill-me` / `grilling`
   when no ADRs or glossary updates are needed) to settle product, UX, and
   technical choices before writing code.
2. **Model boundaries (when needed):** Use `domain-modeling` or
   `codebase-design` to lock down terminology, deep modules, and seams.
3. **Spec and tickets:** Run `to-spec` to capture the agreed outcome, then
   `to-tickets` to split it into vertical tracer-bullet tickets with explicit
   blocking edges, exact writable `PATHS`, and a concrete `VERIFY` command per
   ticket.

Keep main in plan/integrate/verify mode: offload bulk multi-file discovery and
implementation to workers rather than running long inline command loops on main.
Do not dispatch write workers until the ready frontier's interfaces and
acceptance checks are settled.

## 2. Dispatch ready tickets to the default DeepSeek worker

Work the ticket graph frontier by frontier (all blockers integrated and
verified):

1. Resolve the default worker with `node scripts/resolve-profile.mjs` for the
   active host:
   - **Primary (`opencode`):** `venice/deepseek-v4-1-flash-1214-unrestricted` (`medium`)
   - **Fallback (`codex` / `codex_router`):** `venice-responses/deepseek-v4-1-flash-1214-unrestricted` (`medium`)
   - Never route tickets to free mirrors (`opencode/deepseek-v4.1-flash-free`) or
     `claude-codex-router`. Preserve explicit user model choices. If both
     `opencode` and `codex` fail with `402`/spend-limit exceeded, stop retrying
     DeepSeek, report the billing blocker explicitly, and follow
     [worker fallback](../references/routing.md#worker-fallback).
2. For each ready ticket, construct a fresh, self-contained worker brief with
   no parent history: `OBJECTIVE`, numbered `SUCCESS`, `CONTEXT` (ticket +
   relevant spec excerpt), exact `PATHS`, `NON_GOALS`, `VERIFY`, settled
   decisions, and stop conditions. Include a `skill_hints` entry only when a
   specific method changes a check or implementation choice.
3. Dispatch all ready independent tickets in parallel up to the live host cap,
   then wait reactively for completions (never poll). Parallel writers require
   disjoint `PATHS` and isolated host-managed worktrees (`isolation: "worktree"`).
4. Inside each ticket, follow [`implement.md`](implement.md) (`SEAM -> RED ->
   MINIMAL CHANGE -> GREEN` where a cheap public seam exists; targeted probe
   for docs/config). Workers return `DONE` or `TEACHER_REQUEST` per
   [`contracts/worker.md`](../contracts/worker.md).
5. If a worker hits two no-progress failures on the same root cause or returns
   `TEACHER_REQUEST`, pause dependent tickets on that branch, settle the shared
   premise (escalating to [teacher](../references/teacher.md) only on real
   triggers), and redispatch with a corrected brief.

## 3. Integrate, review, and close out (main)

1. Integrate completed frontier tickets and rerun each ticket's `VERIFY` check
   on the integrated snapshot before unlocking dependent tickets.
2. After the final frontier passes, run `h-code-review` on the integrated diff
   against the spec and repository standards (use an independent review pass
   for high-risk or multi-slice changes).
3. Close with `usage.mjs attest` (for delegated/strict runs) and a Poteto
   outcome-first summary listing verified results and remaining gaps.
   `animatic` stays opt-in.
