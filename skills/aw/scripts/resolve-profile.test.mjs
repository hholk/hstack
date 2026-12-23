import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { buildCellID } from "./evidence.mjs"
import { isAstraModel, resolveSelection } from "./resolve-profile.mjs"
import { normalizeTaskClass, TASK_CLASSES } from "./run-identity.mjs"

test("selects the native OpenCode DeepSeek 1214 worker components", () => {
  const value = resolveSelection({
    host: "opencode",
    role: "worker",
    route: "fix",
    taskClass: "bug",
    complexity: "small",
  })

  assert.equal(value.model, "venice/deepseek-v4-1-flash-1214-unrestricted")
  assert.equal(value.profile_id, "opencode-deepseek-1214-worker-v1")
  assert.equal(value.prompt_profile_id, "model-bound-v1")
  assert.deepEqual(value.components, [
    "prompts/core/worker.md",
    "contracts/worker.md",
    "prompts/models/deepseek-1214.md",
    "workflows/fix.md",
    "playbooks/recipes/bounded-v4.md",
  ])
  assert.equal(value.teacher, null)
})

test("Copilot DeepSeek binding is unsupported without native host availability", () => {
  for (const route of ["explore", "diagnose", "fix", "implement", "review", "computer-use"]) {
    for (const model of [undefined, "venice/deepseek-v4-1-flash-1017"]) {
      assert.throws(() => resolveSelection({ host: "github-copilot", role: "worker", route, model }),
        /BLOCKED_ENVIRONMENT: unsupported worker profile: github-copilot\|venice\/deepseek-v4-1-flash-1017/)
    }
  }
})

test("removed OpenCode family profiles are unknown", () => {
  assert.throws(() => resolveSelection({ host: "opencode", role: "worker", model: "venice/z-ai-glm-5-3-flash", route: "fix" }), /unknown worker profile/)
  for (const route of ["diagnose", "fix"]) {
    const value = resolveSelection({ host: "opencode", role: "worker", route })
    assert.equal(value.profile_id, "opencode-deepseek-1214-worker-v1")
    assert.equal(value.native_agent, route === "fix" ? "aw-deepseek-worker" : "aw-deepseek-reviewer")
    assert.equal(value.model_provider, "venice")
    assert.ok(value.components.includes("prompts/models/deepseek-1214.md"))
  }
})

test("Astra 6.3 uses one decision profile and a distinct Venice role after an availability failure", () => {
  for (const [host, providerHost] of [["codex"], ["opencode"], ["t3", "codex"], ["t3", "opencode"]]) {
    const input = { host, providerHost, role: "teacher", route: "teacher" }
    const codex = (providerHost || host) === "codex"
    const primary = resolveSelection(input)
    assert.equal(primary.model, codex ? "gpt-6.3-astra" : "openai/gpt-6.3-astra")
    assert.equal(primary.native_agent, "aw-teacher")
    assert.equal(primary.model_provider, "openai")
    assert.equal(primary.profile_id, "astra-63-teacher-v1")
    assert.equal(primary.components.length, 3)
    const model = codex ? "venice-responses/openai-gpt-63-astra" : "venice/openai-gpt-63-astra"
    assert.equal(primary.fallback.model, model)
    assert.ok(primary.fallback.reasons.includes("primary-http-429"))
    for (const primaryFailure of primary.fallback.reasons) {
      const next = resolveSelection({ ...input, primaryFailure })
      assert.equal(next.model, model)
      assert.equal(next.model_provider, codex ? "codex-router" : "venice")
      assert.equal(next.reasoning_effort, "high")
      assert.equal(next.native_agent, "aw-venice-teacher")
      assert.deepEqual(next.components, primary.components)
      assert.equal(next.primary_model, primary.model)
      assert.equal(next.fallback_reason, primaryFailure)
      assert.equal(next.fallback, undefined)
    }
    for (const pin of [{ model }, { model: primary.model }, { explicitModelRequest: true }]) {
      assert.equal(resolveSelection({ ...input, ...pin }).fallback, undefined)
      assert.throws(() => resolveSelection({ ...input, ...pin, primaryFailure: "provider-outage" }), /fallback blocked/)
    }
    for (const primaryFailure of ["primary-http-401", "primary-http-403", "test-failed", "bad-answer"]) {
      assert.throws(() => resolveSelection({ ...input, primaryFailure }), /fallback blocked/)
    }
    assert.throws(() => resolveSelection({ ...input, model: "unknown-teacher" }), /unsupported teacher model/)
  }
})

