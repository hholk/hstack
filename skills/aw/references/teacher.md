# Astra decision loop

Use the teacher as a **trigger-based escalation** — invoke it for genuine
architectural ambiguity, high-risk or irreversible security/data boundaries,
2-strikes failed hypotheses, or an explicit adversarial review request. Skip
the teacher when a capable main model already has a clear, bounded solution.
Preserve constraints and explicit user decisions. Execute settled requirements
directly.

## Judge the trade-off

Use the same criteria for every option, including keeping the current approach.
Try to refute the worker's strongest claim. Ask which caller, failure mode
or resource limit could invalidate the recommendation. Check security and data integrity,
failure and recovery behavior, peak throughput or tail latency, implementation
and maintenance effort, and CPU, memory, I/O or token cost. Apply explicit user
constraints first. Reject unsafe options. Pick the best practical balance for
the observed workload. Require comparable measurements before claiming a speed
or efficiency gain. If the result is uncertain, give main a preflight check that settles the consequential branch. Report only the material differences and residual risks.

## Prepare

Use `large` for changes that need coordinated decisions across write slices or
consequential choices across several boundaries. Main maps decisions and
dependencies to the planned write slices.
Main verifies the cheapest decisive fact directly or asks a read-only workhorse
to trace the affected boundary. A worker can also raise
[TEACHER_REQUEST](../contracts/worker.md). Check the brief and integrated result
for missed choices. Use `assessTeacherRequest`
in `scripts/teacher-state.mjs`. For MATERIAL_CHOICE require distinct alternatives,
the strongest evidence against the recommendation and a test that could disprove it.
No failed attempt is required. If a cheap check can settle a fact, do it first.
Ask the user for missing authority or preference. Continue unrelated work.

Initialize once. Put the returned core, [contract](../contracts/teacher.md)
and model instruction in that order. Keep this prefix byte-identical across
calls. Follow it with stable task constraints and the worker's case. Append
volatile IDs, remaining budget and deltas last. No log dumps, secrets, forked
history, repeated setup or filler to chase a cache hit. Do not send the full
skill, resolver JSON or this guide to Astra.

Use `teacher.astra.case_tokens` as a first-brief target. Allow about 800 tokens
for a narrow choice, 1,400 normally and 2,600 for a large change. Include
the real seam, relevant signatures, representative failing input, expected
output, and the strongest contrary observation where applicable. Anticipate
what Astra would ask. If proof needs more room, include it once. Skip empty
fields and do not manufacture alternatives.

```text
GOAL / SUCCESS: original constraint and observable outcome
D1: choice, consequence of error, deadline before dependent action
FACTS: observations, sources, repo coverage and gaps, baseline vs candidate if relevant
OPTIONS: viable A vs B, trade-off and strongest objection to the preferred one
UNKNOWN: what could flip the choice
FALSIFIER: smallest failing example and observable expected result
BUDGET: remaining Astra tokens and mode
```

Group choices with shared evidence under separate IDs. When main itself runs
Astra, pass `--main-model <model>` with `--host t3` so the resolver binds
Antigravity `gemini-4-neon` (`thought_level: "high"`) instead of deciding
inline. Otherwise main starts one isolated, tool-free teacher with the resolved
Astra binding. No forked history. Teacher decisions guide the worker. They never
authorize actions or alter scope.

## Ask and decide

1. For a large change, ask for decision-changing evidence before declaring a
   slice ready. Bundle facts that can be checked together. Revisit the next
   gap when the result changes or narrows the decision. For routine cases use
   FINAL as soon as the evidence supports it. Relay HUMAN_QUESTION through main
   only for user authority or intent and resume with the actual answer.
2. Use `acceptTeacherReply(state, reply, selection.teacher)`. Main evaluates
   TARGET, `reply.decisionChanging` from WHY, and `state.informationGain` from
   the previous result. Main can verify the fact directly or use
   `selectEvidenceWorker` to route a read-only evidence brief. Use fresh context
   for comparisons and conflicting evidence. Validate DONE and the source.
   Resume the same teacher thread with an EVIDENCE delta of about 200–500 tokens
   giving the ID, observation, source, exit status and remaining unknowns.
   Follow host rules for fresh calls. Replay only the stable prefix, compact case
   and relevant deltas when a new thread is required. Assume a cold cache on a
   provider switch. Treat cache hits as unknown without observed cache data.
3. Large cases allow five productive ASK rounds and seven teacher replies.
   Other cases allow two ASK rounds and four teacher replies. Both budgets
   include room for one ASK repair and FINAL. Allow one evidence repair. After each ASK, including the last
   permitted ASK, return its evidence. Request FINAL with the last reply or
   after the ASK limit, a repeated target or no gain. Mark all remaining
   consequential gaps and affected slices as blocked.
4. For large changes, aim to prepare about 85% of foreseeable implementation
   choices, including every consequential choice for a ready slice. The
   percentage guides preparation quality. Main checks completeness against
   the actual callers, behavior, data, ownership, failure cases and acceptance.
   Verify factual premises and select any consequential conditional branch
   before dependent writes. Record the decision, checked evidence, ordered
   edits and stop conditions in the existing worker brief. Use the
   [dispatch gate](execution-v5.md#bounded-dispatch-and-integration) for each
   proposed write batch. Continue independent ready slices and read-only probes.
5. The workhorse follows the ready brief, verifies it and drafts the result.
   Main checks acceptance independently. On a contradiction, pause the
   dependent work and return the failed prediction plus new evidence to the
   teacher. Resume writes with the newly verified instruction. Close any
   [snapshot session](teacher-inspection.md) after the decision exchange.

Example. A worker proposes client-side retry deduplication. Astra asks whether
the same operation can arrive from two clients. The worker reproduces two writes
under a shared operation ID. Astra picks server-side uniqueness and requires
concurrent replay to create one row while two distinct IDs still create two.

## Spend and availability

Resolve `--role teacher --route teacher` with complexity before dispatch; pass
`--main-model <model>` whenever main itself runs Astra so T3 resolves
Antigravity `gemini-4-neon` (`thought_level: "high"`). On follow-ups pass
`--astra-spent N` for cumulative gross Astra tokens and
`--astra-cached C` for confirmed cached input included in N. Carry these across
roles, retries and providers. Count cache writes as new input and reasoning
once in output. For example, 8,400 gross with 5,000 cache reads uses 3,400
of the planning target. The target is 9,000 for `large` and 4,500 otherwise.
Cached reads can still incur cost. If cache data
is missing, omit C and plan conservatively. Estimate if needed, keeping
measured usage unknown. The resolver is stateless.

With 1,200 or fewer tokens left, PREFER_FINAL favors a single precise decision.
Do not truncate essential context, skip a consequential choice, stop work or
ask the user for more tokens. A necessary question is still allowed. Even
above target finish the decision and record the overrun. An Astra main may
itself exceed the target. Preserve the user's main model.

For a confirmed availability failure on the unpinned default Astra teacher,
reconcile the original call, then resolve once with `--primary-failure` and the
observed allowlisted reason, e.g. `primary-http-429`. Use the separate Venice
Astra role only where host rules permit. Report the switch and verify native
metadata. When main runs Astra, Antigravity `gemini-4-neon` has no fallback to
Astra; an outage is `BLOCKED_ENVIRONMENT`. No switch on bad advice, auth
denial, missing permissions, model mismatch, ambiguous start or a pinned model.
A second failure is BLOCKED_ENVIRONMENT. Continue independent work and preserve
the decision gap. Never substitute a worker decision. Current hosts provide no
approved snapshot bridge.
