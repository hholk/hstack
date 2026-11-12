---
name: implicit-state-machine
description: "Investigate one client-side flow whose state is spread across flags, effects, or async callbacks. Use when a frontend workflow may have invalid combinations or races and the user wants evidence, an explicit state model, and a proposed architecture rather than a speculative rewrite."
---

# Implicit State Machine

Turn one frontend flow from implicit state into a small explicit model. Work in **investigation and proposal** mode unless the user explicitly asks to implement the change. The deliverable is a defensible fix proposal grounded in the running application's source.

## 1. Pick and bound one flow

Start from the user's named screen or workflow. Define the flow in one sentence and list its entry point, terminal outcomes, and the files allowed in scope. If no flow is named, choose one concrete client-side workflow with meaningful local state and state-free paths ruled out. Do not survey the whole frontend or change multiple flows.

Prefer a flow likely to expose state pressure:

- Several booleans that jointly encode a phase.
- Independent loading, success, and error flags.
- Async callbacks that can land after reset, navigation, or a newer request.
- Effects that derive or clear UI state without a single owner.

## 2. Reconstruct the current machine from source

Read the actual implementation with enough surrounding context to know what controls each transition. Follow the flow through:

- **State**: booleans, enums, nullables, local state, context, stores, and derived values.
- **Events**: user actions, timers, network responses, focus or visibility changes, and parent updates.
- **Guards**: conditions on rendering, effects, and callback application.
- **Side effects**: requests, navigation, storage, subscriptions, and cleanup, including when they run.
- **Invalid combinations and races**: states the flags can express but the product cannot mean, stale callbacks, duplicate requests, missing cleanup, and transitions that lose user intent.

Record each claim as `file:line`. Quote only the decisive lines needed to establish a transition or guard. Group state, event, and effect evidence in the report.

## 3. Classify what you know

Separate findings into:

- **Observed**: reproduced in the running app, covered by an existing failing test, or directly entailed by the current code and a concrete event order. State the reproduction or proof.
- **Hypothetical**: plausible from the model but not reproduced or proved. State the missing event order or environmental condition, and why it is still worth modeling.

Do not call a race a bug merely because the code is asynchronous. Do not claim a fix works without a behavior check. If there is no credible candidate, say so and stop with a short negative finding; if there is a candidate but no proof, return a risk-focused proposal rather than inventing an observed defect.

## 4. Build the smallest explicit model

Propose the minimum model that removes the unsupported combinations or gives each async result an identity and stale-result guard. Choose the shape from existing conventions and the flow's actual semantics:

- A tagged union or discriminated state for mutually exclusive phases.
- A reducer or transition function when events and transitions benefit from one owner.
- A request generation or cancellation identity for callbacks that must be ignored after reset or replacement.
- An existing state library only when the codebase already uses it; do not add a library as part of the proposal.

Name the states in domain language. For every transition, define the event, guard, and side effect. State the invariants the model must hold, such as "submitting has one request owner" and "a stale response cannot replace the current result." Show the proposed state shape as a small code sketch when it makes the proposal concrete; keep it illustrative unless implementation was requested.

## 5. Compare and verify

Draw the **current** flow and a **proposed architecture diagram** showing the UI, state owner, and side-effect boundaries. Add a state diagram when it clarifies transitions. Use `/show-me` when the environment has it, and otherwise embed Mermaid in the answer so diagramming tools remain optional.

- Current diagram: include the real flags, effects, callback paths, and the invalid state or race under investigation.
- Proposed diagram: label it clearly and show only the proposed semantics, including request identity or cancellation where relevant.

Recommend the smallest fix that establishes the invariant. Then give a concrete behavioral verification at the user-visible seam: the event sequence, expected visible result, and the existing or proposed automated check. Prefer a regression test that fails for the current behavior and passes for the proposed transition. Include a manual browser or component check when the behavior depends on timing that the test suite cannot express.

## Output

Return one concise report:

1. **Flow and evidence**: scope, `file:line` references, and the reconstructed current machine.
2. **Finding**: observed or hypothetical, with reproduction or the missing proof.
3. **Proposal**: the minimal explicit model, invariants, and fix.
4. **Current and proposed diagrams**.
5. **Verification**: event sequence, expected result, and check to run.

Only make application edits or arrange a schedule when the user explicitly asks for them. This skill does not imply standing automation.
