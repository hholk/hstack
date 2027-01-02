---
name: aw
description: Optional multi-agent orchestration (AW v9) for parallel slices, workhorse offloading, or independent review. Skip AW ceremony for bounded changes the main model can handle directly.
---

# AW v9 · Tiered multi-agent orchestration

State AW v9 and the tier/route once. Preserve the user's main model, host rules, and explicit model choices. Main owns routing, integration, and acceptance. After the first prompt, if plausible goals differ, ask the user one focused question and continue independent discovery.

Default workhorse: Venice DeepSeek V4.1 Flash 1214 Unrestricted (never free mirrors like `opencode/deepseek-v4.1-flash-free`). Teacher: Codex Astra 6.3 (Venice Astra 6.3 fallback), or Antigravity Gemini 4 Neon when main itself runs Astra.

## Two tiers

- **Default (`lite` / on-demand):** Handle bounded single-slice repo edits and self-contained checks directly (`direct`). Escalate to AW delegation only when genuinely useful: ≥2 independent parallel write slices, context/cost-offload to the workhorse, large multi-file discovery/edits, or independent review for high risk. Use [routing](references/routing.md) to pick a route.
- **Strict (`$aw strict`, large multi-slice, or audited runs):** Run the full pipeline below with `resolve-profile.mjs`, frozen v2 briefs, [execution gates](references/execution-v5.md), [mission lifecycle](references/mission-lifecycle.md) checkpoints, and full telemetry.

## Spec-to-tickets workflow

For new project slices or multi-ticket features, follow [tickets](workflows/tickets.md): run `grill-with-docs` (or `grill-me`) → `domain-modeling`/`codebase-design` (when needed) → `to-spec` → `to-tickets` in one unbroken main session, dispatch each ready ticket frontier in parallel to the default DeepSeek 1214 Unrestricted worker (fresh context, disjoint `PATHS`, `isolation: "worktree"`), integrate and verify on main, then close with `h-code-review`.

## Four core invariants

1. **Parallel write safety:** Settle interfaces first; enforce unique path ownership and host-managed worktrees before parallel writes.
2. **Falsifiable verification:** Verify each `SUCCESS` with a concrete `VERIFY` check on the integrated snapshot; mark missing proof `UNKNOWN`.
3. **2-strikes premise check:** After two failed hypotheses, test their shared premise before another fix attempt.
4. **Trigger-based second opinion:** Escalate to the [teacher](references/teacher.md) (or an independent reviewer) only on real triggers — 2-strikes failures, high-risk/irreversible architectural or security/data boundaries with genuine ambiguity, or explicit user request. Skip it when main already has a clear, bounded solution.

## Execute (delegated / strict)

1. Read the host runtime ([Codex](references/runtimes-codex.md), [OpenCode](references/runtimes-opencode.md), or [Copilot](references/runtimes-copilot.md)) and run `node scripts/resolve-profile.mjs` with host, role, route, task class, complexity, and inferred `--signals` (on T3 add `--host t3 --provider-host codex`; when main runs Astra add `--main-model`). Load only returned components and relevant references; exclude parent history. Use Codebase Memory for structure/impact and Context7 for current API facts when useful and cheaper.
2. Main alone dispatches resolved workers/reviewers, maximizing parallel dispatch of ready independent slices up to the live host cap. Give workers `OBJECTIVE`, numbered `SUCCESS`, `CONTEXT`, `PATHS`, `NON_GOALS`, `VERIFY`, settled decisions, and stop conditions (plus [UI/UX acceptance](references/ui-ux.md) for UI changes). Workers return [DONE or TEACHER_REQUEST](contracts/worker.md); only main dispatches a teacher.
3. On a teacher trigger, initialize once with stable constraints (9,000 tokens / 5 rounds for `large`; 4,500 / 2 otherwise, excluding confirmed cache reads). Availability failures follow [worker fallback](references/routing.md#worker-fallback).
4. Close delegated/strict runs with `usage.mjs attest` under the observed run ID, recording decisions via [run context](references/run-context.md), [telemetry](references/telemetry.md), `usage.mjs teacher`, and `usage.mjs operating --summary` ([operating learning](references/operating-learning.md)). Workers never modify AW or delegate.

## Completion summary and animatic

Read curated `../poteto-mode/poteto-core.md` once (else `../poteto-mode/SKILL.md`), relative to this skill or `poteto_style_reference`. Apply its outcome-first style to the final summary and mention up to two relevant `recommended_hstack_skills` when used. Curated Hstack `animatic` is **opt-in** only (explicit user request or requested PR/UI demo) — never mandatory on every task and never a blocker if tools are missing.
