# AW v8 · Astra decisions, workhorse execution

AW is a native subagent supervision skill for Codex and OpenCode, including
T3 provider delegation backed by either host. Invoke it with `$aw` or `/aw`.
If the initial request leaves materially different goals open, main asks one
focused question and continues independent discovery. Every repo task uses a
workhorse to trace impact across the repository. Systemic changes require
evidence for each affected path and a final check for missed consumers.

Astra 6.3 challenges assumptions and compares security, peak performance,
robustness, pragmatism and resource efficiency before consequential choices.
The workhorse measures, implements and verifies. Main owns integration and
acceptance. See the [decision loop](references/teacher.md).

The goal is **99.9% of Astra 6.3 quality** with a planning target of **4,500
Astra tokens per task excluding confirmed cache reads**. This soft target
never prevents an essential decision. Compare blind, identical
task/snapshot/check pairs against full Astra 6.3. Report the fraction of
Astra-passing cases AW also passes, sample size, uncertainty, regressions,
unknowns and spend. A critical regression blocks promotion. Offline routing
tests cannot establish parity. Use `node scripts/usage.mjs teacher` to see
gross totals, cache reads, new input, output and gaps. Keeping the current main on Astra can exceed the
target even with zero teacher calls.

AW v8 discovers installed Hstack methods from route, task class and short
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
| A material technical choice is ready for decision | `teacher` |
| Live GUI or device interaction is required | `computer-use` |
| Self-contained answer or one-step check outside a repository | `direct` |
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
| Worker / Reviewer on Codex and OpenCode | Implementation, investigation, review and GUI | Venice DeepSeek V4.1 Flash 1214 (never free mirrors) |
| Worker fallback | Confirmed availability failures on unpinned routes | Terra medium |
| Teacher | Material technical decisions, no tools | Codex Astra 6.3 (Venice Astra 6.3 fallback); Antigravity Gemini 4 Neon (`thought_level: "high"`) on T3 when main itself runs Astra |

Install through Hstack for Poteto and curated Animatic. AW uses Animatic for
reviewed work, user-visible UI changes, PR deliverables and explicit requests.
Short direct non-UI work gets a concise outcome and verification summary.
For UI work, use the [UI/UX acceptance reference](references/ui-ux.md).
Cheap-model token share is descriptive.

Exact host bindings and confirmed-failure fallback rules are defined in
`prompts/profiles.json` and the corresponding runtime reference.

Main alone dispatches or resumes agents. The default is up to six independent
workers at once. Explicit concurrency requests can go up to the host cap.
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
