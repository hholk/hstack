import test from "node:test"
import assert from "node:assert/strict"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { buildCellID } from "./evidence.mjs"
import { readSelectionReceipt } from "./selection-receipt.mjs"
import { closeRunContext, createRunContext } from "./run-context.mjs"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const registry = JSON.parse(readFileSync(join(root, "prompts/profiles.json"), "utf8"))
const current = JSON.parse(readFileSync(join(root, "playbooks/current.json"), "utf8"))
const actor = (model) => ({ used: true, requested_model: model, resolved_model: model, model_source: "provider", fallback_reason: null })
const actors = { main: actor(registry.main_default), worker: actor(registry.worker_defaults.opencode), teacher: { used: false } }
const base = ["--host", "opencode", "--role", "worker", "--route", "fix", "--task-class", "bug", "--complexity", "small"]
const run = (args) => spawnSync(process.execPath, [join(root, "scripts/resolve-profile.mjs"), ...base, ...args], {
  encoding: "utf8", timeout: 5000, env: { ...process.env, AW_RUN_ID: "", AW_RUN_CONTEXT: "" },
})
const json = (path, value) => { writeFileSync(path, JSON.stringify(value)); return path }
const fixture = () => mkdtempSync(join(tmpdir(), "aw-resolver-cli-"))

test("installed skill symlink runs the real resolver CLI", () => {
  const dir = fixture()
  try {
    symlinkSync(root, join(dir, "aw"), "dir")
    const result = spawnSync(process.execPath, [join(dir, "aw/scripts/resolve-profile.mjs"), ...base], {
      encoding: "utf8", timeout: 5000, env: { ...process.env, AW_RUN_ID: "", AW_RUN_CONTEXT: "" },
    })
    assert.equal(result.status, 0, result.stderr)
    const selected = JSON.parse(result.stdout)
    assert.equal(selected.model, registry.worker_defaults.opencode)
    assert.equal(selected.native_agent, "aw-deepseek-worker")
  } finally { rmSync(dir, { recursive: true }) }
})

test("CLI modules remain importable from stdin without running their entrypoints", () => {
  const result = spawnSync(process.execPath, ["--input-type=module", "-"], {
    input: `await import(${JSON.stringify(new URL("./resolve-profile.mjs", import.meta.url).href)}); await import(${JSON.stringify(new URL("./install-agents.mjs", import.meta.url).href)}); process.stdout.write("imported")`,
    encoding: "utf8", timeout: 5000, env: { ...process.env, AW_RUN_ID: "", AW_RUN_CONTEXT: "" },
  })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout, "imported")
})

test("normal resolver CLI selects an exact promoted cell only with observed actor metadata", () => {
  const dir = fixture()
  try {
    const cellID = buildCellID({ host: "opencode", actors, route: "fix", task: { class: "bug", complexity: "small" }, promptProfileID: current.defaults.prompt_profile_id })
    const book = json(join(dir, "policy.json"), { ...current, cells: { [cellID]: { context_budget: 500, recipe_id: "base-v1" } } })
    const metadata = json(join(dir, "actors.json"), actors)
    const observed = run(["--playbook", book, "--actors", metadata])
    assert.equal(observed.status, 0, observed.stderr)
    const selected = JSON.parse(observed.stdout)
    assert.equal(selected.effective_policy.policy_cell_id, cellID)
    assert.equal(selected.budget.context_tokens, 500)
    assert.equal(selected.recipe_id, "base-v1")
    const absent = run(["--playbook", book])
    assert.equal(absent.status, 0, absent.stderr)
    assert.equal(JSON.parse(absent.stdout).budget.context_tokens, current.defaults.context_budget)
    assert.equal(JSON.parse(absent.stdout).effective_policy.policy_cell_id, null)
    assert.deepEqual(JSON.parse(readFileSync(metadata, "utf8")), actors)
  } finally { rmSync(dir, { recursive: true }) }
})