test("uses each host registry binding with actionable bounded budgets", () => {
  const defaults = {
    codex: "venice-responses/deepseek-v4-1-flash-1214-unrestricted",
    opencode: "venice/deepseek-v4-1-flash-1214-unrestricted",
  }
  for (const [host, model] of Object.entries(defaults)) {
    for (const route of ["explore", "diagnose", "fix", "implement", "review"]) {
      const value = resolveSelection({ host, role: "worker", route })
      assert.equal(value.model, model)
      assert.equal(value.model_provider, host === "codex" ? "codex-router" : "venice")
      assert.equal(
        value.native_agent,
        ["fix", "implement"].includes(route) ? "aw-deepseek-worker" : "aw-deepseek-reviewer",
      )
      assert.deepEqual(value.budget, { context_tokens: 3200, worker_steps: 125, failed_hypotheses: 2 })
      assert.equal(new Set(value.components).size, value.components.length)
    }
    assert.throws(() => resolveSelection({
      host, role: "worker", route: "fix", model: host === "codex" ? "gpt-5.6-luna" : "openai-codex/gpt-5.6-luna",
    }), /unknown worker profile/)
  }
})

test("computer-use uses the ordinary worker default", () => {
  const models = { codex: "venice-responses/deepseek-v4-1-flash-1214-unrestricted", opencode: "venice/deepseek-v4-1-flash-1214-unrestricted" }
  for (const [host, model] of Object.entries(models)) {
    const value = resolveSelection({ host, role: "worker", route: "computer-use" })
    assert.equal(value.model, model)
    assert.equal(value.native_agent, "aw-deepseek-worker")
    assert.ok(value.components.includes("workflows/computer-use.md"))
    assert.throws(() => resolveSelection({
      host,
      role: "worker",
      route: "computer-use",
      model: "venice/z-ai-glm-5-3-flash",
    }), /unknown worker profile/)
  }
})

test("applies one registered prompt experiment to the resolved native profile", () => {
  const registry = {
    schema_version: 1,
    worker_defaults: {
      opencode: "venice/xiaomi-mimo-v2-6-flash",
    },
    worker_profiles: {
      "opencode|venice/xiaomi-mimo-v2-6-flash": {
        id: "opencode-mimo-worker-v1",
        core: "prompts/core/worker.md",
        contract: "contracts/worker.md",
        model_delta: "prompts/models/mimo-v2.6-flash.md",
        binding: { model_provider: "venice", write_agent: "aw-deepseek-worker", read_agent: "aw-deepseek-reviewer" },
      },
    },
    teacher_profiles: {},
    teacher_default: "gpt-6.3-astra",
    prompt_profiles: {
      "model-bound-v1": { overlays: {} },
      "mimo-tight-v1": {
        overlays: { "opencode-mimo-worker-v1": "playbooks/recipes/base-v1.md" },
      },
    },
  }
  const value = resolveSelection({
    host: "opencode",
    role: "worker",
    route: "fix",
    promptProfileID: "mimo-tight-v1",
  }, { registry })

  assert.equal(value.profile_id, "opencode-mimo-worker-v1")
  assert.equal(value.prompt_profile_id, "mimo-tight-v1")
  assert.equal(value.components[3], "playbooks/recipes/base-v1.md")
  assert.throws(() => resolveSelection({
    host: "opencode",
    role: "worker",
    route: "fix",
    promptProfileID: "missing-v1",
  }, { registry }), /unknown prompt profile/)
})

