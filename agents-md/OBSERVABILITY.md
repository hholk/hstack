# Logging and Diagnostics (`OBSERVABILITY.md`)

On-demand reference for `~/Projects/agents-md/AGENTS.md`. Load when adding logs or metrics, or when diagnosing failures from real use. Applies to services and recurring jobs. One-shot tools and static sites need only an exit code and stderr.

## Record

One JSON object per line ([schema](contracts/log-event.schema.json)): schema version, UTC time, severity, event code, component, version, build, environment, process ID, outcome; optionally request ID, duration, error category, code fingerprint, retry count and context.

- **Allowlist first.** The project's event registry lists each code and its context keys. A value is a boolean, a number within a stated range, or a member of an enum. There is no message field. Pattern redaction alone is not enough: it misses names, amounts, diagnoses and one-time codes.
- **Diagnostic detail goes into finite codes**, such as `cause: disk_full | locked | corrupt | other`. Add a code when "other" becomes frequent. No component stores free text, local tools included.
- **Bad metadata never hides a failure.** Count the event first, then drop the bad value and count the rejection. Count missing request IDs on codes that require one.
- **Developer debug text** is a separate channel, off by default: one redacted line of at most 160 characters to an interactive terminal, in `local` or `dev` only. It never reaches the log file, a service's stderr or a report, and nothing may depend on it.
- Never record content, prompts, transcripts, headers, URLs with queries, user IDs, or financial, health or login values. If support must find a user's case, the user quotes the request ID.
- Request IDs are random and created at the trust boundary; replace IDs from outside.
- Durations use a monotonic clock.

## Load

- The request path only fills a bounded queue; a worker writes. No network, no blocking, no exception into the caller.
- **Count before sampling or suppression.** Write cumulative counters and fixed-bucket histograms every 60 s and at exit. Rates use these counters, never the number of log lines.
- Sample successes by request ID. Keep failures, at most 5 lines per signature per minute. Reserve queue space for failures.
- Full queue or disk: drop, count by reason, keep serving.
- Log per operation, never per token, candle, audio frame or row.

## Storage

| Host | Use | Watch out |
|---|---|---|
| VPS (`systemd`) | JSON to stdout → journald | Rate limits apply only through journald, not `StandardOutput=file:`; the size limit is host-wide |
| macOS | Rotating JSONL in `.runtime/logs/`, `0600` | `StandardOutPath` is unbounded; use it for crashes only |
| Cloudflare Workers | Failure events and counters in Workers Logs | Set `invocation_logs: false`, `redact_query_string: true` and a sampling rate. Free: 0.5 GB/day per account, 7 days |
| Browser or app | Local ring buffer the user can view and delete | Upload only after opt-in, showing the exact fields; no third-party analytics |

Starting retention: counters 90 days, events 14 days, debug 24 hours; 4 × 1 MB per component. The size cap wins. Logs stay out of Git, backups and release archives. The project owns its registry and removes codes nobody reads. No paid log service without approval.

## Budget

Replay normal use and a failure storm with logging off, on, and off again; the two "off" runs show the noise. Record added p95, CPU including the worker, peak memory, bytes per minute and maximum disk with the quality evidence, with limits from the project's own goals. The storm must still give exact failure counts. A microbenchmark of the log call is not request latency.

Track failure rate and tail latency per main operation. Add queue depth, breaker state, cache hits or data age only where that mechanism exists.

## Diagnosis

1. A local script validates lines, groups by signature and version, and counts. Bad lines and unknown schema versions are counted, never quoted.
2. Each finding has: signature, version, count and total (each `exact` or `lower_bound`), first and last time, evidence line numbers, drops, severity, confidence, next step. Cause stays `UNKNOWN` until reproduced. A missing, non-final, late or contradictory boot of the same version, a malformed line, or overflow for an individual code makes it a `lower_bound`; exact rates need exact counts and totals.
3. Compare versions only above a minimum sample; otherwise report `INSUFFICIENT_DATA`. Report an improvement only beyond sampling noise.
4. A model may only fill in prose around claims that a script has checked field by field against the report.
5. What failed is separate from what users may want; the latter is labelled a hypothesis.
6. Diagnosis is read-only. Fixes, restarts, deploys and messages follow the approval rule.

## Required checks

Secrets, amounts and one-time codes in every field · hostile and malformed lines · unregistered codes and values · many distinct codes · logging off · full disk, then recovery · storm with a stuck writer · crash after a snapshot · other schema version · false claims in a summary. Reference: [tests](tests/test_oblog.py), [load replay](tests/bench_oblog.py).

**Changing the schema:** any new field or meaning raises `v`. Readers count versions they do not know. Update readers before writers.
