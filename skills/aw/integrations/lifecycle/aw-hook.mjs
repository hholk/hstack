#!/usr/bin/env node
import { codexTurnUsage } from "./codex-turn-usage.mjs"
import { createHash } from "node:crypto"
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { appendRun } from "../../scripts/evidence.mjs"
import { readSelectionReceipt } from "../../scripts/selection-receipt.mjs"
import { closeRunContext, createRunContext, readRunContext } from "../../scripts/run-context.mjs"

const modulePath = fileURLToPath(import.meta.url)
const defaultPlaybookPath = fileURLToPath(new URL("../../playbooks/current.json", import.meta.url))
const profiles = JSON.parse(readFileSync(new URL("../../prompts/profiles.json", import.meta.url), "utf8"))
const teacherModels = new Set([
  profiles.teacher_bindings.codex.model,
  profiles.teacher_fallback_bindings.codex.model,
  profiles.teacher_astra_main_bindings?.t3?.model,
].filter(Boolean))
const supportedHosts = new Set(["codex", "github-copilot"])
const actionTools = new Set(["bash", "shell", "edit", "write", "apply_patch", "create", "Bash", "Edit", "Write"])
const delegationTools = new Set(["spawn_agent", "delegate_task", "agent", "task"])
const eventName = (event) => event.hook_event_name || event.hookEventName || event.eventName
const sessionID = (event) => event.session_id || event.sessionId
const timestamp = (event) => {
  const value = event.timestamp
  if (Number.isFinite(value) && Math.abs(value) <= 8.64e15) return new Date(value).toISOString()
  if (typeof value === "string" && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString()
  return new Date().toISOString()
}
const promptOf = (event) => event.prompt || event.initial_prompt || event.initialPrompt || ""
const isAwPrompt = (event) => {
  const prompt = promptOf(event)
  return typeof prompt === "string" && /(?:^\s*[$/]aw(?:\s|$)|\s\$aw\s*$)/i.test(prompt)
}
const safeSession = (host, id) => createHash("sha256").update(`${host}\0${id}`).digest("hex")
const safeSignature = (event) => createHash("sha256")
  .update(`${event.tool_name || event.toolName || "tool"}\0${JSON.stringify(event.tool_input ?? event.toolInput ?? event.toolArgs ?? {})}`)
  .digest("hex")
  .slice(0, 20)
const hookDir = (stateDir) => join(stateDir, "hooks")
const hookPath = (stateDir, host, id) => join(hookDir(stateDir), `${safeSession(host, id)}.jsonl`)
const readLines = (path) => existsSync(path)
  ? readFileSync(path, "utf8").split(/\r?\n/).filter(Boolean).flatMap((line) => {
    try { return [JSON.parse(line)] } catch { return [] }
  })
  : []
const appendEvent = (path, item) => {
  mkdirSync(dirname(path), { recursive: true })
  appendFileSync(path, `${JSON.stringify(item)}\n`)
}
const routeFromEvent = (event) => {
  const serialized = JSON.stringify(event.tool_input ?? event.toolInput ?? event.toolArgs ?? "")
  return serialized.match(/workflows[\\/](explore|diagnose|fix|implement|review)\.md/)?.[1] || null
}
const cleanModel = (value) => typeof value === "string" && value.trim() ? value.trim() : null
const mixedModel = (values) => {
  const models = [...new Set(values.filter(Boolean))]
  return models.length === 1 ? models[0] : models.length > 1 ? `mixed:${models.join(",")}` : null
}
const tokenCount = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null
const nativeUsage = (event) => {
  for (const usage of [event?.usage, event?.token_usage, event?.tokenUsage, event?.tokens]) {
    const input = tokenCount(usage?.input_tokens ?? usage?.inputTokens)
    const output = tokenCount(usage?.output_tokens ?? usage?.outputTokens)
    const total = tokenCount(usage?.total_tokens ?? usage?.totalTokens ?? usage)
      ?? (input !== null && output !== null ? tokenCount(input + output) : null)
    const cached = tokenCount(usage?.cached_input_tokens ?? usage?.input_tokens_details?.cached_tokens ?? usage?.cachedInputTokens)
    if (total !== null) return { total, input, output, cached }
  }
  return null
}
const actor = ({ used, requested, resolved, usage, fallbackReason = null }) => ({
  used,
  requested_model: requested || null,
  resolved_model: resolved || null,
  fallback_reason: requested && resolved && requested !== resolved ? fallbackReason || "unapproved-runtime-mismatch" : null,
  model_source: resolved ? "native" : "unknown",
  token_source: usage?.total == null ? "unknown" : "native",
  tokens: usage?.total ?? null,
  cached_input_tokens: usage?.cached ?? null,
  output_tokens: usage?.output ?? null,
})
const childRef = (value) => {
  const id = value?.agent_id || value?.agentId || value?.child_id || value?.childId || value?.threadId || value?.taskId
  return typeof id === "string" && id ? createHash("sha256").update(id).digest("hex") : null
}
const childRole = (value) => {
  const role = value?.agent_type || value?.agentType || value?.agent_name || value?.agentName || value?.role || value?.subagent_type
  return /teacher/i.test(typeof role === "string" ? role : "") ? "teacher" : "worker"
}
const childEvent = (event, atMs, phase) => {
  const result = phase === "tool"
    ? event.tool_response ?? event.tool_result ?? event.toolResult ?? event.toolResponse
    : event
  const input = event.tool_input ?? event.toolInput ?? event.toolArgs
  if (phase === "tool" && (result?.error || result?.resultType === "failure" || result?.result_type === "failure")) return null
  const model = cleanModel(result?.model)
  return {
    type: childRole(result) === "teacher" || childRole(input) === "teacher" || teacherModels.has(model) || teacherModels.has(input?.target?.model) ? "teacher" : "worker",
    child_phase: phase,
    child_ref: childRef(result) || childRef(event),
    at_ms: atMs,
    model,
    usage: nativeUsage(result),
  }
}
const collectChildren = (events) => {
  const children = []
  for (const event of events.filter((item) => item.type === "worker" || item.type === "teacher")) {
    const exact = event.child_ref && children.find((child) => child.child_ref === event.child_ref)
    const candidates = children.filter((child) => child.type === event.type && !child.phases.has(event.child_phase) &&
      (!child.child_ref || !event.child_ref) && (!child.model || !event.model || child.model === event.model))
    const child = exact || (candidates.length === 1 ? candidates[0] : null)
    if (!child) {
      children.push({ ...event, phases: new Set([event.child_phase]) })
      continue
    }
    child.phases.add(event.child_phase)
    child.child_ref ||= event.child_ref
    child.model = event.model || child.model
    if (event.type === "teacher") child.type = "teacher"
    if (event.usage && (event.child_phase === "stop" || !child.usage || !child.phases.has("stop"))) child.usage = event.usage
  }
  return children
}
const childUsage = (children) => {
  const sum = (field) => children.length && children.every((child) => child.usage?.[field] != null)
    ? tokenCount(children.reduce((total, child) => total + child.usage[field], 0)) : null
  return { total: sum("total"), cached: sum("cached"), output: sum("output") }
}
const blankQuality = {
  verify_id: null,
  verify_exit_code: null,
  semantic_success: null,
  scope_covered: null,
  scope_total: null,
  review_pass: null,
  forbidden_changes: null,
}

export const handleHook = (host, event, options = {}) => {
  if (!supportedHosts.has(host)) throw new Error(`unsupported hook host: ${host}`)
  if (!event || typeof event !== "object") return { run: null }
  const id = sessionID(event)
  if (typeof id !== "string" || !id) return { run: null }
  const stateDir = options.stateDir || process.env.AW_STATE_DIR || join(homedir(), ".local", "state", "aw")
  const playbookPath = options.playbookPath || process.env.AW_PLAYBOOK_PATH || defaultPlaybookPath
  const turnID = host === "codex" && typeof event.turn_id === "string" && event.turn_id.length > 0 && event.turn_id.length <= 300
    ? event.turn_id : null
  const scopeID = turnID ? `${id}\0${turnID}` : id
  const path = hookPath(stateDir, host, scopeID)
  const name = eventName(event)

  const promptSubmitted = name === "UserPromptSubmit" || name === "userPromptSubmitted"
  if ((promptSubmitted || name === "SessionStart" || name === "sessionStart") && isAwPrompt(event)) {
    const existing = turnID ? readLines(path) : []
    if (existing.some((item) => item.type === "closed")) return { run: null }
    const active = existing.findLast((item) => item.type === "activate")
    if (active) return { run: null, run_id: active.run_id, run_context_token: active.run_context_token, playbook_version: active.playbook_version }
    const playbook = JSON.parse(readFileSync(playbookPath, "utf8"))
    if (playbook.schema_version !== 4 || !playbook.defaults?.prompt_profile_id) throw new Error("AW lifecycle adapter requires playbook v4")
    const at = timestamp(event)
    const runID = `${host}:${safeSession(host, scopeID).slice(0, 20)}:${Date.parse(at)}`
    const contextToken = turnID ? createRunContext({ runID, profileHost: host, playbookVersion: playbook.version,
      scopeRef: safeSession(host, scopeID), stateDir }) : null
    appendEvent(path, {
      type: "activate",
      at,
      run_id: runID,
      run_context_token: contextToken,
      scope_ref: safeSession(host, scopeID),
      main_model: cleanModel(event.model),
      playbook_version: playbook.version,
      selection_started_at: Date.now(),
      harness_version: options.harnessVersion || event.harness_version || event.harnessVersion || null,
    })
    return { run: null, run_id: runID, run_context_token: contextToken, playbook_version: playbook.version }
  }

  const prior = readLines(path)
  const activation = prior.findLast((item) => item.type === "activate")
  if (!activation) return { run: null }
  if (turnID && activation.scope_ref !== safeSession(host, scopeID)) return { run: null }
  if (promptSubmitted && !turnID) {
    unlinkSync(path)
    return { run: null }
  }
  if (name === "Interrupt") {
    if (activation.run_context_token) closeRunContext({ token: activation.run_context_token, stateDir })
    writeFileSync(path, `${JSON.stringify({ type: "closed", run_id: activation.run_id })}\n`)
    return { run: null }
  }

  const atMs = Math.max(0, Date.parse(timestamp(event)) - Date.parse(activation.at))
  const toolName = event.tool_name || event.toolName
  if (name === "PostToolUse" || name === "postToolUse") {
    appendEvent(path, {
      type: "tool",
      at_ms: atMs,
      action: actionTools.has(toolName) ? 1 : 0,
      route: routeFromEvent(event),
      tool_category: `${event.tool_name || event.toolName || "unknown"}`.toLowerCase(),
      signature: safeSignature(event),
    })
    if (typeof toolName === "string" && delegationTools.has(toolName.toLowerCase().split("__").at(-1))) {
      const child = childEvent(event, atMs, "tool")
      if (child) appendEvent(path, child)
    }
    return { run: null, run_id: activation.run_id }
  }
  if (["SubagentStart", "subagentStart", "SubagentStop", "subagentStop"].includes(name)) {
    const child = childEvent(event, atMs, name.toLowerCase().endsWith("stop") ? "stop" : "start")
    if (!child.usage && child.child_phase === "stop" && host === "codex") {
      child.usage = codexTurnUsage(event.agent_transcript_path, event.agent_id, turnID, true)
    }
    appendEvent(path, child)
    return { run: null, run_id: activation.run_id }
  }
  if (name === "ErrorOccurred" || name === "errorOccurred") {
    appendEvent(path, { type: "error", at_ms: atMs })
    return { run: null, run_id: activation.run_id }
  }
  if (!["Stop", "agentStop", "SessionEnd", "sessionEnd"].includes(name)) return { run: null, run_id: activation.run_id }

  const events = prior.slice(prior.findLastIndex((item) => item.type === "activate"))
  const children = collectChildren(events)
  const workers = children.filter((item) => item.type === "worker")
  const teachers = children.filter((item) => item.type === "teacher")
  const routes = events.map((item) => item.route).filter(Boolean)
  const mainModel = activation.main_model || cleanModel(event.model)
  const workerModel = mixedModel(workers.map((item) => item.model))
  const teacherModel = mixedModel(teachers.map((item) => item.model))
  const policy = readSelectionReceipt({ runID: activation.run_id, profileHost: host, playbookVersion: activation.playbook_version, startedAt: activation.selection_started_at, stateDir })
  const selected = policy.receipt
  if (activation.run_context_token) closeRunContext({ token: activation.run_context_token, stateDir })
  const route = selected?.route || routes.at(-1) || (teachers.length ? "teacher" : workers.length ? "unknown" : "direct")
  const timeline = [...events.filter((item) => item.type === "tool" || item.type === "error"), ...children]
    .sort((left, right) => left.at_ms - right.at_ms).map((item) => ({
    at_ms: item.at_ms ?? null,
    actor: item.type === "worker" ? "worker" : item.type === "teacher" ? "teacher" : "main",
    phase: item.route || route,
    event: item.type === "tool" ? (item.tool_category === "read" ? "read" : "tool") : item.type,
    duration_ms: null,
    input_tokens: item.usage?.input ?? null,
    output_tokens: item.usage?.output ?? null,
    tool_category: item.tool_category || null,
    result_code: item.type === "error" ? "error" : null,
    signature: item.signature || null,
    revision: null,
    changed: null,
    information_gain: null,
  }))
  const loadedFiles = [...new Set(routes.map((item) => `workflows/${item}.md`))]
  const run = appendRun({
    schema_version: 4,
    kind: "run",
    run_id: activation.run_id,
    at: activation.at,
    host,
    frontend_host: selected?.frontend_host || host,
    provider_host: host,
    harness_version: activation.harness_version,
    route,
    task: { id: selected?.task_id || "unknown", snapshot_id: selected?.snapshot_id || null,
      check_version: selected?.check_version || null, class: selected?.task_class || "unknown", complexity: selected?.complexity || "unknown" },
    recipe_id: selected?.recipe_id || "unknown",
    playbook_version: activation.playbook_version,
    prompt: {
      profile_id: selected?.prompt_profile_id || "unknown",
      component_ids: loadedFiles,
      component_tokens: null,
      loaded_files: loadedFiles,
      duplicate_context_tokens: null,
    },
    actors: {
      main: actor({ used: true, requested: mainModel, resolved: mainModel, usage: nativeUsage(event) ??
        (host === "codex" && name === "Stop" ? codexTurnUsage(event.transcript_path, id, turnID) : null) }),
      worker: actor({ used: workers.length > 0, requested: selected?.requested_worker_model || null, resolved: workerModel,
        fallbackReason: selected?.fallback_model && selected.fallback_model === workerModel ? selected.fallback_reason : null, usage: childUsage(workers) }),
      teacher: actor({ used: teachers.length > 0, requested: teacherModel, resolved: teacherModel, usage: childUsage(teachers) }),
    },
    quality: { ...blankQuality, policy_provenance_complete: policy.complete },
    work: {
      main_actions: events.reduce((sum, item) => sum + (item.action || 0), 0),
      worker_actions: null,
      accepted_worker_actions: null,
      parent_rework: null,
    },
    friction: {
      reroutes: Math.max(0, new Set(routes).size - 1),
      followups: Math.max(0, workers.length - 1),
      teacher_turns: teachers.length,
      errors: events.filter((item) => item.type === "error").length,
    },
    timeline,
    gauntlet: [],
    teacher: teachers.map((item, index) => ({
      turn: index + 1,
      response_type: "UNKNOWN",
      question_type: null,
      ask_id: null,
      evidence_received: null,
      decision_changed: null,
      actionable: null,
      post_teacher_green: null,
      information_gain: null,
      main_repair: null,
    })),
    outcome: events.some((item) => item.type === "error") ? "BLOCKED_ENVIRONMENT" : "PARTIAL_WITH_UNKNOWN",
    duration_ms: atMs,
  }, stateDir)
  if (turnID) writeFileSync(path, `${JSON.stringify({ type: "closed", run_id: activation.run_id })}\n`)
  else unlinkSync(path)
  writeFileSync(join(hookDir(stateDir), `last-run-${host}.json`), `${JSON.stringify({ run_id: run.run_id })}\n`)
  return { run, run_id: run.run_id }
}

// Codex delivers this structured output as developer context for this exact
// submitted turn. It is a correlation locator, never an approval or tool grant.
export const codexHookOutput = (event, result, stateDir) => {
  if (event?.hook_event_name !== "UserPromptSubmit" || !event.turn_id || !result.run_context_token) return {}
  try {
    const context = readRunContext({ token: result.run_context_token, profileHost: "codex",
      playbookVersion: result.playbook_version, ...(stateDir ? { stateDir } : {}) })
    if (context.run_id !== result.run_id || context.scope_ref !== safeSession("codex", `${sessionID(event)}\0${event.turn_id}`)) return {}
    return { hookSpecificOutput: { hookEventName: "UserPromptSubmit",
      additionalContext: `AW run selection context for this turn: --run-context ${result.run_context_token}. Use it for profile resolution. Pass the returned run_id at mission init, or use this context to attest this turn directly.` } }
  } catch { return {} }
}

const runCli = async () => {
  const hostIndex = process.argv.indexOf("--host")
  const host = hostIndex >= 0 ? process.argv[hostIndex + 1] : null
  if (!host) throw new Error("--host is required")
  const input = await new Promise((resolve, reject) => {
    let value = ""
    process.stdin.setEncoding("utf8")
    process.stdin.on("data", (chunk) => { value += chunk })
    process.stdin.on("end", () => {
      try { resolve(value.trim() ? JSON.parse(value) : {}) } catch (error) { reject(error) }
    })
    process.stdin.on("error", reject)
  })
  const result = handleHook(host, input)
  process.stdout.write(`${JSON.stringify(host === "codex" ? codexHookOutput(input, result) : {})}\n`)
}

if (process.argv[1] && realpathSync(process.argv[1]) === modulePath) {
  runCli().catch((error) => {
    process.stderr.write(`aw-hook: ${error.message}\n`)
    process.exitCode = 1
  })
}