test("rejects unknown models, routes, and old playbooks", () => {
  assert.throws(() => resolveSelection({
    host: "opencode",
    role: "worker",
    model: "venice/unknown",
    route: "fix",
  }), /unknown worker profile/)
  assert.throws(() => resolveSelection({
    host: "codex",
    role: "worker",
    route: "invent",
  }), /unknown route/)
  assert.throws(() => resolveSelection({
    host: "codex",
    role: "worker",
    route: "fix",
  }, { playbook: { schema_version: 3 } }), /playbook schema_version 4, 5 or 6/)
})

test("resolves cell budgets and recipe through the effective policy", () => {
  const playbook = JSON.parse(readFileSync(new URL("../playbooks/current.json", import.meta.url), "utf8"))
  playbook.cells["opencode|bug|small"] = { context_budget: 900, worker_step_budget: 17, recipe_id: "base-v1" }
  const value = resolveSelection({ host: "opencode", role: "worker", route: "fix", taskClass: "bug", complexity: "small" }, { playbook })
  assert.deepEqual(value.budget, { context_tokens: 900, worker_steps: 17, failed_hypotheses: playbook.defaults.teacher_after_failed_hypotheses })
  assert.equal(value.recipe_id, "base-v1")
  assert.ok(value.components.includes("playbooks/recipes/base-v1.md"))
  assert.equal(value.effective_policy.policy_cell_id, "opencode|bug|small")
})

test("T3 selects an explicit Codex or OpenCode provider delegate without claiming discovery", () => {
  for (const providerHost of ["codex", "opencode"]) {
    const value = resolveSelection({ host: "t3", providerHost, role: "worker", route: "fix" })
    assert.equal(value.host, "t3")
    assert.equal(value.native_agent, "aw-deepseek-worker")
    assert.equal(value.effective_policy.capabilities.profile_host, providerHost)
    assert.equal(value.effective_policy.capabilities.dispatch, "provider-delegate")
    assert.equal(value.effective_policy.capabilities.teacher_text_snapshot, false)
  }
  assert.throws(() => resolveSelection({ host: "t3", role: "worker", route: "fix" }), /requires providerHost/)
})

test("teacher inspection is additive and never selects a tool-enabled agent", () => {
  const ordinary = resolveSelection({ host: "codex", role: "teacher", route: "teacher" })
  const requested = resolveSelection({ host: "codex", role: "teacher", route: "teacher", inspectionRequest: {} })
  assert.equal(requested.native_agent, ordinary.native_agent)
  assert.equal(requested.model, ordinary.model)
  assert.equal(requested.model_provider, ordinary.model_provider)
  assert.deepEqual(requested.teacher.inspection, { status: "INELIGIBLE", reason: "INVALID_INSPECTION_CONTEXT", fallback: "WORKER_EVIDENCE", capability: "teacher-text-snapshot-v1" })
  assert.equal(Object.hasOwn(ordinary.teacher, "inspection"), false)
  assert.ok(requested.components.includes("references/teacher-inspection.md"))
})

test("rejects a teacher binding to a different registered profile", () => {
  const registry = JSON.parse(readFileSync(new URL("../prompts/profiles.json", import.meta.url), "utf8"))
  registry.teacher_bindings.codex.profile_id = "missing-teacher"
  assert.throws(() => resolveSelection({ host: "codex", role: "teacher", route: "teacher" }, { registry }), /inconsistent teacher binding/)
})

test("configured worker and teacher bindings are explicitly unverified on every host", () => {
  for (const [host, providerHost] of [["codex"], ["opencode"], ["t3", "codex"], ["t3", "opencode"]]) {
    for (const role of ["worker", "teacher"]) {
      const selected = resolveSelection({ host, providerHost, role, route: role === "worker" ? "fix" : "teacher" })
      assert.equal(selected.model_capability.status, "unverified")
      assert.equal(selected.model_capability.reason, "CONFIGURATION_ONLY")
      assert.equal(selected.model_capability.model, selected.model)
      assert.equal(selected.frontend_host, host)
      assert.equal(selected.provider_host, providerHost || host)
    }
  }
})