test("CLI rejects unknown model sources, missing actual models, mismatched workers and raw fields", () => {
  const dir = fixture()
  try {
    for (const change of [{ model_source: "unknown" }, { model_source: undefined }, { resolved_model: null },
      { resolved_model: "venice/other", requested_model: "venice/other" }, { transcript: "private raw text" }]) {
      const metadata = json(join(dir, "actors.json"), { ...actors, worker: { ...actors.worker, ...change } })
      const value = run(["--actors", metadata])
      assert.equal(value.status, 1)
      assert.equal(value.stdout, "")
      assert.match(value.stderr, /requires requested and resolved models|must match the selected worker|supported actor metadata/)
    }
    writeFileSync(join(dir, "actors.json"), " ".repeat(16385))
    assert.match(run(["--actors", join(dir, "actors.json")]).stderr, /exceeds 16384 bytes/)
    assert.match(run(["--actors"]).stderr, /--actors requires a value/)
  } finally { rmSync(dir, { recursive: true }) }
})

const lesson = (id, patch = {}) => ({
  id, project_id: "project-a", project_versions: ["rev-a"], policy_versions: [current.version],
  prerequisites: { runtime: "node22" }, instruction: "Use the declared package test command for this project.",
  author: "author-a", review: { decision: "approve", reviewed_by: "reviewer-b", reviewed_at: "2020-01-01T00:00:00Z" },
  expires_at: "2099-01-01T00:00:00Z", ...patch,
})
test("normal worker CLI returns only current reviewed lessons for exact project, policy and prerequisites", () => {
  const dir = fixture()
  try {
    const lessons = json(join(dir, "lessons.json"), [lesson("current"), lesson("wrong-project", { project_id: "other" }),
      lesson("wrong-version", { project_versions: ["rev-b"] }), lesson("wrong-policy", { policy_versions: ["acceptance-routing-v0"] }),
      lesson("wrong-prerequisite", { prerequisites: { runtime: "different" } }), lesson("expired", { expires_at: "2021-01-01T00:00:00Z" })])
    const prerequisites = json(join(dir, "prerequisites.json"), { runtime: "node22" })
    const args = ["--lessons", lessons, "--project", "project-a", "--project-version", "rev-a", "--prerequisites", prerequisites]
    const selected = run(args)
    assert.equal(selected.status, 0, selected.stderr)
    assert.deepEqual(JSON.parse(selected.stdout).lessons.map((entry) => entry.id), ["current"])
    assert.equal(JSON.parse(selected.stdout).lessons[0].instruction, lesson("current").instruction)
    assert.match(run([...args, "--project-version", "rev-b"]).stderr, /may be supplied only once/)
    // A separate invocation with mismatched context cannot reuse a previous selection.
    const mismatch = run(["--lessons", lessons, "--project", "other-project", "--project-version", "rev-a", "--prerequisites", prerequisites])
    assert.equal(mismatch.status, 0, mismatch.stderr)
    assert.deepEqual(JSON.parse(mismatch.stdout).lessons, [])
    assert.match(run(["--lessons", lessons]).stderr, /requires --project/)
    const teacher = spawnSync(process.execPath, [join(root, "scripts/resolve-profile.mjs"), "--host", "codex", "--role", "teacher", "--route", "teacher", ...args], { encoding: "utf8", env: { ...process.env, AW_RUN_ID: "", AW_RUN_CONTEXT: "" } })
    assert.equal(teacher.status, 0, teacher.stderr)
    assert.equal(Object.hasOwn(JSON.parse(teacher.stdout), "lessons"), false)
    assert.equal(JSON.parse(teacher.stdout).native_agent, "aw-teacher")
  } finally { rmSync(dir, { recursive: true }) }
})

