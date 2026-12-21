# Routing

Authoritative routing table, reached from SKILL.md.
First match wins.

| Case | Signal | Route | Load |
|---|---|---|---|
| `unclear_goal` | materially different outcomes remain plausible after the first prompt and available context | `human` | none |
| `irreversible` | required authorization or material user choice is missing | `human` | none |
| `architecture` | `MATERIAL_CHOICE` after inspecting viable alternatives, even when one is preferred | `teacher` | [`teacher.md`](teacher.md) |
| `evidence_gap` | material `MISSING_DECISIVE`, `CONFLICTING`, or `EXHAUSTED` after a useful probe | `teacher` | [`teacher.md`](teacher.md) |
| `hard_fix` | two distinct causal fixes failed and a material decision remains | `teacher` | [`teacher.md`](teacher.md) |
| `computer_use` | objective is operating a live GUI, app, or device | `computer-use` | [`workflows/computer-use.md`](../workflows/computer-use.md) |
| `tiny_local` | self-contained answer or non-repository check in one verified step with no material choice | `direct` | none |
| `completed_change` | independent validation required by risk, uncertainty or user | `review` | [`workflows/review.md`](../workflows/review.md) |
| `diagnosed_bug` | root cause is evidenced and a bounded fix or test slice remains | `fix` | [`workflows/fix.md`](../workflows/fix.md) |
| `known_change` | target state and verification are known, including multi-file edits | `implement` | [`workflows/implement.md`](../workflows/implement.md) |
| `unknown_bug` | observable discrepancy has an unknown cause and requires investigation | `diagnose` | [`workflows/diagnose.md`](../workflows/diagnose.md) |
| `read_only_map` | read-only discovery of structure, ownership, callers, or options | `explore` | [`workflows/explore.md`](../workflows/explore.md) |

Default to delegation for `explore`, `diagnose`, `fix`, `implement`, and
`review`. Send read-only discovery, multi-file edits, and isolated test or fix
slices to scoped subagents. Assign independent verification to an independent
reviewer. Main plans the scope, resolves ordinary technical decisions, integrates
results and verifies acceptance. Prefer a direct step only when it meets
`tiny_local` and the handoff would plainly cost more.

Every repo task includes a workhorse impact check, including a one-file edit.
Use the first assigned worker for this. A separate exploration turn is useful
only if scope is unclear. Reuse verified scope evidence within an unchanged
snapshot. A repo question needing fresh inspection goes to `explore`.

UI implementation keeps its implement/fix/review route; computer-use covers only
the live interaction phase. Apply [UI/UX acceptance](ui-ux.md) to the affected flow.

Recheck the human and teacher routes before dependent work and after a
failed prediction. For a known material choice without evidence, first dispatch
an explore or diagnose worker. Use [the decision loop](teacher.md) once the
facts are ready. Outages and slow progress alone do not justify a call.

At intake, extract the desired outcome, intended audience and one observable
success example from available context. When the answer would change what gets
built, ask the user one focused question with concrete alternatives and their
consequences. Record the answer in the brief. Skip confirmations of clear goals.
Continue independent read-only work. Reopen intent only on a new material conflict.

`HUMAN_DECISION_REQUIRED` concerns missing authority or a material user choice.
Reuse existing authorization. Ask one question for an independent missing choice;
a dependent decision tree may use Grilling only when requested by the user.

## Task class and completion

Set `task_class` to one of `bugfix`, `feature`, `refactor`, `diagnosis`, `review`,
`research`, `ui`, `release`, `ops`, `docs`, `architecture`, or `unknown`. Choose
the class from the task's objective and the route from the first matching signal above.

After verification, write the final summary in Poteto style and use
[curated Animatic](hstack.md#curated-animatic) for every completed task,
including `assurance: "reviewed"`, user-visible UI changes, pull-request
deliverables, or an explicit request. Hand the verified video to the user and
report missing tools as a blocker. Short direct tasks also include a concise
`ketchup`-style outcome and verification proof.

## Delegation and early advice

Give each worker a complete result and its settled prerequisites. For large
changes, verify teacher preparation and run the dispatch gate before each write
batch. Keep read-only evidence probes and independent ready slices moving while
dependent choices are open. Dispatch parallel slices once their interfaces and
write ownership are independent. A second reviewer needs a distinct check, hypothesis or evidence
source. Judge the result against the evidence.

Map each independent outcome to a numbered success criterion. Send only the
relevant inputs, exact writable paths (empty for review), settled interfaces,
dependencies, exclusions, stop condition and one reproducible check with its
expected result. Require paths, exit status, observed result and remaining gaps.
Schedule ready work in waves, up to six by default within the live host cap.
Keep shared integration files with main. Start dependent work when its inputs
are verified. Collect each result before reassigning its scope.

After two no-progress hypotheses, test their shared premise before another fix.
Keep the user’s model constraints and the cumulative budget on every route.

## Worker fallback

For a default worker only, use the resolver's `fallback.reasons` allowlist.
Require provider evidence of model unavailability, exhausted spend, rate
limiting or outage. For example, on a confirmed 429 re-run the original
resolver invocation once with `--primary-failure primary-http-429`.
Reconcile or cancel the first task before replacing it. Keep the same scope,
read/write permissions and remaining budget. Report the reason, primary model
and selected Terra binding. Verify actual execution from native metadata.
Stop on a second failure, missing capability, auth denial, ambiguous state or
model mismatch. Never switch for technical errors, failing tests or poor
answers. Preserve explicit user models (`--model` or `--explicit-model-request`).
Always follow host dispatch restrictions. If the host forbids substitution,
report the unavailable binding instead.
