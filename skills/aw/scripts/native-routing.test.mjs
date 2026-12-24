import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8")

test("native agents exist and enforce provider, effort and recursion boundaries", () => {
  for (const name of ["aw-worker", "aw-reviewer"]) {
    const oc = read(`agents/opencode/${name}.md`)
    assert.match(oc, /steps: \{\{worker_steps\}\}/)
    assert.match(read(`agents/generated/opencode/${name}.md`), /steps: 125/)
    assert.match(oc, /task: deny/)
    const codex = read(`agents/codex/${name}.toml`)
    assert.match(codex, new RegExp(`name = "${name}"`))
    const rendered = read(`agents/generated/codex/${name}.toml`)
    assert.match(rendered, /model_provider = "openai"/)
    assert.match(rendered, /model = "gpt-6\.1-terra"/)
    assert.match(rendered, /model_reasoning_effort = "medium"/)
    assert.match(codex, /\[agents\]\nenabled = false/)
    assert.match(codex, /\[skills\]\ninclude_instructions = false/)
  }
  const teacher = read("agents/opencode/aw-teacher.md")
  assert.match(read("agents/generated/opencode/aw-teacher.md"), /model: openai\/gpt-6\.3-astra/)
  // OpenCode adds an assistant prefill when an agent has only one step; Venice
  // rejects that turn before the teacher can answer.
  assert.match(teacher, /steps: 2/)
  assert.match(teacher, /"\*": deny/)
  const codex = read("agents/codex/aw-teacher.toml")
  const renderedTeacher = read("agents/generated/codex/aw-teacher.toml")
  assert.match(renderedTeacher, /model_provider = "openai"/)
  assert.match(renderedTeacher, /model = "gpt-6\.3-astra"/)
  assert.match(renderedTeacher, /model_reasoning_effort = "high"/)
  assert.match(codex, /plugins = false/)
  assert.match(codex, /shell_tool = false/)
})

test("active recipe uses one output contract and bounded context", () => {
  const defaults = JSON.parse(read("playbooks/current.json")).defaults
  const recipe = read(`playbooks/recipes/${defaults.recipe_id}.md`)
  assert.match(recipe, /resolved context budget/)
  assert.match(recipe, /125 is the installed worker ceiling/)
  assert.match(recipe, /Return the worker contract concisely/)
  assert.match(recipe, /unfinished item/)
  assert.doesNotMatch(recipe, /STATUS \| CHANGED/)
  const runtime = read("references/runtimes-opencode.md")
  assert.doesNotMatch(runtime, /codex exec/)
  assert.match(runtime, /first actual worker execution per unchanged session/is)
})

test("Codex in T3 uses the session-bound delegation tools", () => {
  const runtime = read("references/runtimes-codex.md")
  const delegation = runtime.split("## T3 Code delegation")[1]
  assert.ok(delegation, "Missing T3 delegation instructions")
  assert.match(delegation, /mcp__t3_code[.]orchestrator_capabilities[\s\S]*mcp__t3_code_direct[.]delegate_task/)
  assert.match(delegation, /parentThreadId/)
  assert.match(delegation, /Do not\s+substitute[\s\S]*t3vps[\s\S]*native\s+subagent/)
  assert.match(delegation, /tools\/list[\s\S]*BLOCKED_ENVIRONMENT/)
})

test("DeepSeek 1214 roles retain worker and reviewer permissions", () => {
  for (const role of ["worker", "reviewer"]) {
    const name = "aw-deepseek-" + role
    const codex = read("agents/generated/codex/" + name + ".toml")
    assert.ok(codex.includes('name = "' + name + '"'))
    assert.ok(codex.includes('model_provider = "codex-router"'))
    assert.ok(codex.includes('model = "venice-responses/deepseek-v4-1-flash-1214-unrestricted"'))
    assert.ok(codex.includes('model_reasoning_effort = "medium"'))
    assert.ok(codex.includes("[agents]\nenabled = false"))
    assert.equal(codex.includes('sandbox_mode = "read-only"'), role === "reviewer")
    const oc = read("agents/generated/opencode/" + name + ".md")
    assert.ok(oc.includes("model: venice/deepseek-v4-1-flash-1214-unrestricted#medium"))
    assert.ok(oc.includes("task: deny"))
    for (const action of ["edit", "write"]) assert.ok(oc.includes(action + (role === "reviewer" ? ": deny" : ": allow")))
  }
})