test("resolver records explicit run selection using actual T3 provider host without prompts", () => {
  const dir = fixture()
  try {
    const invocation = (args, runID = "") => spawnSync(process.execPath, [join(root, "scripts/resolve-profile.mjs"), ...args], {
      encoding: "utf8", env: { ...process.env, AW_RUN_ID: runID, AW_RUN_CONTEXT: "", AW_STATE_DIR: dir },
    })
    const selected = invocation(["--host", "t3", "--provider-host", "opencode", "--role", "worker", "--route", "fix", "--task-class", "bug", "--complexity", "small", "--run-id", "resolver-explicit-run",
      "--task-id", "fixture-a", "--snapshot-id", "sha256:fixture-rev-a", "--check-version", "acceptance-v1"])
    assert.equal(selected.status, 0, selected.stderr)
    assert.equal(JSON.parse(selected.stdout).selection_receipt.status, "RECORDED")
    const receipt = readSelectionReceipt({ runID: "resolver-explicit-run", profileHost: "opencode", playbookVersion: current.version,
      startedAt: 0, endedAt: Date.now(), stateDir: dir })
    assert.equal(receipt.complete, true, receipt.reason)
    assert.equal(receipt.receipt.profile_host, "opencode")
    assert.equal(receipt.receipt.frontend_host, "t3")
    assert.equal(receipt.receipt.provider_host, "opencode")
    assert.equal(receipt.receipt.task_id, "fixture-a")
    assert.equal(receipt.receipt.snapshot_id, "sha256:fixture-rev-a")
    assert.equal(receipt.receipt.check_version, "acceptance-v1")
    assert.equal(JSON.parse(selected.stdout).model_capability.status, "unverified")
    assert.equal(receipt.receipt.playbook_version, current.version)
    assert.equal(receipt.receipt.recipe_id, current.defaults.recipe_id)
    assert.equal(receipt.receipt.prompt_profile_id, current.defaults.prompt_profile_id)
    assert.equal(receipt.receipt.route, "fix")
    assert.equal(receipt.receipt.task_class, "bug")
    assert.equal(receipt.receipt.complexity, "small")
    assert.equal(receipt.receipt.requested_worker_model, registry.worker_defaults.opencode)
    assert.equal(Object.hasOwn(receipt.receipt, "lessons"), false)
    const envRun = invocation(base, "resolver-environment-run")
    assert.equal(envRun.status, 0, envRun.stderr)
    assert.equal(readSelectionReceipt({ runID: "resolver-environment-run", profileHost: "opencode", playbookVersion: current.version,
      startedAt: 0, endedAt: Date.now(), stateDir: dir }).complete, true)
    const legacy = invocation(["--host", "opencode", "--role", "worker", "--route", "fix"], "resolver-legacy-run")
    assert.equal(legacy.status, 0, legacy.stderr)
    assert.deepEqual(JSON.parse(legacy.stdout).selection_receipt, { status: "UNRECORDED", reason: "MISSING_TASK_IDENTITY" })
    for (const args of [["--task-id", "fixture-a"], ["--task-id", "private task text", "--snapshot-id", "rev", "--check-version", "v1"]]) {
      const partial = invocation([...base, ...args], "rejected-task")
      assert.equal(partial.status, 1)
      assert.match(partial.stderr, /task identity requires/)
      assert.equal(readSelectionReceipt({ runID: "rejected-task", profileHost: "opencode", playbookVersion: current.version,
        startedAt: 0, endedAt: Date.now(), stateDir: dir }).complete, false)
    }
  } finally { rmSync(dir, { recursive: true }) }
})

