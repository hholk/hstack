# Codex runtime

Workers use Venice `venice-responses/deepseek-v4-1-flash-1214-unrestricted` through
`codex-router` (never free mirrors like `opencode/deepseek-v4.1-flash-free`).
Resolve the complete model, provider, role, prompt profile and budget from
`prompts/profiles.json`. Use `aw-deepseek-worker` for changes and computer use,
`aw-deepseek-reviewer` for read-only exploration, diagnosis and review.
[Worker fallback](routing.md#worker-fallback) selects `aw-worker` or `aw-reviewer`
with `gpt-6.1-terra` through `openai` at medium reasoning. Keep main unchanged.

From the absolute skill directory:
`node scripts/resolve-profile.mjs --host codex --role worker --route fix --task-class diagnosed-bug --complexity small`.
Use the actual task class/complexity. Review uses `--role worker --route review`;
GUI/computer-use uses `--route computer-use`. Verify host capabilities on actual use.
Resolve `--role teacher --route teacher` for tool-free `aw-teacher` on
`gpt-6.3-astra` via `openai`. The [teacher fallback](teacher.md#spend-and-availability)
selects `aw-venice-teacher` on `venice-responses/openai-gpt-63-astra` via
`codex-router`. Both use high reasoning.

Use the complete returned binding for explicit native model selection. For
delegation inside T3, use the [T3 Code route](#t3-code-delegation).

Supply `--actors <file>` only for observed native/provider metadata. The resolver
reports capability as unverified. Inspect model and reasoning metadata on the
first actual worker execution per unchanged session/profile. On an unavailable binding without permitted fallback
or a mismatched binding, report `BLOCKED_ENVIRONMENT`; honor explicit model
requirements without alternate-provider retries.

Use `fork_turns: none` when offered and send bounded task context. Enforce the
remaining cumulative budget. Workers cannot delegate or modify AW. Close or
interrupt finished children using the host's lifecycle operation.

Pass the exact `--run-context` from the lifecycle hook, or an independently known
`--run-id`, to correlate receipts and telemetry. Include task class and complexity.
When available, pass real `--task-id`, `--snapshot-id`, `--check-version`; missing
comparison identity stays unknown. See [run context](run-context.md) and
[policy inputs](policy-v5.md).

Use configured native MCPs (Codebase Memory for repository structure and impact,
Context7 for current library facts) and supported fetch tools for evidence; skip
unavailable or non-decisive calls. Read
[setup](setup.md) for installation/reload failures. Reload the host after global
installation so it discovers the changed fixed roles.

## T3 Code delegation

Resolve with `--host t3 --provider-host codex`. Call
`mcp__t3_code.orchestrator_capabilities` once before dispatch. Confirm the
active `parentThreadId` and child binding. Use
`mcp__t3_code_direct.delegate_task`. Search that namespace if deferred.
If absent from `tools/list`, report `BLOCKED_ENVIRONMENT` with the namespace
and error. Do not substitute a connector (`t3vps`), CLI, or native subagent.

Use the resolved model with `providerInstanceId: "codex"`. Omit DeepSeek
options. Set `options.reasoningEffort` to `"medium"` for Terra or `"high"` for
Astra. On Astra main, resolve the teacher with `--main-model <model>` and use
`providerInstanceId: "antigravity"`, `model: "gemini-4-neon"`, and
`options: { thought_level: "high" }`. Follow host retry/resume rules and
preserve the stable teacher prefix when sending new evidence.
