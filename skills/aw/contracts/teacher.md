# Teacher contract v1

Return one message. Prefer FINAL, including safe conditional instructions
when a worker can test the condition. Never assume authority.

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

Only the main agent sends EVIDENCE. It validates worker DONE or relays the
user's actual answer. Treat missing proof as UNKNOWN.

```text
TYPE: EVIDENCE
ASK_ID: <request or decision ID>
RESULT: <observation or answer>
SOURCE: <path, command, metadata or user>
EXIT: <code or n/a>
UNKNOWN: <remaining gap or none>
```