test("resolver transports exact contexts without run-ID arguments and rejects stale, foreign or conflicting context", () => {
  const dir = fixture()
  const token = createRunContext({ stateDir: dir, runID: "opencode:context-fixture", profileHost: "opencode",
    playbookVersion: current.version, scopeRef: "a".repeat(64) })
  const invoke = (contextToken, host = "opencode", runID = "") => spawnSync(process.execPath, [join(root, "scripts/resolve-profile.mjs"),
    "--host", host, ...base.slice(2)], {
    encoding: "utf8", timeout: 5000, env: { ...process.env, AW_STATE_DIR: dir, AW_RUN_CONTEXT: contextToken, AW_RUN_ID: runID },
  })
  try {
    const selected = invoke(token)
    assert.equal(selected.status, 0, selected.stderr)
    assert.equal(JSON.parse(selected.stdout).selection_receipt.source, "run-context")
    assert.equal(JSON.parse(selected.stdout).model_capability.status, "unverified")
    const receipt = readSelectionReceipt({ stateDir: dir, runID: "opencode:context-fixture", profileHost: "opencode",
      playbookVersion: current.version, startedAt: 0, endedAt: Date.now() })
    assert.equal(receipt.complete, true)
    for (const result of [invoke(token, "codex"), invoke(token, "opencode", "foreign-run"), invoke("../private")]) {
      assert.equal(result.status, 1)
      assert.equal(result.stdout, "")
    }
    const expired = createRunContext({ stateDir: dir, runID: "opencode:expired-fixture", profileHost: "opencode",
      playbookVersion: current.version, scopeRef: "b".repeat(64), now: 0 })
    assert.match(invoke(expired, "opencode", "fallback-not-allowed").stderr, /STALE_OR_FOREIGN_RUN_CONTEXT/)
    closeRunContext({ stateDir: dir, token })
    assert.equal(invoke(token).status, 1)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})


test("project lessons require explicit discovery context and an explicit file takes precedence", (t) => {
  const dir = fixture()
  t.after(() => rmSync(dir, { recursive: true }))
  const workspace = join(dir, "workspace")
  mkdirSync(join(workspace, ".aw"), { recursive: true })
  const discovered = join(workspace, ".aw", "lessons.json")
  const explicit = json(join(dir, "lessons.json"), [lesson("explicit")])
  const prerequisites = json(join(dir, "prerequisites.json"), { runtime: "node22" })
  const context = ["--project-id", "project-a", "--project-version", "rev-a", "--prerequisites", prerequisites]
  const select = (args) => {
    const result = run(args)
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout).lessons.map(({ id }) => id)
  }
  assert.deepEqual(select(["--workspace", workspace, ...context]), [])
  json(discovered, [lesson("discovered"), lesson("unmatched", { prerequisites: { retrySafe: true } })])
  assert.deepEqual(select(["--workspace", workspace, ...context]), ["discovered"])
  assert.deepEqual(select(["--project-lessons", explicit, ...context]), ["explicit"])
  writeFileSync(discovered, "invalid JSON")
  assert.deepEqual(select(["--workspace", workspace, "--project-lessons", explicit, ...context]), ["explicit"])
  for (let index = 0; index < context.length; index += 2) {
    assert.deepEqual(select(["--workspace", workspace, ...context.filter((_, i) => i !== index && i !== index + 1)]), [])
  }
  assert.deepEqual(select(context), [])
  assert.deepEqual(select(["--workspace", workspace, "--project", "project-a", ...context.slice(2)]), [])
  assert.match(run(["--project-lessons", explicit, "--project-id", "project-a"]).stderr, /requires --project-id/)
  assert.match(run(["--project-lessons", explicit, "--lessons", explicit, ...context]).stderr, /provide only one/)
  assert.equal(run(["--workspace", workspace, ...context]).status, 1)
})

