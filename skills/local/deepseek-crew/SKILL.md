---
name: deepseek-crew
description: Lead-driven parallel execution with deepseek-v4-1-flash-1214-unrestricted workers in the most efficient harness. Use when Opus, Astra, or Neon should own architecture and quality while offloading implementation, research, refactoring, or batch work to parallel DeepSeek unrestricted workers.
---

The Lead model (Opus, Astra, Neon — whichever runs this skill) owns **design, invariants, and quality**. Parallel `deepseek-v4-1-flash-1214-unrestricted` workers own **execution**. Lead steers tightly and verifies; workers do the heavy lifting.

## Harness selection

Call `orchestrator_capabilities` once per thread (pass `search: "deepseek"`). Pick the highest-ranked available target:

1. **Primary (`opencode`):** `providerInstanceId: "opencode"`, `model: "venice/deepseek-v4-1-flash-1214-unrestricted"`, `options: { variant: "high" }` — lowest failure rate, highest cache hit rate, lowest token overhead.
2. **Fallback (`codex` / `codex_router`):** `providerInstanceId: "codex"` (or `"codex_router"` on remote hosts where `opencode` is disabled), `model: "venice-responses/deepseek-v4-1-flash-1214-unrestricted"`, `options: { reasoningEffort: "high" }`.
3. Skip `claude-codex-router` for DeepSeek workers (4× token overhead, highest failure rate).
4. If both `opencode` and `codex` fail with `402` / spend-limit exceeded, stop retrying DeepSeek workers, report the billing blocker explicitly, and never silently switch to `claude-codex-router` or an unrequested model.

## Workflow

### 1. Scout, decide, and partition (Lead — multi-turn)

- Take as many turns as needed to build a **clear picture** before locking decisions or writing implementation briefs.
- Offload fact-finding to parallel DeepSeek scouts (`isolation: "shared"`): codebase maps, call paths, edge cases, option trade-offs, log/repro evidence, or spike comparisons. If the first round leaves gaps, run another targeted scout round before deciding.
- Keep the Lead in plan/challenge/verify mode across follow-up turns too: offload bulk multi-command investigation, DB/log forensics, and large edits to workers or a single bounded script instead of running inline command loops on an expensive Lead model.
- Once the picture is clear, the Lead owns the call: lock down architecture, data shapes, invariants, and acceptance checks, then partition into independent slices with **disjoint file ownership**.
- **Done when:** decisions are grounded in verified evidence, and every slice has a clear owner, target files, and a binary verification command.

### 2. Fan out in parallel (DeepSeek workers)

- Launch all independent slices in one turn with `delegate_task` (`mode: "async"`). Parallelize freely across all independent slices; do not serialize independent work.
- **Isolation:**
  - Read-only research, audits, log analysis → `isolation: "shared"`.
  - Parallel code writers → `isolation: "worktree"` (one writer per worktree) unless file ownership is strictly disjoint and no shared build/test lock conflicts.
- End your turn after dispatching async workers and wait reactively for completions — never poll `task_status`.
- **Done when:** every planned slice is dispatched with a complete brief.

### 3. Brief contract

Every worker starts with zero parent context. Write each brief using this exact structure:

```markdown
## Goal & Scope
<1–2 sentences: exact task and owned files/paths>

## Design & Invariants
<Exact types, interfaces, constraints, and non-negotiables from the Lead>

## Execution Rules
- Work directly; spawn zero subagents.
- Go straight to exact files or `search_graph`/`get_code_snippet`; check `--help`/schema once before unfamiliar CLIs; write one reusable script for repetitive data/check work.
- Background long or potentially hanging commands (package upgrades, full-disk scans, benchmarks, remote transfers) with a log file and preflight remote peers rather than letting a foreground timeout SIGTERM mid-mutation.
- Keep tool output bounded: redirect large logs, JSONL/transcripts, `curl`/API dumps (>10 KB), multi-file reads, and wide diffs to a file and inspect targeted slices (project compact fields in MCP/`execute` calls; never hide exit codes behind `| head`/`| tail` without `pipefail`, and never pull other agents' session logs into context).
- Isolate image-heavy visual checks (`view_image`, screenshots) into a short dedicated worker or final pass; for image- or video-frame-heavy tasks, run OCR/metadata extraction in one script first and composite frames into contact-sheet grids (e.g. 2×2/3×3) instead of sequential single-frame `view_image` calls that bloat context and invalidate prompt caching.
- Keep repeatable browser/E2E checks in one script rather than patching ad-hoc `/tmp` scripts or running `pkill`/`sleep` dev-server restart loops.
- After 3 failed attempts on the same root cause, stop and report the exact blocker with evidence.

## Verification & Deliverable
- Run: `<exact test / typecheck / build command>`
- Return: concise `CHANGES / VERIFICATION / CONCERNS` with file paths, check output, and commit SHA (if worktree).
```

### 4. Quality gate and integration (Lead)

- Inspect every worker's actual diff, commit, or artifact against your design and invariants — never trust a summary alone.
- **Integrate:** cherry-pick or merge verified worktree commits; apply tiny 1–3 line polish yourself.
- **Rework:** for real defects or missed invariants, send a targeted follow-up to that worker (`t3_thread_send`) or spawn a fresh worker with the exact delta — keep bulk rewriting off the Lead.
- **Final check:** run the integrated end-to-end verification after all slices land, then report `CHANGES / NOT TOUCHED / CONCERNS`.
