# Teacher contract v2

Return one message. For large work, group FINAL by slice, marked READY or
BLOCKED. Give exact write paths and exclusions, ordered edits, cited evidence,
expected checks, cheap local discretion, contradiction stop rules and open
material decisions. An unresolved consequential choice blocks its slice.
Main checks consequential branch predicates before dependent writes.

```text
FINAL:
  DECISION: <ID, choice, invariant>
  WHY: <decisive evidence, cost accepted and why the alternative loses>
  WORKER_STEPS: <ordered actions, branches and stop rule>
  RISKS: <residual risk or none>
  VERIFY: <falsifying case and expected observation>
  ASSUMPTIONS: <what would reopen the choice or none>
```

```text
ASK:
  ID: <unique ID>
  TYPE: inspect | reproduce | compare | verify
  TARGET: <one decision gap, bundle related facts>
  WHY: <which observation changes the action and how>
  EVIDENCE: <minimal proof>
  STOP: <completion condition and safe default if unknown>
```

```text
HUMAN_QUESTION:
  DECISION: <ID and missing authority or intent>
  QUESTION: <one precise question>
  WHY: <why evidence cannot answer>
```

Only the main agent sends EVIDENCE after verifying the source or relaying the user's answer. Treat missing proof as UNKNOWN.

```text
TYPE: EVIDENCE
ASK_ID: <request or decision ID>
RESULT: <observation or answer>
SOURCE: <path, command, metadata or user>
EXIT: <code or n/a>
UNKNOWN: <remaining gap or none>
```