test("skill references report installed sibling files and degrade gracefully outside hstack", (t) => {
  const home = realpathSync(fixture())
  t.after(() => rmSync(home, { recursive: true }))
  const dir = join(home, "skills")
  mkdirSync(dir)
  const aw = join(dir, "aw")
  mkdirSync(aw)
  cpSync(join(root, "scripts"), join(aw, "scripts"), { recursive: true })
  for (const directory of ["prompts", "contracts", "workflows", "playbooks"]) {
    symlinkSync(join(root, directory), join(aw, directory), "dir")
  }
  const select = () => {
    const result = spawnSync(process.execPath, [join(aw, "scripts/resolve-profile.mjs"), ...base,
      "--signals", "retry, typescript"], { encoding: "utf8", timeout: 5000, env: { ...process.env, AW_RUN_ID: "", AW_RUN_CONTEXT: "" } })
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }
  const style = join(dir, "poteto-mode")
  const full = join(style, "SKILL.md")
  const core = join(style, "poteto-core.md")
  const typescript = join(dir, "typescript-validation", "SKILL.md")
  const missing = select()
  assert.equal(missing.canonical_task_class, "bugfix")
  assert.deepEqual(missing.poteto_style_reference, { path: full, mode: "missing", exists: false })
  assert.deepEqual(missing.recommended_hstack_skills, [])
  mkdirSync(style)
  mkdirSync(dirname(typescript))
  writeFileSync(full, "Poteto full skill")
  json(join(home, ".skill-lock.json"), { skills: {
    "typescript-validation": { source: "hholk/hstack", skillPath: "skills/typescript-validation/SKILL.md" },
  } })
  writeFileSync(typescript, "---\nname: typescript-validation\ndescription: Check retry safety in TypeScript.\n---\nPRIVATE")
  const installed = select()
  assert.deepEqual(installed.poteto_style_reference, { path: full, mode: "full", exists: true })
  const recommended = installed.recommended_hstack_skills[0]
  assert.equal(recommended.path, typescript)
  assert.doesNotMatch(JSON.stringify(installed), /PRIVATE|Check retry safety/)
  assert.ok(recommended.reason)
  writeFileSync(core, "Poteto style reference")
  assert.deepEqual(select().poteto_style_reference, { path: core, mode: "core", exists: true })
})

test("one fallback preserves primary intent and reason in the run receipt", () => {
  const dir = fixture()
  try {
    const call = (extra) => spawnSync(process.execPath, [join(root, "scripts/resolve-profile.mjs"), ...base, ...extra], {
      encoding: "utf8", env: { ...process.env, AW_RUN_ID: "fallback-test", AW_RUN_CONTEXT: "", AW_STATE_DIR: dir },
    })
    const read = () => readSelectionReceipt({ runID: "fallback-test", profileHost: "opencode",
      playbookVersion: current.version, startedAt: 0, stateDir: dir })
    assert.equal(call([]).status, 0)
    const result = call(["--primary-failure", "primary-http-429"])
    assert.equal(result.status, 0, result.stderr)
    assert.equal(JSON.parse(result.stdout).model, "openai/gpt-6.1-terra")
    const { receipt } = read()
    assert.equal(receipt.requested_worker_model, registry.worker_defaults.opencode)
    assert.equal(receipt.fallback_model, "openai/gpt-6.1-terra")
    assert.equal(receipt.fallback_reason, "primary-http-429")
    assert.equal(call([]).status, 0)
    assert.equal(read().reason, "MIXED_SELECTION_RECEIPTS")
  } finally { rmSync(dir, { recursive: true }) }
})

test("T3 teacher fallback carries the cumulative Astra spend and rejects invalid totals", () => {
  const select = (spent) => spawnSync(process.execPath, [join(root, "scripts/resolve-profile.mjs"),
    "--host", "t3", "--provider-host", "codex", "--role", "teacher", "--route", "teacher",
    "--primary-failure", "primary-http-429", "--astra-spent", spent, "--astra-cached", "5000"], {
    encoding: "utf8", env: { ...process.env, AW_RUN_ID: "", AW_RUN_CONTEXT: "" },
  })
  const result = select("8400")
  assert.equal(result.status, 0, result.stderr)
  const value = JSON.parse(result.stdout)
  assert.equal(value.native_agent, "aw-venice-teacher")
  assert.deepEqual(value.teacher.astra, { target: 4500, total: 8400, cached_input: 5000, remaining: 1100, case_tokens: 1400, mode: "PREFER_FINAL" })
  assert.match(select("oops").stderr, /invalid Astra/)
})

