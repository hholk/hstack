# OpenCode runtime

Dedicated AW profiles are the default. Native `task` has no model override.
Workers always use Venice `venice/deepseek-v4-1-flash-1214-unrestricted` (never
`opencode/deepseek-v4.1-flash-free`).

| Route | subagent_type | Model |
|---|---|---|
| fix, implement, computer-use | `aw-deepseek-worker` | `venice/deepseek-v4-1-flash-1214-unrestricted#medium` |
| explore, diagnose, review, compare | `aw-deepseek-reviewer` | `venice/deepseek-v4-1-flash-1214-unrestricted#medium` |
| fallback, write / read | `aw-worker` / `aw-reviewer` | `openai/gpt-6.1-terra#medium` |
| teacher | `aw-teacher` | `openai/gpt-6.3-astra#high` |
| [teacher fallback](teacher.md#spend-and-availability) | `aw-venice-teacher` | `venice/openai-gpt-63-astra#high` |

Workers deny recursive task calls and explicitly allow both MCP namespaces
(Codebase Memory and Context7). Teacher denies all tools and uses `steps: 2`; `steps: 1` makes OpenCode send a
prefilled assistant turn that the Venice teacher model rejects. Generated workers use the playbook default `steps: 125`.
The selected cell may require an earlier handback; the cap is not completion.
Resume through `task_id` with new evidence only. Main validates n/N checks.

From the absolute skill directory:
`node scripts/resolve-profile.mjs --host opencode --role worker --route fix --task-class diagnosed-bug --complexity small`.
Use the actual brief's task class and complexity. The existing plugin's shell.env
supplies AW_RUN_CONTEXT and AW_RUN_ID; the CLI validates that exact context before
recording the selected policy. See [run context](run-context.md).
Missing task metadata leaves the receipt UNRECORDED and telemetry ineligible.
Pass `--actors <file>` for observed metadata and scoped lesson inputs when enabled.
For paired fixtures, pass the frozen `--task-id`, `--snapshot-id` and
`--check-version` to the resolver. The automatic adapter takes them from the
run-bound receipt. Missing values stay unknown and exclude comparison.
T3 calls additionally select `--host t3 --provider-host opencode`; the receipt
preserves T3 separately from the native execution host. When main itself runs
Astra on T3, pass `--main-model <model>` for `--role teacher --route teacher`
to bind `providerInstanceId: "antigravity"`, `model: "gemini-4-neon"`,
`options: { thought_level: "high" }`. Model availability
remains `unverified` in resolver output until a real native preflight proves it.
GUI/computer-use: `node scripts/resolve-profile.mjs --host opencode --role worker --route computer-use`.
Teacher: `--role teacher --route teacher`. Load returned components once.

Use metadata from the first actual worker execution per unchanged session/profile
to establish
`providerID`/`modelID` = `openai`/`gpt-6.1-terra` with variant `medium`,
`venice`/`deepseek-v4-1-flash-1214-unrestricted` with variant `medium` for default workers, or
`openai`/`gpt-6.3-astra` or `venice`/`openai-gpt-63-astra` with variant `high` for the selected teacher. Config and self-identification are not proof.
On mismatch, missing metadata or missing agent, stop. Never use stale cached
profiles or substitute general/explore. For installation/reload failures only,
read [setup](setup.md). Record prompt-free telemetry; no benchmark per task.

Host capabilities and T3 provider delegation are declared in [policy v5](policy-v5.md).

Follow [worker fallback](routing.md#worker-fallback) for a confirmed outage.
The fallback resolver returns the base Terra model and `reasoning_effort: medium`.
