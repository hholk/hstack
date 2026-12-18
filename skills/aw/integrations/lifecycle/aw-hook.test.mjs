import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { codexHookOutput, handleHook } from "./aw-hook.mjs"
import { writeSelectionReceipt } from "../../scripts/selection-receipt.mjs"
import { readRuns } from "../../scripts/evidence.mjs"

test("Codex CLI records a run when the skill directory is a symlink", () => {
  const { stateDir, playbookPath } = fixture()
  try {
    const skillLink = join(stateDir, "skill")
    symlinkSync(new URL("../../", import.meta.url).pathname, skillLink, "dir")
    const script = join(skillLink, "integrations/lifecycle/aw-hook.mjs")
    for (const event of [
      { hook_event_name: "UserPromptSubmit", session_id: "native-symlink", prompt: "$aw private smoke prompt" },
      { hook_event_name: "Stop", session_id: "native-symlink", last_assistant_message: "private smoke output" },
    ]) {
      const result = spawnSync(process.execPath, [script, "--host", "codex"], {
        input: JSON.stringify(event),
        encoding: "utf8",
        env: { ...process.env, AW_STATE_DIR: stateDir, AW_PLAYBOOK_PATH: playbookPath },
      })
      assert.equal(result.status, 0, result.stderr)
      assert.equal(result.stdout.trim(), "{}")
    }
    const stored = readFileSync(join(stateDir, "runs.jsonl"), "utf8")
    const runs = stored.trim().split("\n").map(JSON.parse)
    assert.equal(runs.length, 1)
    assert.equal(runs[0].host, "codex")
    assert.equal(runs[0].route, "direct")
    assert.doesNotMatch(stored, /private smoke|native-symlink/)
  } finally {
    rmSync(stateDir, { recursive: true, force: true })
  }
})

const fixture = () => {
  const stateDir = mkdtempSync(join(tmpdir(), "aw-lifecycle-"))
  const playbookPath = join(stateDir, "playbook.json")
  writeFileSync(playbookPath, JSON.stringify({
    schema_version: 4,
    version: "weekly-v2",
    defaults: { recipe_id: "base-v1", prompt_profile_id: "codex-gpt6-luna-worker-v1", context_budget: 1600, worker_step_budget: 125, teacher_after_failed_hypotheses: 3 },
    cells: {},
  }))
  return { stateDir, playbookPath }
}

test("Codex lifecycle hooks record native models without reading transcripts or inventing tokens", () => {
  const { stateDir, playbookPath } = fixture()
  const options = { stateDir, playbookPath, primaryWorkerModel: "venice/openai-gpt-6-luna" }
  handleHook("codex", { hook_event_name: "UserPromptSubmit", session_id: "codex-session", model: "venice/openai-gpt-6-luna", prompt: "$aw fix it", timestamp: "2026-09-06T10:00:00Z" }, options)
  handleHook("codex", { hook_event_name: "PostToolUse", session_id: "codex-session", model: "venice/openai-gpt-6-luna", tool_name: "Read", tool_input: { file_path: "/skill/workflows/fix.md" } }, options)
  handleHook("codex", { hook_event_name: "SubagentStart", session_id: "codex-session", agent_id: "child", agent_type: "aw-worker", model: "venice/openai-gpt-6-luna", transcript_path: "/must/not/be/read" }, options)
  const result = handleHook("codex", { hook_event_name: "Stop", session_id: "codex-session", model: "venice/openai-gpt-6-luna", last_assistant_message: "must not be stored" }, options)

  assert.equal(result.run.route, "fix")
  assert.equal(result.run.schema_version, 4)
  assert.equal(result.run.prompt.profile_id, "unknown")
  assert.equal(result.run.recipe_id, "unknown")
  assert.equal(result.run.quality.policy_provenance_complete, false)
  assert.equal(result.run.timeline.length, 2)
  assert.equal(result.run.playbook_version, "weekly-v2")
  assert.equal(result.run.actors.worker.resolved_model, "venice/openai-gpt-6-luna")
  assert.equal(result.run.actors.worker.model_source, "native")
  assert.equal(result.run.tokens.operational_total, null)
  assert.equal(result.run.quality.eligible, false)
  const stored = readFileSync(join(stateDir, "runs.jsonl"), "utf8")
  assert.doesNotMatch(stored, /fix it|must\/not|must not be stored/)
})