test("all native and T3 worker routes select 1214, then Terra only on confirmed unavailability", () => {
  for (const [host, providerHost] of [["codex", "codex"], ["opencode", "opencode"], ["t3", "codex"], ["t3", "opencode"]]) {
    const codex = providerHost === "codex"
    for (const route of ["explore", "diagnose", "fix", "implement", "review", "computer-use"]) {
      const input = { host, providerHost, role: "worker", route }
      const selected = resolveSelection(input)
      const role = ["fix", "implement", "computer-use"].includes(route) ? "worker" : "reviewer"
      assert.equal(selected.model, codex ? "venice-responses/deepseek-v4-1-flash-1214-unrestricted" : "venice/deepseek-v4-1-flash-1214-unrestricted")
      assert.equal(selected.model_provider, codex ? "codex-router" : "venice")
      assert.equal(selected.native_agent, "aw-deepseek-" + role)
      assert.equal(selected.reasoning_effort, undefined)
      assert.equal(selected.fallback.model, codex ? "gpt-6.1-terra" : "openai/gpt-6.1-terra")
      assert.ok(selected.fallback.reasons.includes("primary-spend-limit"))
      assert.ok(selected.fallback.reasons.includes("primary-http-429"))
      for (const primaryFailure of selected.fallback.reasons) {
        const substitute = resolveSelection({ ...input, primaryFailure })
        assert.equal(substitute.model, selected.fallback.model)
        assert.equal(substitute.model_provider, "openai")
        assert.equal(substitute.reasoning_effort, "medium")
        assert.equal(substitute.native_agent, "aw-" + role)
        assert.equal(substitute.primary_model, selected.model)
        assert.equal(substitute.fallback_reason, primaryFailure)
        assert.equal(substitute.fallback, undefined)
        assert.deepEqual(substitute.budget, selected.budget)
      }
      for (const pin of [{ model: selected.model }, { model: selected.fallback.model }, { explicitModelRequest: true }]) {
        assert.equal(resolveSelection({ ...input, ...pin }).fallback, undefined)
        assert.throws(() => resolveSelection({ ...input, ...pin, primaryFailure: "provider-outage" }), /fallback blocked/)
      }
    }
  }
})

test("removed Luna selections and automatic model substitutions are rejected", () => {
  for (const host of ["codex", "opencode"]) {
    for (const model of ["gpt-6-luna", "venice/openai-gpt-6-luna"]) {
      assert.throws(() => resolveSelection({ host, role: "worker", route: "fix", model }), /unknown worker profile/)
    }
    for (const primaryFailure of ["primary-http-401", "primary-http-403", "test-failed", "UNKNOWN"]) {
      assert.throws(() => resolveSelection({ host, role: "worker", route: "fix", primaryFailure }), /fallback blocked/)
    }
  }
})

test("configured models never activate a provenance cell without supplied actor evidence", () => {
  const registry = JSON.parse(readFileSync(new URL("../prompts/profiles.json", import.meta.url), "utf8"))
  const playbook = JSON.parse(readFileSync(new URL("../playbooks/current.json", import.meta.url), "utf8"))
  const actor = (model) => ({ used: true, requested_model: model, resolved_model: model, model_source: "provider", fallback_reason: null })
  const actors = { main: actor(registry.main_default), worker: actor(registry.worker_defaults.opencode), teacher: { used: false } }
  const input = { host: "opencode", role: "worker", route: "fix", taskClass: "bug", complexity: "small" }
  const cellID = buildCellID({ ...input, actors, task: { class: "bug", complexity: "small" }, promptProfileID: playbook.defaults.prompt_profile_id })
  playbook.cells[cellID] = { context_budget: 500 }
  assert.equal(resolveSelection(input, { playbook }).budget.context_tokens, playbook.defaults.context_budget)
  assert.equal(resolveSelection({ ...input, actors }, { playbook }).budget.context_tokens, 500)
})

