# Telemetry and quality v4

AW writes append-only local JSONL to `~/.local/state/aw/runs.jsonl` and host
attestations to `attestations.jsonl`. These files are not committed.

## Run record

Every run stores:

- identity: hashed `run_id`, ISO week, harness/version, route, task class,
  complexity, recipe, playbook version, terminal outcome;
- comparison identity: explicit stable `task.id`, `task.snapshot_id` and
  `task.check_version`, independently of the run ID; missing values exclude
  comparison rather than inheriting a session or run identifier;
- execution context: native `host` and separate `frontend_host`/`provider_host`;
  T3 with each provider and direct native runs remain separate cells;
- prompt structure: immutable `prompt_profile_id`, component IDs, relative
  loaded files, measured component tokens, and duplicate-context size;
- actors: main/worker/teacher participation, requested and resolved native
  model IDs, fallback reason, and provider/native tokens;
- compact `timeline`, `gauntlet`, and `teacher` arrays;
- quality, work, friction, duration, derived teacher metrics, and waste events.

Unavailable native values are `null`; never substitute character estimates in
token comparisons. Do not store raw prompts, transcripts, diffs, tool arguments,
full outputs, secrets, emails, absolute home paths, or unhashed session IDs.

The Codex Stop adapter prefers usage supplied by the hook. When it is absent,
it reads at most the last 64 KiB of the native session file named by the hook.
It requires a final assistant response followed by a matching native
`token_usage_record` for the thread and turn. AW retains just the numeric
turn counts. A child receipt also requires the child identity, matching turn
or root turn, and an unambiguous single-turn total. Missing or rotated files,
unfinished responses and receipts outside the window leave usage unknown.
OpenCode counts observed assistant messages by ID even when model metadata
is missing. An unmeasured participating child leaves its group total unknown.

An anomalous run may keep at most ten excerpts total, two per waste event and
500 characters each after redaction. Events identify only kind, actor, phase,
signature, measured/estimated waste, and bounded excerpts. Supported kinds are
`repeated_read`, `duplicate_context`, `unchanged_hypothesis`, `duplicate_probe`,
`duplicate_verification`, `teacher_called_too_early`,
`teacher_called_too_late`, `teacher_ask_too_broad`, `teacher_repeat_request`,
`zero_information_gain`, `unusable_evidence`, `main_repair`, `scope_rework`,
`model_mismatch`, and `fallback`.

Automatic repeat detection compares at most 32 preceding timeline events within
the same actor, phase, event type and signature. Reads require the same known
revision; absent revisions establish no repeat. The nearest matching event wins.
Intervening changes, writes, edits, patches, tools without an explicit unchanged
state, and teacher evidence with new or unknown information gain stop the search.
These are diagnostic signals; repeat detection does not establish wasted tokens
or lower accepted-task cost.

## Quality gate (comparison eligibility)

A run claim is diagnostic only. Verified success requires a separate main-host
attestation with a stable verification ID, exit code 0, semantic success, full
scope coverage, independent review pass, zero forbidden changes, complete model
provenance, and required actor participation. Missing evidence is UNKNOWN.
This stricter measurement gate does not require an independent reviewer for every
ordinary task. When review is unnecessary, record its absence honestly; that
run remains ineligible for comparative quality claims.

```sh
node scripts/usage.mjs attest --run-id "$AW_RUN_ID" \
  --verify-id <id> --verify-exit-code 0 --semantic-success true \
  --scope-covered <n> --scope-total <N> --review-pass true \
  --forbidden-changes 0 --accepted-worker-actions <n> --parent-rework <n>
```

When main repairs work, record its count with `parent_rework` and its primary
observed cause with `rework_reason` in the same attestation. The CLI accepts
`--rework-reason` and the existing diagnosis categories `scope`, `criteria`,
`topology`, `environment`, `implementation`, `validation` and `evidence`.
Omit the reason when the cause is unknown. The operating report counts distinct
runs for each observed cause.

