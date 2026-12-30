# Project Quality Audit (`QUALITY.md`)

On-demand reference for `~/Projects/agents-md/AGENTS.md`. Load for an audit, optimization, migration or first production release. Skip it for ordinary edits.

## 1. State the facts; they decide the gates

**Where to record.** Once audited or released, a service or a project with durable state, personal or sensitive data, or real outside effects keeps a `quality.json` ([schema](contracts/quality-profile.schema.json)). Static sites and small local tools need no file: put the applicable gates with command, result and commit in the closeout.

Facts: exposure (local, private, public), state (none, rebuildable, durable), data class, outside effects (none, simulated, real), remote calls, recurring, deployed. `reference/check_quality.py` derives the gates, so none can be declared inapplicable.

| P0 gate | Applies when | Passes when |
|---|---|---|
| `behavior` | Always | Existing tests pass, and each critical flow has a test shown to fail when the flow is broken |
| `secrets` | Always | None in Git history, artifacts, logs or arguments; dependencies locked |
| `access` | Not local | Missing, expired, wrong-audience and other-user credentials are rejected; a site without login exposes no private file. Untrusted input reaches no internal address, shell, query or agent instruction |
| `effects` | Outside effects | Simulated: a real order, payment or message is impossible, not just off by default. Real: each has an approval, a limit and an idempotency key |
| `data_integrity` | Any state | Repeating or interrupting a write leaves one correct result; concurrent writers are serialized or rejected |
| `restore` | Durable state | An isolated restore reproduces the data in the stated time, using a key that does not depend on the lost system |
| `failure` | Remote calls or recurring | Timeouts everywhere; retries only for idempotent calls, capped, with jitter, in one layer; a dead dependency gives a bounded, visible error |
| `rollback` | Deployed before | The previous release starts and reads data written by the new one |
| `observability` | Recurring | The required checks in [OBSERVABILITY.md](OBSERVABILITY.md) pass |

A pass needs command, exit code 0, number of cases run, environment and the released commit. `unknown` blocks like `fail`. No score offsets a gate.

## 2. Work in this order

1. **Baseline.** Pin the commit; run the project's own checks unchanged. A baseline failure is a finding.
2. **Map.** Modules, owners, public contracts, stored state, callers.
3. **Gates**, then **measure** a workload that matches real use. Profile before optimizing.
4. **Change** one concern at a time; add a characterization test first where behavior is untested.
5. **Release** in stages, with evidence from the released commit.

## 3. Budgets

- Set each limit from user need or host capacity. Without a stated need, use "no worse than baseline".
- Compare the baseline with itself to get the noise. An improvement counts only above it.
- Report p95 from at least 200 samples; slow jobs with fewer runs report median and maximum.
- Add complexity only for a missed budget, on a path the profile shows to dominate.

## 4. Tradeoffs

**Order of work:** P0 failed or unknown gate · P1 missed budget or likely failure of a main flow · P2 maintenance cost already paid repeatedly · P3 the rest. Stop when gates pass and budgets are met; list P3 without doing it.

**Choosing an option:** drop those that fail a gate, then those that miss a budget. Score the rest 0–4 per quality and multiply by the weights. If the best two are within 10%, take the simpler one. Weights share 10 points, so raising one lowers another. Starting points:

| Project | Maintain. | Efficiency | Robustness | Upgrade | UX/a11y |
|---|---|---|---|---|---|
| Static public site | 3 | 2 | 0 | 1 | 4 |
| Local tool or media pipeline | 3 | 4 | 2 | 1 | 0 |
| Public app | 2 | 1 | 3 | 1 | 3 |
| Private service | 3 | 2 | 4 | 1 | 0 |
| Durable or sensitive data | 2 | 1 | 5 | 2 | 0 |

Maintainability includes modularity; upgradability includes extensibility. Security has no weight because it is a gate.

**Decision record**, only when goals conflict: options including "do nothing", evidence, choice, cost accepted, trigger to revisit.

**Exception:** rule, reason, control meanwhile, approver and reference, expiry, exit. Agents never waive a gate. The owner may waive `behavior`, `failure`, `rollback` or `observability`; `secrets`, `access`, `effects`, `data_integrity` and `restore` have no waiver. A waiver shows as `WAIVED`, never as a pass; an expired one reopens the gate.

## 5. Checks to use when triggered

| Area | Trigger | Check |
|---|---|---|
| Boundaries | A change needs edits in 3+ modules | One owner per rule and stored field; no import cycles |
| Extensibility | A second real variant exists | The interface fits both; nothing for an imagined third |
| Stored or exchanged data | It outlives a release | Version field; unknown versions rejected; old fixtures parse |
| Migration | Schema or store changes | Expand → resumable backfill → compare counts and hashes → switch reads → contract in a later release. Swapping a release symlink does not undo a schema change |
| Upgrade | Runtime or major dependency out of support | Lockfile; tried in isolation; old data opens |
| Browser UI | People use it | Keyboard main flow, visible focus, contrast 4.5:1, 200% zoom, 360 px, loading/empty/error states |
| Production release | Every deploy | Version visible at runtime, health check through the real route, one host or canary first |