test("eligible inspection stays unsupported on both native teacher hosts and T3 delegates", () => {
  const scope = { task_id: "task", objective_revision: "rev1", blocker_id: "blocker", state_id: "state" }
  const request = { ...scope, unresolved: true, last_progress_sequence: 0,
    attempts: [1, 2].map((sequence) => ({ ...scope, attempt_id: `attempt${sequence}`, sequence,
      status: "completed", outcome: "no_progress", failure_kind: "technical", main_verified: true,
      hypothesis: `hypothesis${sequence}`, action_ref: `action${sequence}`, result_ref: `result${sequence}`,
      before_state: "state", after_state: "state" })),
    main_confirmation: { ...scope, evidence_ref: "main-check", attempt_ids: ["attempt1", "attempt2"] },
  }
  for (const input of [{ host: "codex" }, { host: "opencode" }, { host: "t3", providerHost: "codex" }, { host: "t3", providerHost: "opencode" }]) {
    const value = resolveSelection({ ...input, role: "teacher", route: "teacher", inspectionRequest: request })
    assert.equal(value.teacher.inspection.status, "UNSUPPORTED_HOST")
    assert.equal(value.teacher.inspection.reason, "UNSUPPORTED_HOST")
    assert.equal(value.teacher.inspection.fallback, "WORKER_EVIDENCE")
    assert.equal(value.native_agent, "aw-teacher")
    assert.equal(value.effective_policy.capabilities.teacher_text_snapshot, false)
  }
})

test("programmatic resolver rejects unproved actor metadata instead of converting intent to proof", () => {
  const input = { host: "opencode", role: "worker", route: "fix" }
  const actor = (model) => ({ used: true, requested_model: model, resolved_model: model, model_source: "native" })
  const actors = { main: actor("venice/deepseek-v4-1-flash-1017"), worker: actor("venice/deepseek-v4-1-flash-1214-unrestricted"), teacher: { used: false } }
  assert.equal(resolveSelection({ ...input, actors }).model, actors.worker.resolved_model)
  for (const model_source of [undefined, "unknown"]) {
    assert.throws(() => resolveSelection({ ...input, actors: { ...actors, worker: { ...actors.worker, model_source } } }), /native or provider model_source/)
  }
  assert.throws(() => resolveSelection({ ...input, actors: { ...actors, worker: { ...actors.worker, requested_model: "venice/other", fallback_reason: "provider-error" } } }), /explicit fallback provenance/)
})

test("registry selections ignore inherited defaults, routes, profiles and overlays", () => {
  const fresh = () => JSON.parse(readFileSync(new URL("../prompts/profiles.json", import.meta.url), "utf8"))
  const input = { host: "codex", role: "worker", route: "fix" }
  let registry = fresh()
  registry.worker_defaults = Object.create(registry.worker_defaults)
  assert.throws(() => resolveSelection(input, { registry }), /missing default worker model/)
  registry = fresh()
  registry.worker_profiles = Object.create(registry.worker_profiles)
  assert.throws(() => resolveSelection(input, { registry }), /unknown worker profile/)
  registry = fresh()
  registry.prompt_profiles = Object.create(registry.prompt_profiles)
  assert.throws(() => resolveSelection(input, { registry }), /unknown prompt profile/)
  registry = fresh()
  registry.worker_route_models = Object.create({ fix: { codex: "not-registered" } })
  assert.equal(resolveSelection(input, { registry }).model, "venice-responses/deepseek-v4-1-flash-1214-unrestricted")
  registry = fresh()
  registry.worker_route_models.fix = Object.create({ codex: "not-registered" })
  assert.equal(resolveSelection(input, { registry }).model, "venice-responses/deepseek-v4-1-flash-1214-unrestricted")
  registry = fresh()
  registry.prompt_profiles["model-bound-v1"].overlays = Object.create({ "codex-deepseek-1214-worker-v1": "not-a-component" })
  assert.equal(resolveSelection(input, { registry }).model, "venice-responses/deepseek-v4-1-flash-1214-unrestricted")
  registry = fresh()
  registry.teacher_bindings = Object.create(registry.teacher_bindings)
  assert.throws(() => resolveSelection({ host: "codex", role: "teacher", route: "teacher" }, { registry }), /unsupported teacher host/)
})