## Astra usage

`node scripts/usage.mjs teacher` reports current-playbook Astra usage across
all roles, including an Astra main with no teacher call. The other fields
cover teacher runs. Gross totals include cached input. The planning metric
subtracts confirmed cache reads only. Cache writes stay in new input and
reasoning stays in output. These counts do not estimate a bill.

`observed` counts known gross totals, `cache_observed` counts runs with a
known cache split, and `breakdown_observed` also requires known output.
Each mean uses only its corresponding sample. Only known splits contribute
to `over_target`, using each run's complexity and the published `targets`.
Missing counters remain unknown. A mixed actor spanning
Astra and another model cannot establish Astra spend.

## Diagnosis and comparison

`summary`, `waste` and `teacher` report valid current-schema runs and an
`excluded_records` count. Invalid JSON or invalid current-schema runs are excluded
with a bounded warning naming file, line and reason; record contents are omitted.
Other schema versions remain outside the current dataset. Inspection leaves the
event store unchanged and supplies no replacements for missing fields.
`analyze`, research evaluation and other strict readers stop on invalid JSON or
invalid current-schema runs. Diagnostic subsets cannot authorize research promotion or comparative quality
claims. They may inform explicitly provisional operating trials under
operating-learning.md, with exclusions and unknown outcomes retained.

```sh
node scripts/usage.mjs waste [--kind <kind>] [--actor <actor>] \
  [--route <route>] [--profile <prompt-profile>]
node scripts/usage.mjs teacher [--route <route>] [--profile <prompt-profile>]
node scripts/usage.mjs analyze --baseline <version> --candidate <version> --min-pairs 5
```

Cells separate harness, requested/resolved actor models, fallback, route, task
class, complexity, and prompt profile. Paired analysis matches the same task
snapshot across baseline and candidate while allowing one declared profile
mutation. Quality is a hard gate. Tokens, friction, measured
waste, answerability, actionable finals, post-teacher green, repeated requests,
zero-information turns, human redirects, and main repairs must not regress; at
least one efficiency measure must improve strictly.

Worker token share and execution share are diagnostic only: increasing either
is not an improvement, and decreasing either is not a regression. All actors'
tokens count, including main repair. Token totals are not monetary cost; report
provider cost separately when available. See `lessons.md` for the separate
main-only versus delegation experiment; automatic cells retain actor provenance.

Pair keys contain all of `task.id`, `task.snapshot_id` and `task.check_version`.
Changed snapshots or acceptance checks cannot pair, even when the task ID is
unchanged. Missing identity yields `quality.task_provenance_complete: false`
and cannot be repaired by a quality attestation. Adapters obtain this metadata
from an exact run-bound schema-2 resolver receipt; they never substitute their
new run ID for the stable task ID. The receipt remains supplied selection
metadata, so main must verify the frozen fixture and check before supplying it.

## Operating diagnostics

`node scripts/usage.mjs operating [--route <route>] [--profile <profile>]` reads
existing records without executing tasks. It deduplicates run IDs and groups by
policy version and the existing full provenance cell. Accepted outcomes require
host-attested semantic success, full scope, passing actual verification and no
forbidden changes. Independent review and paired snapshot identity remain additional
requirements for research eligibility; missing ordinary acceptance stays unknown.

Cheap-model token share uses actual resolved model IDs listed under
`prompts/profiles.json.measurement.cheap_models`. Only runs with observed usage
and model provenance for every participating main/worker/teacher enter the share.
It reports cohort coverage, exclusions and observed model totals. It is never a
quota. Separate research usage is reported separately because the wire schema
does not attribute it by model. Provider cost and human interventions stay null
until instrumentation supplies them. Duration and parent rework have their own
observation counts; missing values do not become zero.

For every real task, main records the actual verification result through the
existing attestation interface, even when independent review was not needed
(`review-pass false`). Do not attest an exit code for skipped verification.
No new fabricated task IDs, costs or historical attestations are introduced.
