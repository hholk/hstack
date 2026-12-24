# AW v9 · Tiered multi-agent orchestration

AW is an optional, tiered native subagent orchestration skill for Codex and
OpenCode (including T3 provider delegation backed by either host). Invoke it
with `$aw` or `/aw`.

- **Default (`lite` / on-demand):** Handle bounded single-slice repo edits and
  self-contained checks directly. Delegate only when genuinely useful — ≥2
  independent parallel write slices, context/cost-offload to the workhorse,
  large multi-file discovery, or independent review for high risk.
- **Strict (`$aw strict` / large multi-slice / audited runs):** Full
  `resolve-profile.mjs` binding, frozen v2 briefs, execution gates, mission
  checkpoints, and usage telemetry.

If the initial request leaves materially different goals open, main asks one
focused question and continues independent discovery.

Astra 6.3 (or Antigravity Gemini 4 Neon when main itself runs Astra) is used as
a **trigger-based escalation** for genuine architectural ambiguity, high-risk
or irreversible security/data boundaries, 2-strikes failed hypotheses, or
explicit adversarial review — not for routine bounded decisions. The workhorse
measures, implements, and verifies delegated slices. Main owns integration and
acceptance. See the [decision loop](references/teacher.md).

For large changes, the teacher prepares about 85% of foreseeable choices and
resolves every consequential choice before the affected write slice starts.
Main verifies the evidence and freezes concrete instructions, checks and stop
conditions. Workers implement ready slices and report material contradictions.
Large teacher cases plan for 9,000 tokens excluding confirmed cache reads and
allow up to five evidence requests. Ordinary cases retain 4,500 tokens and two
requests. These are planning targets. Use `node scripts/usage.mjs teacher` to
inspect observed usage and gaps.

AW v9 discovers installed Hstack methods from route, task class and short
observations (e.g. `--signals SKILL.md` or `--signals ui-race,async-flags`).
It returns up to two eligible worker suggestions and skips manual-only skills.
The workhorse applies the useful checks and reports evidence per criterion. Operating learning
uses route rollups, recorded hint outcomes and one reversible active trial.
Use [Hstack guidance](references/hstack.md) for selection and
[operating learning](references/operating-learning.md) for evidence and trials.

## Requirements

- A supported host: Codex, OpenCode, or a T3 provider built on either.
- Node.js with ES module support.
- The host's native agent and subagent capabilities.
- Network access only when the selected model provider requires it.

Copilot is present in the repository, but its DeepSeek 1017 binding is currently
unsupported. AW stops with `BLOCKED_ENVIRONMENT` instead of substituting another
model.

## Install

From this directory, check the profiles for one host:

```sh
node scripts/install-agents.mjs --host opencode
node scripts/install-agents.mjs --host codex
```

The check reports drift without changing files. After reviewing the exact
targets, install with:

```sh
node scripts/install-agents.mjs --host opencode --apply
node scripts/install-agents.mjs --host codex --apply
```

The installer refuses implicit multi-host writes and never silently overwrites
user-edited profiles. Reload or restart the host after installation, then probe
one child and confirm the native provider and model metadata.

See [references/setup.md](references/setup.md) for installation details and
[references/smoke-v5.md](references/smoke-v5.md) for smoke checks.

## Use

Invoke the skill by name or through the bundled command:

```text
$aw implement the requested change and verify it
/aw review the current branch
```

AW freezes a brief before dispatch:

```text
OBJECTIVE | SUCCESS | CONTEXT | PATHS | NON_GOALS | VERIFY
```

`SUCCESS` contains numbered, falsifiable criteria. `VERIFY` names the command
used to prove the result. The main agent integrates the worker's output and
checks every criterion against the final artifact; a worker's `DONE` is not
acceptance by itself.

Useful explicit modes:

```text
$aw research
$aw learn
```

Controlled research is opt-in. Operating learning runs at task-end when enabled;
`$aw learn` invokes the same bounded, reversible loop explicitly.
See [operating learning](references/operating-learning.md).

## Routing

The first matching route wins:

| Situation | Route |
| --- | --- |
| The goal, authorization or a material user choice needs clarification | `human` |
| Trigger-based escalation: genuine high-risk ambiguity, 2-strikes failure, or explicit review | `teacher` |
| Live GUI or device interaction is required | `computer-use` |
| Self-contained answer, one-step check, or bounded single-slice repo edit | `direct` |
| A completed change needs independent evidence | `review` |
| Root cause is proven | `fix` |
| Desired state and verification are known | `implement` |
| A bug's cause is still unknown | `diagnose` |
| Read-only structure, ownership, or caller question | `explore` |

The authoritative table and load paths are in
[references/routing.md](references/routing.md).

## Roles

| Role | Purpose | Model |
| --- | --- | --- |
| Main agent | Owns the objective, integration, and acceptance | Host default |
| Worker / Reviewer on Codex and OpenCode | Implementation, investigation, review and GUI | Venice DeepSeek V4.1 Flash 1214 medium (never free mirrors) |
| Worker fallback | Confirmed availability failures on unpinned routes | Terra medium |
| Teacher | Material technical decisions, no tools | Codex Astra 6.3 (Venice Astra 6.3 fallback); Antigravity Gemini 4 Neon (`thought_level: "high"`) on T3 when main itself runs Astra |

Install through Hstack for Poteto and optional Animatic. AW applies Poteto
style to its final summary; curated Animatic is opt-in (explicit user request or
requested PR/UI demo), never mandatory on every task.
For UI work, use the [UI/UX acceptance reference](references/ui-ux.md).
Cheap-model token share is descriptive.

Exact host bindings and confirmed-failure fallback rules are defined in
`prompts/profiles.json` and the corresponding runtime reference.

Main alone dispatches or resumes agents. Ready independent workers run
maximally in parallel up to the live host cap.
Writers have unique file ownership. Parallel writers use isolated worktrees and
a separate integration check.

Resolve a profile from the absolute skill directory:

```sh
node scripts/resolve-profile.mjs \
  --host codex \
  --role worker \
  --route implement \
  --task-class feature \
  --complexity small
```

Use `--host opencode` for OpenCode. The resolver returns the prompt components,
model binding, budgets, effective policy and Hstack recommendations for the task.
Use `usage.mjs operating` and `usage.mjs doctor` to inspect sanitized evidence.

## Verification

Run the repository test suite:

```sh
npm test
```

For a task handled by AW, the narrowest useful acceptance command is the
`VERIFY` command in the frozen brief. Missing or inconclusive evidence stays
`UNKNOWN`; it is never reported as `PASS`.

## Repository layout

| Path | Contents |
| --- | --- |
| `SKILL.md` | Skill entry point and execution rules |
| `references/` | Routing, host runtimes, policy, telemetry, and setup |
| `workflows/` | Route-specific procedures |
| `agents/` | Generated native profiles for each host |
| `contracts/` | Worker and teacher response formats |
| `prompts/` | Prompt profiles and model-specific instructions |
| `scripts/` | Resolver, installer, gates, telemetry, and tests |
| `playbooks/` | Versioned execution policy recipes |
| `integrations/` | OpenCode lifecycle and usage adapters |
| `LESSONS.md` | Historical operating lessons |

## Documentation

- [Routing](references/routing.md)
- [Codex runtime](references/runtimes-codex.md)
- [OpenCode runtime](references/runtimes-opencode.md)
- [Effective policy](references/policy-v5.md)
- [Execution gates](references/execution-v5.md)
- [Run context](references/run-context.md)
- [Teacher loop](references/teacher.md)
- [Learning rules](references/learning-v5.md)
- [Autoresearch](references/autoresearch.md)