test("reports canonical classes without changing the stated task class", () => {
  assert.deepEqual(TASK_CLASSES, [
    "bugfix", "feature", "refactor", "diagnosis", "review", "research", "ui", "release", "ops", "docs", "architecture", "unknown",
  ])
  for (const value of TASK_CLASSES) assert.equal(normalizeTaskClass(value), value)
  const aliases = {
    bugfix: ["known-bug", "diagnosed-bug", "bug", "fix"],
    feature: ["known-change", "implement", "implementation"],
    diagnosis: ["unknown-bug", "debugging", "usage-diagnosis", "account-usage"],
    research: ["read-only-map", "explore"],
    ui: ["ui-ux", "frontend"],
    refactor: ["repo-cleanup"],
    architecture: ["technical-decision"],
  }
  for (const [canonical, values] of Object.entries(aliases)) {
    for (const value of values) assert.equal(normalizeTaskClass(value), canonical)
  }
  assert.equal(normalizeTaskClass(" Known_Bug "), "bugfix")
  for (const value of [undefined, null, 4, "toString", "Custom/Import"]) assert.equal(normalizeTaskClass(value), "unknown")
  const input = { host: "opencode", role: "worker", route: "fix", complexity: "small" }
  for (const [raw, canonical] of [["bug", "bugfix"], ["Custom/Import", "unknown"]]) {
    const selection = resolveSelection({ ...input, taskClass: raw })
    assert.equal(selection.task_class, raw)
    assert.equal(selection.canonical_task_class, canonical)
  }
  assert.equal(resolveSelection(input).canonical_task_class, "unknown")
})

test("recommends skills deterministically from route, class and explicit signals", () => {
  const input = { host: "opencode", role: "worker", route: "review", taskClass: "frontend" }
  const signals = ["retry", "typescript", "pr", "repeat-error", "repeat-hypothesis", "ui", "typescript", "other"]
  const selected = resolveSelection({ ...input, signals })
  assert.ok(selected.recommended_hstack_skills.length <= 2)
  assert.deepEqual(selected.recommended_hstack_skills, resolveSelection({ ...input, signals: [...signals].reverse() }).recommended_hstack_skills)
  assert.deepEqual(selected.components, resolveSelection(input).components)
  const teacher = resolveSelection({ ...input, role: "teacher", route: "teacher", signals })
  assert.deepEqual(teacher.recommended_hstack_skills, [])
})

test("rejects free DeepSeek mirrors and enforces Venice DeepSeek 1214 workers", () => {
  for (const host of ["codex", "opencode"]) {
    assert.throws(() => resolveSelection({ host, role: "worker", route: "fix", model: "opencode/deepseek-v4.1-flash-free" }), /unknown worker profile/)
  }
})