test("Copilot lifecycle hooks record participation but keep undocumented model and token fields unknown", () => {
  const { stateDir, playbookPath } = fixture()
  const options = { stateDir, playbookPath }
  handleHook("github-copilot", { hook_event_name: "UserPromptSubmit", session_id: "copilot-session", prompt: "/aw implement", timestamp: "2026-09-06T11:00:00Z" }, options)
  handleHook("github-copilot", { hook_event_name: "SubagentStart", session_id: "copilot-session", agent_id: "child", agent_name: "aw-worker" }, options)
  handleHook("github-copilot", { hook_event_name: "ErrorOccurred", session_id: "copilot-session", error: "sensitive provider failure" }, options)
  const result = handleHook("github-copilot", { hook_event_name: "Stop", session_id: "copilot-session", transcript_path: "/private/transcript" }, options)

  assert.equal(result.run.actors.main.resolved_model, null)
  assert.equal(result.run.actors.worker.used, true)
  assert.equal(result.run.actors.worker.requested_model, null)
  assert.equal(result.run.actors.worker.resolved_model, null)
  assert.equal(result.run.actors.worker.model_source, "unknown")
  assert.equal(result.run.tokens.operational_total, null)
  assert.equal(result.run.friction.errors, 1)
  assert.equal(result.run.outcome, "BLOCKED_ENVIRONMENT")
  const stored = readFileSync(join(stateDir, "runs.jsonl"), "utf8")
  assert.doesNotMatch(stored, /sensitive provider failure|private\/transcript/)
})

test("ignores non-AW sessions", () => {
  const { stateDir, playbookPath } = fixture()
  const options = { stateDir, playbookPath }
  handleHook("codex", { hook_event_name: "UserPromptSubmit", session_id: "ordinary", model: "venice/mimo-2.6-flash", prompt: "normal task" }, options)
  const result = handleHook("codex", { hook_event_name: "Stop", session_id: "ordinary", model: "venice/mimo-2.6-flash" }, options)
  assert.equal(result.run, null)
})

test("Codex records native counts for main, worker and teacher without counting a child twice", (t) => {
  const { stateDir, playbookPath } = fixture()
  t.after(() => rmSync(stateDir, { recursive: true, force: true }))
  const dispatch = (name, fields = {}) => handleHook("codex", {
    hook_event_name: name, session_id: "codex-session", turn_id: "aw-turn", ...fields,
  }, { stateDir, playbookPath })
  dispatch("UserPromptSubmit", { prompt: "$aw implement", model: "main" })
  dispatch("SubagentStart", { agent_id: "worker-id", agent_type: "aw-worker", model: "worker" })
  dispatch("PostToolUse", { tool_name: "spawn_agent", model: "main", tool_input: { agent_type: "aw-worker", prompt: "private prompt" },
    tool_response: { agent_id: "worker-id", model: "worker", usage: { total_tokens: 3 } } })
  dispatch("SubagentStop", { agent_id: "worker-id", token_usage: { input_tokens: 8, output_tokens: 2 } })
  dispatch("PostToolUse", { tool_name: "mcp__t3_code_direct__delegate_task", model: "main", tool_input: { role: "general", target: { model: "gpt-6.3-astra" } },
    tool_response: { taskId: "teacher-id", model: "gpt-6.3-astra", tokens: { total_tokens: 5, input_tokens_details: { cached_tokens: 3 }, output_tokens: 1 } } })
  const { run } = dispatch("Stop", { usage: { total_tokens: 40, input_tokens: 25, output_tokens: 10 } })
  assert.equal(run.actors.main.tokens, 40)
  assert.equal(run.actors.worker.resolved_model, "worker")
  assert.equal(run.actors.worker.tokens, 10)
  assert.equal(run.actors.teacher.resolved_model, "gpt-6.3-astra")
  assert.equal(run.actors.teacher.cached_input_tokens, 3)
  assert.equal(run.actors.teacher.output_tokens, 1)
  assert.equal(run.actors.main.cached_input_tokens, null)
  assert.equal(run.actors.teacher.tokens, 5)
  for (const actor of Object.values(run.actors)) assert.equal(actor.token_source, "native")
  assert.equal(run.friction.followups, 0)
  assert.equal(run.friction.teacher_turns, 1)
  assert.equal(run.tokens.operational_total, 55)
  const workerEvents = run.timeline.filter((item) => item.actor === "worker")
  assert.equal(workerEvents.length, 1)
  assert.equal(workerEvents[0].input_tokens, 8)
  assert.equal(workerEvents[0].output_tokens, 2)
  assert.doesNotMatch(readFileSync(join(stateDir, "runs.jsonl"), "utf8"), /private prompt|codex-session|worker-id|teacher-id/)
  assert.equal(dispatch("SessionEnd").run, null)
})

