---
name: efficient-agents-md
description: Ongoing nightly or on-demand token-efficiency and harness optimization using $deepseek-crew. Audits T3 Code statev2.sqlite and codex-router usage-events.jsonl, diagnoses real cost and cache-miss drivers, and opens a reviewed PR in hholk/hstack for agents-md and skill improvements.
---

Continuously tighten `agents-md`, `hstack` skills, and harness/router settings from real session telemetry. Runs as a Lead-driven `$deepseek-crew` workflow: parallel DeepSeek unrestricted workers do forensic extraction and auditing; the Lead (Opus, Astra, Neon) challenges every finding and gates quality.

## Workflow

### 1. Collect telemetry (one deterministic script)

Run a single read-only script covering the target window (default: last 24 hours; override if specified):

- **T3 Code (`~/.t3/userdata/statev2.sqlite`, `mode=ro`):** top sessions by **uncached input + output** (never rank by raw cached totals alone; also report `cacheCreationTokens` and turns with `usageStatus: unavailable` so real spend is not hidden), turn count, compactions, interrupts, failed commands, `view_image` / CUA screenshot volume, oversized MCP/`execute`/command payloads (`>30 KB`), and sleep/polling loops.
- **Router (`~/.codex/codex-router/usage-events.jsonl`):** real `$` cost breakdown by model/provider, `promptPrefixHash` cache-miss clusters (large requests with low cache hit, including `imageReferencesSeen`/`imageReferencesDropped` prefix invalidation, separating `thread/sample` automation calls from user turns), `402`/`500`/`502`/`modelNotFound`/`emptyCompletionUnrepairable` bursts, and max context per call.

Write compact digests to a scratch folder. If no material cost spike, cache-miss cluster, or recurring waste pattern exists in the window, stop and report `NO_ACTION`.

- **Done when:** exact window metrics and top 3–5 forensic targets are written to disk, or `NO_ACTION` is confirmed.

### 2. Forensic audit via `$deepseek-crew` (parallel scouts)

Follow [`deepseek-crew`](../deepseek-crew/SKILL.md):

- Dispatch parallel `deepseek-v4-1-flash-1214-unrestricted` workers (`opencode` primary, `codex`/`codex_router` fallback, `isolation: "shared"`) — one worker per top waste session or cache-miss cluster. If both `opencode` and `codex` fail with `402` / spend-limit exceeded, complete the read-only forensic extraction directly via one deterministic script and record the `402` blocker in the closeout approval checklist (never silently switch to an unrequested model).
- Each worker returns: root cause with exact command/event counts, why the model or harness drifted, and a concrete candidate fix.
- **Done when:** every targeted session/cluster has an evidence-backed root cause.

### 3. Challenge and layer-classify (Lead)

Challenge every candidate fix before accepting it:

- **Reject prompt theater:** never add numeric call counters, shell pipes that hide exit codes (`| head`/`| tail` without `pipefail`), or rules that contradict T3 orchestration rules.
- **Prune before adding:** keep `agents-md/AGENTS.md` short and high-signal; cut stale or redundant lines when adding new ones.
- **Assign each surviving fix to its right layer:**
  1. **`agents-md/` (`hholk/hstack`):** qualitative planning/delegation defaults only.
  2. **`skills/local/` (`hholk/hstack`):** workflow, brief-contract, or tool-routing improvements.
  3. **Harness / `codex-router` / T3 Code:** technical limits (`autoCompact`, `limit.input`, `tool_output_token_limit`), hooks, prefix-stability fixes, and circuit breakers.

### 4. Safe delivery (PR only — zero silent prod mutations)

- For `agents-md/` and `skills/local/` changes: check open `efficient-agents-md` PRs first to avoid silent duplication, create a branch in a clean `hholk/hstack` checkout, update `skills-manifest.json` / `UPSTREAMS.lock.json` if skills changed, run the full `hstack` verification suite (`test-build-skills.py`, `verify-aw.py`, `test-sync-release-links.py`, `test-stageshow-gate.mjs`), and open a PR with before/after metrics and rollback steps.
- Never silently merge, restart shared services (`codex-router`), or mutate live `~/.codex`/`~/.t3`/`~/.config/opencode` configs during an unattended nightly run — list those as a concise approval checklist in the PR and closeout.
- Return `CHANGES / NOT TOUCHED / CONCERNS` with PR link (if opened) and top metrics.