test("selects Antigravity Gemini 4 Neon as teacher on T3 when main itself runs Astra", () => {
  for (const astra of [
    "gpt-6.3-astra",
    "openai/gpt-6.3-astra",
    "openai/gpt-6.3-astra#high",
    "venice-responses/openai-gpt-63-astra",
    "venice/openai-gpt-63-astra",
    "venice-responses/openai-gpt-63-astra-pro",
    "bedrock:openai.gpt-6-astra",
  ]) {
    assert.equal(isAstraModel(astra), true, astra)
    for (const providerHost of ["codex", "opencode"]) {
      const selected = resolveSelection({ host: "t3", providerHost, role: "teacher", route: "teacher", mainModel: astra })
      assert.equal(selected.model, "gemini-4-neon")
      assert.equal(selected.model_provider, "antigravity")
      assert.equal(selected.provider_instance_id, "antigravity")
      assert.equal(selected.thought_level, "high")
      assert.equal(selected.native_agent, null)
      assert.equal(selected.profile_id, "antigravity-neon-teacher-v1")
      assert.equal(selected.teacher_selection_reason, "MAIN_IS_ASTRA")
      assert.equal(selected.provider_host, providerHost)
      assert.equal(selected.model_capability.provider_host, "antigravity")
      assert.equal(selected.fallback, undefined)
      assert.deepEqual(selected.components, [
        "prompts/core/teacher.md",
        "contracts/teacher.md",
        "prompts/models/gemini-4-neon.md",
      ])
    }
  }
  for (const nonAstra of ["gemini-4-neon", "gpt-6.1-terra", "gpt-6.2-sol", "venice-responses/deepseek-v4-1-flash-1214-unrestricted", "claude-opus-5-5"]) {
    assert.equal(isAstraModel(nonAstra), false, nonAstra)
    const selected = resolveSelection({ host: "t3", providerHost: "codex", role: "teacher", route: "teacher", mainModel: nonAstra })
    assert.equal(selected.model, "gpt-6.3-astra")
    assert.equal(selected.profile_id, "astra-63-teacher-v1")
  }
  // Observed Astra main in actors also triggers Antigravity Neon teacher on T3.
  const actor = (model) => ({ used: true, requested_model: model, resolved_model: model, model_source: "native" })
  const fromActors = resolveSelection({
    host: "t3", providerHost: "codex", role: "teacher", route: "teacher",
    actors: { main: actor("gpt-6.3-astra"), worker: { used: false }, teacher: actor("gemini-4-neon") },
  })
  assert.equal(fromActors.model, "gemini-4-neon")
  assert.equal(fromActors.teacher_selection_reason, "MAIN_IS_ASTRA")
  // Conflicting mainModel and observed actors.main is rejected.
  assert.throws(() => resolveSelection({
    host: "t3", providerHost: "codex", role: "teacher", route: "teacher", mainModel: "gpt-6.2-sol",
    actors: { main: actor("gpt-6.3-astra"), worker: { used: false }, teacher: { used: false } },
  }), /mainModel must match/)
  // Non-T3 hosts fail closed when main is Astra because Antigravity is a T3 provider.
  for (const host of ["codex", "opencode"]) {
    assert.throws(() => resolveSelection({ host, role: "teacher", route: "teacher", mainModel: "gpt-6.3-astra" }),
      /BLOCKED_ENVIRONMENT: antigravity\/gemini-4-neon teacher requires --host t3/)
  }
  // No silent fallback back to Astra when Antigravity fails.
  assert.throws(() => resolveSelection({
    host: "t3", providerHost: "codex", role: "teacher", route: "teacher", mainModel: "gpt-6.3-astra", primaryFailure: "primary-http-429",
  }), /fallback blocked/)
  // Explicit gemini-4-neon request on T3 resolves to Antigravity Neon.
  const explicit = resolveSelection({ host: "t3", providerHost: "codex", role: "teacher", route: "teacher", model: "gemini-4-neon" })
  assert.equal(explicit.model, "gemini-4-neon")
  assert.equal(explicit.provider_instance_id, "antigravity")
})

test("standard and large teacher policies agree across Astra and Neon bindings", () => {
  const input = { host: "t3", providerHost: "codex", role: "teacher", route: "teacher", astraSpent: 8400, astraCached: 5000 }
  for (const mainModel of ["gpt-6.2-sol", "gpt-6.3-astra"]) {
    for (const [complexity, target, max_asks, max_turns] of [["small", 4500, 2, 4], ["medium", 4500, 2, 4], ["large", 9000, 5, 7]]) {
      const { teacher } = resolveSelection({ ...input, mainModel, complexity })
      assert.equal(teacher.astra.target, target)
      assert.equal(teacher.astra.remaining, target - 3400)
      assert.equal(teacher.max_asks, max_asks)
      assert.equal(teacher.max_turns, max_turns)
    }
  }
})