test("CLI resolves Antigravity Gemini 4 Neon teacher on T3 with codex run-context when main is Astra", (t) => {
  const dir = fixture()
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const token = createRunContext({ stateDir: dir, runID: "codex:astra-main-run", profileHost: "codex",
    playbookVersion: current.version, scopeRef: "c".repeat(64) })
  const result = spawnSync(process.execPath, [join(root, "scripts/resolve-profile.mjs"),
    "--host", "t3", "--provider-host", "codex", "--role", "teacher", "--route", "teacher",
    "--main-model", "gpt-6.3-astra", "--complexity", "large"], {
    encoding: "utf8", env: { ...process.env, AW_STATE_DIR: dir, AW_RUN_CONTEXT: token, AW_RUN_ID: "" },
  })
  assert.equal(result.status, 0, result.stderr)
  const value = JSON.parse(result.stdout)
  assert.equal(value.model, "gemini-4-neon")
  assert.equal(value.model_provider, "antigravity")
  assert.equal(value.provider_instance_id, "antigravity")
  assert.equal(value.thought_level, "high")
  assert.equal(value.profile_id, "antigravity-neon-teacher-v1")
  assert.equal(value.teacher_selection_reason, "MAIN_IS_ASTRA")
  assert.equal(value.run_id, "codex:astra-main-run")
  const blocked = spawnSync(process.execPath, [join(root, "scripts/resolve-profile.mjs"),
    "--host", "codex", "--role", "teacher", "--route", "teacher", "--main-model", "gpt-6.3-astra"], {
    encoding: "utf8", env: { ...process.env, AW_RUN_ID: "", AW_RUN_CONTEXT: "" },
  })
  assert.equal(blocked.status, 1)
  assert.match(blocked.stderr, /BLOCKED_ENVIRONMENT/)
})

test("the active catalog gates both the release and its registered mirror", t => {
  const home = realpathSync(fixture())
  t.after(() => rmSync(home, { recursive: true }))
  const release = join(home, "release")
  const skills = join(release, "skills")
  const mirror = join(home, ".agents/skills")
  const catalog = join(home, "install/catalog")
  const name = "implicit-state-machine"
  const path = "skills/local/" + name
  const folder = join(release, path)
  for (const dir of [catalog, folder, join(skills, "aw"), join(mirror, "aw")]) mkdirSync(dir, { recursive: true })
  writeFileSync(join(folder, "SKILL.md"), `---\nname: ${name}\ndescription: Check callback ordering.\n---\n`)
  json(join(release, "skills-manifest.json"), { skills: [{ name, path, tier: "core" }] })
  json(join(home, ".agents/.skill-lock.json"), { skills: { aw: { source: "hholk/hstack" },
    [name]: { source: "hholk/hstack", skillPath: path + "/SKILL.md" } } })
  for (const dir of [skills, mirror]) {
    const aw = join(dir, "aw")
    cpSync(join(root, "scripts"), join(aw, "scripts"), { recursive: true })
    for (const directory of ["prompts", "contracts", "workflows", "playbooks"]) {
      symlinkSync(join(root, directory), join(aw, directory), "dir")
    }
    for (const enabled of [true, false]) {
      json(join(catalog, "catalog.json"), { items: [
        { id: "aw", kind: "skill", enabled: true, source: { path: join(skills, "aw") } },
        { id: name, kind: "skill", enabled, source: { path: folder } },
      ] })
      const result = spawnSync(process.execPath, [join(aw, "scripts/resolve-profile.mjs"), ...base,
        "--signals", "ui-race"], { encoding: "utf8", env: { ...process.env, HOME: home, AW_RUN_ID: "", AW_RUN_CONTEXT: "" } })
      assert.equal(result.status, 0, result.stderr)
      const choices = JSON.parse(result.stdout).recommended_hstack_skills
      assert.deepEqual(choices.map(item => item.path), enabled ? [join(folder, "SKILL.md")] : [])
    }
  }
})
