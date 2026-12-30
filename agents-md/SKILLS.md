# Skills & Orchestration Router (`SKILLS.md`)

On-demand discovery map for `~/Projects/agents-md/AGENTS.md`. Active skill catalog: `~/install/catalog/catalog.json` (hstack release: `~/.local/share/hstack-releases/current/skills`). Only load skills enabled in the catalog or explicitly requested. On hosts without the catalog (VPS), use only the skills the harness lists.

## Multi-Agent Orchestration: AW v9 (`aw`)

- **When (opt-in):** True multi-slice or cross-repo coordination, independent review that warrants a separate agent, or explicit `/aw` / `$aw`. Skip for trivial multi-file reads, single-slice edits, and ordinary tasks that do not need multi-agent orchestration.
- **How:** Read `aw/SKILL.md` and resolve default host, role, and route bindings dynamically via `node scripts/resolve-profile.mjs`. Honor explicit model choices for the active task. Record standing user-approved outage fallbacks with their trigger and scope.
- **Pattern:** Main owns routing, integration, and acceptance; Teacher resolves material technical choices before dependent writes; Workers execute scoped slices (`OBJECTIVE / SUCCESS / CONTEXT / PATHS / NON_GOALS / VERIFY`).
- **Evidence closeout:** Apply `poteto-mode/poteto-core.md` for outcome+proof summaries; run `animatic` only when visual/PR/UI evidence is needed or explicitly requested.

## Hstack Workflow Router

Load the matching skill only when the branch applies (heavy skills are opt-in; do not chain unasked). Skills marked `disable-model-invocation` run only when the user asks for them:

| Need | Skill |
|---|---|
| Unsure which engineering flow fits | `ask-matt` (router) |
| Stress-test a plan or spec before coding | `grill-me` / `grilling` / `to-spec` |
| Reproduce and isolate a hard bug or regression | `diagnosing-bugs` / `implicit-state-machine` |
| Behavior-driven vertical slices | `tdd` |
| Module boundaries, deep modules, terminology | `codebase-design` / `domain-modeling` |
| Throwaway sanity-check prototype | `prototype` |
| Review changes against standards + spec | `h-code-review` |
| Primary-source research saved to repo | `research` |
| Frontend landing/product UI (anti-slop) or faux UI demos | `design-taste-frontend` |
| Narrated video tour / PR visual evidence (only when visual/PR/UI evidence is needed or requested) | `animatic` |
| Writing/editing `AGENTS.md`, `CLAUDE.md`, or skills | `writing-for-agents` |
| Concise evidence-first prose & engineering judgment | `poteto-mode` (`poteto-core.md`) |

## Hstack Principles (`principle-*`)

Consult directly from `~/.local/share/hstack-releases/current/skills/` when a specific tension arises:
- **State & boundaries:** `principle-model-the-domain`, `principle-boundary-discipline`, `principle-type-system-discipline`
- **Simplicity & scope:** `principle-laziness-protocol`, `principle-subtract-before-you-add`, `principle-minimize-reader-load`, `principle-guard-the-context-window`
- **Diagnosis & fixes:** `principle-fix-root-causes`, `principle-attack-the-premise`, `principle-migrate-callers-then-delete-legacy-apis`
- **Reliability & proof:** `principle-make-operations-idempotent`, `principle-prove-it-works`, `principle-test-behavior-not-implementation`, `principle-explain-the-number`