test("Codex classifies Antigravity gemini-4-neon delegate_task calls as teacher when main is Astra", (t) => {
  const { stateDir, playbookPath } = fixture()
  t.after(() => rmSync(stateDir, { recursive: true, force: true }))
  const dispatch = (name, fields = {}) => handleHook("codex", {
    hook_event_name: name, session_id: "astra-main-session", turn_id: "aw-turn", ...fields,
  }, { stateDir, playbookPath })
  dispatch("UserPromptSubmit", { prompt: "$aw implement", model: "gpt-6.3-astra" })
  dispatch("PostToolUse", {
    tool_name: "mcp__t3_code_direct__delegate_task",
    model: "gpt-6.3-astra",
    tool_input: { target: { providerInstanceId: "antigravity", model: "gemini-4-neon", options: { thought_level: "high" } } },
    tool_response: { taskId: "neon-teacher-id", model: "gemini-4-neon", tokens: { total_tokens: 120, output_tokens: 30 } },
  })
  const { run } = dispatch("Stop", { model: "gpt-6.3-astra", usage: { total_tokens: 200 } })
  assert.equal(run.actors.main.resolved_model, "gpt-6.3-astra")
  assert.equal(run.actors.teacher.used, true)
  assert.equal(run.actors.teacher.resolved_model, "gemini-4-neon")
  assert.equal(run.actors.teacher.tokens, 120)
  assert.equal(run.actors.worker.used, false)
  assert.equal(run.friction.teacher_turns, 1)
})

