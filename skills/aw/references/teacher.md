# Astra decision loop

Use the teacher before committing to a material technical choice, including
when the workhorse already prefers a solution. Preserve constraints and explicit
user decisions. Execute settled requirements directly.

## Judge the trade-off

Use the same criteria for every option, including keeping the current approach.
Try to refute the worker's strongest claim. Ask which caller, failure mode
or resource limit could invalidate the recommendation. Check security and data integrity,
failure and recovery behavior, peak throughput or tail latency, implementation
and maintenance effort, and CPU, memory, I/O or token cost. Apply explicit user
constraints first. Reject unsafe options. Pick the best practical balance for
the observed workload. Require comparable measurements before claiming a speed
or efficiency gain. If the result is uncertain, give the worker a test and
conditional decision. Report only the material differences and residual risks.

## Prepare

The workhorse traces the actual boundary, checks the cheapest decisive fact and
returns [TEACHER_REQUEST](../contracts/worker.md). Main also checks the brief and
the integrated result for decisions the worker missed. Use `assessTeacherRequest`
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
for a narrow choice, 1,400 normally and 2,200 for a complex boundary. Include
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

1. Prefer FINAL immediately. For a testable unknown, Astra specifies the test
   and both actions in advance. The worker follows the observed branch without
   a round trip. If a probe cannot be specified safely, ASK for the related
   facts together, with one decision ID, expected evidence and stop condition.
2. Use `acceptTeacherReply(state, reply, selection.teacher)`. Main evaluates
   `reply.target` from TARGET and `reply.decisionChanging` from WHY and sets `state.informationGain` from the
   previous result. Use `selectEvidenceWorker` for inspect, reproduce or verify.
   Comparisons or conflicts need a fresh read-only worker. Validate DONE.
   Resume the same teacher thread with EVIDENCE, generally 200–500 tokens,
   including ID, observation, source, exit and remaining unknowns. Follow host
   rules for fresh calls. Replay only the stable prefix, compact case and
   relevant deltas when a new thread is required. Assume a cold cache on a
   provider switch. Never infer a hit from thread reuse.
3. Normally use zero or one ASK. Allow at most two ASK rounds per case and
   four teacher replies including one ASK repair and FINAL. Allow one evidence repair.
   Only a new contradiction that can reverse the decision justifies a second
   round. On repetition or no gain request FINAL once, with explicit branches
   or a safe reversible default. If that fails, use prior authorized branches
   and continue independent work. Leave only the genuinely undecided action
   open. Relay HUMAN_QUESTION through main and resume with the actual answer.
4. Record each FINAL with its assumptions and falsifier in the existing brief
   or mission. Close any [snapshot session](teacher-inspection.md). Send only
   the relevant decision to the worker. Require a check that distinguishes the
   chosen behavior from the rejected alternative. The workhorse implements,
   verifies and drafts the result. Main checks acceptance independently.
   On contradiction, pause dependent work and return the failed prediction
   plus the new observation to Astra. Do not retry the same premise.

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
of the 4,500 planning target. Cached reads can still incur cost. If cache data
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
