# Hstack within AW

## Discover before dispatch

Main reads `poteto_style_reference` once per session (curated core, then full if
absent), or `../../poteto-mode/poteto-core.md` relative to this file. Apply its
plain, outcome-first style to every reply, including the final summary. Keep
invocation flags intact.

Derive short `--signals` from the requested outcome, affected filenames and
observed failure modes. Never pass raw prompts, secrets or logs. For example,
use `--signals AGENTS.md` for instruction edits or `--signals ui-race,async-flags`
for a stale callback. No user interview, extra model call or second dispatch.
Use the normal resolver again at the next dispatch if new evidence changes risk.

The resolver checks the installed Hstack manifest or flat skill lock, matching
catalog policy, frontmatter and host invocation flags. It ranks route and class,
specific triggers and overlapping metadata terms. Plain exploration needs no
research skill. Request `research` for a research deliverable and `pr-body` for
a PR description. Missing metadata means no automatic match. Manual skills
require explicit invocation. Honor named skills separately from this shortlist.
Check available project `verify-*` methods for the affected behavior under the
same invocation rules. Never install a skill to fill an optional gap.

## Worker handoff

Treat `recommended_hstack_skills` as candidates. Skip a method if it repeats
the brief or cannot change a check, implementation choice or failure probe.
Default to zero or one. Use two only for independent risks. Name each applied
skill once. The workhorse reads the selected source once on demand and applies
only the compatible method. Reuse an already verified instruction when available.

Before freezing the brief, tie each hint to an existing SUCCESS. Use
`skill_hints` with `skill`, `criterion_id` and one `instruction` (≤240 characters).
Example for SUCCESS 2 with `implicit-state-machine` — resolve the old request
after the new one and verify that the latest result stays visible. Include a
source path only when needed. Keep the stable prompt prefix. Send only deltas
on resume. Astra receives decisive evidence, never the catalog or skill text.
Report the observed result with its criterion. A suggestion alone earns no credit.

## Resolve conflicts before acting

Host rules, user constraints and project instructions prevail. AW owns bindings,
budgets, delegation, scope and acceptance. Ignore nested orchestration, implicit
setup, unrequested artifacts, mandatory commits and demands for extra tests or
approvals. Never widen permissions. Keep heavy workflows opt-in. Honor limits
on verification and leave missing proof unknown. Explain material conflicts and
ask only for unresolved user decisions. Resume from the mission snapshot and
live evidence. Use `mission-state-cli.mjs export-tsv` for a requested decision trail.

## Curated Animatic

Animatic is **opt-in**: run `../../animatic/SKILL.md` (relative to this file),
the toolchain config, `MEDIA.md`, and `scripts/build-media.mjs` only on an
explicit user request or for a requested PR/UI demo. Never treat Animatic as
mandatory on every completed task, and never report missing Animatic tools as a
task blocker. Post only when authorized.

## Escalate repeated problems

Record applied hints with `usage.mjs attest --skill-hint <skill>:<first_pass>:<rework>`
using `yes`, `no` or `unknown` from checks and repairs. Compare like tasks in
`usage.mjs operating`, including comparable no-hint cases where observed.
Selection bias prevents causal claims. Never optimize for the number of skills.
Use [operating learning](operating-learning.md) for drift and one reversible trial.

Respect invocation rules for repeat mistakes (`correct`, `principle-encode-lessons-in-structure`),
tool friction (`h-retro`) and judgment gaps (`reflect` on explicit user request).
For the full spec-to-tickets flow (`grill-with-docs` → `to-spec` → `to-tickets` →
default DeepSeek 1214 Unrestricted worker frontier → `h-code-review`), see
[tickets](../workflows/tickets.md).