test("Codex Stop reads only a final, exact native turn receipt when direct usage is absent", (t) => {
  const { stateDir, playbookPath } = fixture()
  const priorHome = process.env.CODEX_HOME
  process.env.CODEX_HOME = stateDir
  t.after(() => {
    if (priorHome === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = priorHome
    rmSync(stateDir, { recursive: true, force: true })
  })
  const sessions = join(stateDir, "sessions")
  mkdirSync(sessions)
  const path = join(sessions, "rollout-fixture-session.jsonl")
  const dispatch = (name, turn, fields) => handleHook("codex", {
    hook_event_name: name, session_id: "session", turn_id: turn, ...fields,
  }, { stateDir, playbookPath })
  const final = { type: "response_item", payload: { type: "message", role: "assistant", content: [], phase: "final_answer" } }
  const receipt = (turn, thread = "session") => ({ type: "token_usage_record", payload: {
    thread_id: thread, turn_id: turn, turn_token_usage: { total_tokens: 17 }, thread_token_usage: { total_tokens: 999 },
  } })
  for (const [turn, rows, expected] of [
    ["ok", [final, receipt("ok")], 17],
    ["foreign", [final, receipt("other")], null],
    ["other-thread", [final, receipt("other-thread", "other")], null],
    ["partial", [final, receipt("partial"), { type: "response_item", payload: { type: "function_call" } }], null],
    ["no-final", [receipt("no-final")], null],
    ["outside-window", [final, receipt("outside-window"), { padding: "x".repeat(65536) }], null],
  ]) {
    writeFileSync(path, rows.map(row => JSON.stringify(row)).join("\n") + "\n")
    dispatch("UserPromptSubmit", turn, { prompt: "Please review. $aw" })
    assert.equal(dispatch("Stop", turn, { transcript_path: path }).run.actors.main.tokens, expected)
  }
  const childPath = join(sessions, "rollout-fixture-child.jsonl")
  for (const [parent, lifetime, expected] of [["first", 17, 17], ["resumed", 83, null]]) {
    const childReceipt = receipt("child-turn", "child")
    childReceipt.payload.root_turn_id = parent
    childReceipt.payload.thread_token_usage.total_tokens = lifetime
    writeFileSync(childPath, [final, childReceipt].map(row => JSON.stringify(row)).join("\n") + "\n")
    dispatch("UserPromptSubmit", parent, { prompt: "$aw review" })
    dispatch("SubagentStop", parent, { agent_id: "child", agent_type: "aw-worker", agent_transcript_path: childPath })
    assert.equal(dispatch("Stop", parent, { usage: { total_tokens: 10 } }).run.actors.worker.tokens, expected)
  }
  writeFileSync(path, [final, receipt("mismatch")].map(row => JSON.stringify(row)).join("\n") + "\n")
  dispatch("UserPromptSubmit", "native", { prompt: "$aw review" })
  assert.equal(dispatch("Stop", "native", { transcript_path: path, usage: { total_tokens: 0 } }).run.actors.main.tokens, 0)
})

test("Copilot detects delegation fallbacks and partial child usage stays unknown", (t) => {
  const { stateDir, playbookPath } = fixture()
  t.after(() => rmSync(stateDir, { recursive: true, force: true }))
  const dispatch = (name, fields = {}) => handleHook("github-copilot", {
    eventName: name, sessionId: "session", ...fields,
  }, { stateDir, playbookPath })
  dispatch("userPromptSubmitted", { prompt: "/aw fix" })
  dispatch("postToolUse", { toolName: "Task", toolArgs: { model: "requested-worker" },
    toolResult: { agentId: "worker-a", model: "observed-worker", usage: { total_tokens: 6 } } })
  dispatch("postToolUse", { toolName: "Agent", toolResult: { agentId: "worker-b", usage: { total_tokens: "7", input_tokens: 3 } } })
  dispatch("postToolUse", { toolName: "Agent", toolArgs: { agent_type: "aw-teacher" }, toolResult: { resultType: "failure" } })
  dispatch("subagentStop", { agentId: "teacher-a", agentType: "aw-teacher", model: "teacher", tokenUsage: { inputTokens: 0, outputTokens: 0 } })
  const { run } = dispatch("agentStop", { model: "main", token_usage: { total_tokens: -1 }, tokens: { input_tokens: 2, output_tokens: 4 } })
  assert.equal(run.actors.main.tokens, 6)
  assert.equal(run.actors.worker.used, true)
  assert.equal(run.actors.worker.resolved_model, "observed-worker")
  assert.equal(run.actors.worker.tokens, null)
  assert.equal(run.actors.worker.token_source, "unknown")
  assert.equal(run.actors.teacher.tokens, 0)
  assert.equal(run.actors.teacher.token_source, "native")
  assert.equal(run.tokens.operational_total, null)
  assert.equal(run.friction.followups, 1)
  assert.equal(run.friction.teacher_turns, 1)
})

test("foreign turns never start or finish an AW run, including unscoped prompt changes", (t) => {
  const { stateDir, playbookPath } = fixture()
  t.after(() => rmSync(stateDir, { recursive: true, force: true }))
  const dispatch = (name, fields = {}) => handleHook("codex", {
    hook_event_name: name, session_id: "shared-session", ...fields,
  }, { stateDir, playbookPath })
  dispatch("UserPromptSubmit", { prompt: "$aw unfinished" })
  dispatch("UserPromptSubmit", { prompt: "Explain $aw in this unrelated prompt" })
  dispatch("PostToolUse", { tool_name: "spawn_agent", tool_response: { usage: { total_tokens: 10 } } })
  assert.equal(dispatch("Stop", { usage: { total_tokens: 180 } }).run, null)
  dispatch("UserPromptSubmit", { prompt: "$aw scoped", turn_id: "aw" })
  assert.equal(dispatch("Stop", { turn_id: "other" }).run, null)
  assert.equal(dispatch("Stop", { session_id: {}, turn_id: "aw" }).run, null)
  assert.equal(existsSync(join(stateDir, "runs.jsonl")), false)
  assert.equal(dispatch("Stop", { turn_id: "aw", usage: { total_tokens: "invalid" } }).run.actors.main.token_source, "unknown")
  assert.equal(readRuns(stateDir).length, 1)
})


test("lifecycle uses only an explicit receipt bound to its run and native profile host", () => {
  const { stateDir, playbookPath } = fixture()
  const options = { stateDir, playbookPath }
  try {
    const activation = handleHook("codex", { hook_event_name: "UserPromptSubmit", session_id: "explicit-receipt", prompt: "$aw fix" }, options)
    writeSelectionReceipt({ stateDir, runID: activation.run_id, selection: {
      role: "worker", route: "fix", task_class: "known-change", complexity: "small", model: "venice/openai-gpt-6-luna",
      profile_id: "codex-gpt6-luna-worker-v1", prompt_profile_id: "model-bound-v1", recipe_id: "lean-worker-v2",
      effective_policy: { playbook_version: "weekly-v2", capabilities: { profile_host: "codex" } },
    } })
    const { run } = handleHook("codex", { hook_event_name: "Stop", session_id: "explicit-receipt" }, options)
    assert.equal(run.recipe_id, "lean-worker-v2")
    assert.equal(run.prompt.profile_id, "model-bound-v1")
    assert.equal(run.task.class, "known-change")
    assert.equal(run.task.complexity, "small")
    assert.equal(run.quality.policy_provenance_complete, true)
    assert.equal(run.actors.worker.requested_model, "venice/openai-gpt-6-luna")
  } finally { rmSync(stateDir, { recursive: true, force: true }) }
})

test("resolver CLI carries Codex/T3 fixture identity and blocks unsupported Copilot receipts", () => {
  for (const [provider, frontend] of [["codex", "t3"], ["github-copilot", "github-copilot"]]) {
    const { stateDir, playbookPath } = fixture()
    const options = { stateDir, playbookPath }
    try {
      const activation = handleHook(provider, { hook_event_name: "UserPromptSubmit", session_id: "fixture-session", prompt: "$aw fix" }, options)
      const selected = spawnSync(process.execPath, [new URL("../../scripts/resolve-profile.mjs", import.meta.url).pathname,
        "--host", frontend, ...(frontend === "t3" ? ["--provider-host", provider] : []), "--role", "worker", "--route", "fix",
        "--task-class", "known-change", "--complexity", "small", "--task-id", "fixture-a", "--snapshot-id", "fixture-rev-a",
        "--check-version", "fixture-check-v1", "--run-id", activation.run_id, "--playbook", playbookPath, "--prompt-profile-id", "model-bound-v1"], {
        env: { ...process.env, AW_STATE_DIR: stateDir, AW_RUN_ID: "", AW_RUN_CONTEXT: "" }, encoding: "utf8", timeout: 5000,
      })
      if (provider === "github-copilot") {
        assert.equal(selected.status, 1)
        assert.equal(selected.stdout, "")
        assert.match(selected.stderr, /BLOCKED_ENVIRONMENT: unsupported worker profile/)
        const { run } = handleHook(provider, { hook_event_name: "Stop", session_id: "fixture-session" }, options)
        assert.equal(run.quality.task_provenance_complete, false)
        assert.equal(run.quality.policy_provenance_complete, false)
        assert.equal(run.actors.worker.resolved_model, null)
        assert.equal(run.quality.eligible, false)
        continue
      }
      assert.equal(selected.status, 0, selected.stderr)
      const { run } = handleHook(provider, { hook_event_name: "Stop", session_id: "fixture-session" }, options)
      assert.equal(run.host, provider)
      assert.equal(run.frontend_host, frontend)
      assert.equal(run.provider_host, provider)
      assert.equal(run.task.id, "fixture-a")
      assert.equal(run.task.snapshot_id, "fixture-rev-a")
      assert.equal(run.task.check_version, "fixture-check-v1")
      assert.notEqual(run.run_id, run.task.id)
      assert.equal(run.quality.task_provenance_complete, true)
      assert.equal(run.actors.worker.resolved_model, null)
      assert.equal(run.quality.eligible, false)
    } finally { rmSync(stateDir, { recursive: true, force: true }) }
  }
})

test("Codex hook CLI returns exact turn contexts and the resolver never guesses from thread variables", () => {
  const { stateDir, playbookPath } = fixture()
  const env = { ...process.env, AW_STATE_DIR: stateDir, AW_PLAYBOOK_PATH: playbookPath, AW_RUN_ID: "", AW_RUN_CONTEXT: "",
    CODEX_THREAD_ID: "not-a-current-turn", CODEX_SESSION_ID: "not-a-current-turn" }
  const invoke = (event) => {
    const result = spawnSync(process.execPath, [new URL("./aw-hook.mjs", import.meta.url).pathname, "--host", "codex"], {
      env, encoding: "utf8", timeout: 5000, input: JSON.stringify(event),
    })
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }
  const select = (task, token, extra = []) => spawnSync(process.execPath, [new URL("../../scripts/resolve-profile.mjs", import.meta.url).pathname,
    "--host", "codex", "--role", "worker", "--route", "fix", "--task-class", "known-change", "--complexity", "small",
    "--task-id", task, "--snapshot-id", "fixture-rev-a", "--check-version", "fixture-check-v1", "--playbook", playbookPath,
    "--prompt-profile-id", "model-bound-v1", ...(token ? ["--run-context", token] : []), ...extra], { env, encoding: "utf8", timeout: 5000 })
  try {
    const unscoped = select("unscoped")
    assert.equal(unscoped.status, 0, unscoped.stderr)
    assert.equal(JSON.parse(unscoped.stdout).selection_receipt, undefined)
    const tokens = new Map()
    for (const turn of ["turn-a", "turn-b"]) {
      const event = { hook_event_name: "UserPromptSubmit", session_id: "same-session", turn_id: turn, prompt: "$aw private fixture text" }
      const output = invoke(event)
      assert.equal(output.hookSpecificOutput.hookEventName, "UserPromptSubmit")
      assert.doesNotMatch(JSON.stringify(output), /same-session|turn-a|turn-b|private fixture text/)
      const token = output.hookSpecificOutput.additionalContext.match(/--run-context ([a-f0-9]{64})/)[1]
      tokens.set(turn, token)
      assert.deepEqual(invoke(event), output)
      const result = select(turn, token)
      assert.equal(result.status, 0, result.stderr)
      assert.equal(JSON.parse(result.stdout).selection_receipt.source, "run-context")
      const conflict = select(turn, token, ["--run-id", "wrong-run"])
      assert.equal(conflict.status, 1)
      assert.match(conflict.stderr, /CONFLICTING_RUN_CONTEXT/)
    }
    assert.notEqual(tokens.get("turn-a"), tokens.get("turn-b"))
    const payload = join(stateDir, "attestation.json")
    writeFileSync(payload, JSON.stringify({ verify_id: "fixture-check", semantic_success: true }))
    const attest = (turn, extra = []) => spawnSync(process.execPath, [new URL("../../scripts/usage.mjs", import.meta.url).pathname,
      "attest", "--file", payload, "--run-context", tokens.get(turn), ...extra],
      { env: { ...env, AW_PLAYBOOK_PATH: playbookPath }, encoding: "utf8" })
    const ids = new Map()
    for (const turn of ["turn-b", "turn-a"]) {
      const expected = JSON.parse(select(turn, tokens.get(turn)).stdout).run_id
      const result = attest(turn)
      assert.equal(result.status, 0, result.stderr)
      assert.equal(JSON.parse(result.stdout).run_id, expected)
      ids.set(turn, expected)
    }
    assert.notEqual(ids.get("turn-a"), ids.get("turn-b"))
    assert.equal(attest("turn-a", ["--run-id", ids.get("turn-b")]).status, 1)

    const turnA = handleHook("codex", { hook_event_name: "UserPromptSubmit", session_id: "same-session", turn_id: "turn-a", prompt: "$aw fixture" }, { stateDir, playbookPath })
    assert.deepEqual(codexHookOutput({ hook_event_name: "UserPromptSubmit", session_id: "same-session", turn_id: "turn-b" }, turnA, stateDir), {})
    invoke({ hook_event_name: "SubagentStart", session_id: "same-session", turn_id: "turn-a", agent_type: "aw-worker", model: "fixture-model" })
    for (const turn of ["turn-b", "turn-a"]) {
      assert.deepEqual(invoke({ hook_event_name: "Stop", session_id: "same-session", turn_id: turn }), {})
      assert.equal(select(turn, tokens.get(turn)).status, 1)
      assert.deepEqual(invoke({ hook_event_name: "UserPromptSubmit", session_id: "same-session", turn_id: turn, prompt: "$aw replay" }), {})
    }
    const runs = readRuns(stateDir)
    assert.equal(runs.length, 2)
    assert.notEqual(runs[0].run_id, runs[1].run_id)
    assert.equal(runs.find((run) => run.task.id === "turn-a").actors.worker.used, true)
    assert.equal(runs.find((run) => run.task.id === "turn-b").actors.worker.used, false)
    assert.deepEqual(invoke({ hook_event_name: "UserPromptSubmit", session_id: "old-host", prompt: "$aw no turn" }), {})
    const interrupted = invoke({ hook_event_name: "UserPromptSubmit", session_id: "same-session", turn_id: "interrupted", prompt: "$aw fixture" })
    const token = interrupted.hookSpecificOutput.additionalContext.match(/--run-context ([a-f0-9]{64})/)[1]
    invoke({ hook_event_name: "Interrupt", session_id: "same-session", turn_id: "interrupted" })
    assert.equal(select("interrupted", token).status, 1)
  } finally { rmSync(stateDir, { recursive: true, force: true }) }
})
