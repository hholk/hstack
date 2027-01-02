import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (path) => readFileSync(join(root, path), "utf8")
const frontmatter = (path) => read(path).match(/^---\n([\s\S]*?)\n---/)?.[1] ?? ""

test("ships frozen worker and teacher contracts", () => {
  for (const path of ["contracts/worker.md", "contracts/teacher.md"]) {
    assert.equal(existsSync(join(root, path)), true, path)
  }

  const worker = read("contracts/worker.md")
  assert.match(worker, /TYPE: DONE/)
  assert.match(worker, /TYPE: TEACHER_REQUEST/)
  assert.match(worker, /MISSING_DECISIVE \| CONFLICTING \| EXHAUSTED/)
  assert.doesNotMatch(worker, /HUMAN_REQUEST/)

  const teacher = read("contracts/teacher.md")
  assert.match(teacher, /ASK:/)
  assert.match(teacher, /FINAL:/)
  assert.match(teacher, /TYPE: EVIDENCE/)
  assert.match(teacher, /inspect \| reproduce \| compare \| verify/)
})

test("loads one resolved prompt profile under main-agent authority", () => {
  const skill = read("SKILL.md")
  assert.match(skill, /AW v9/)
  assert.match(skill, /resolve-profile\.mjs/)
  assert.match(skill, /Load only returned\s+components/i)
  assert.match(skill, /Main alone dispatches/i)
  assert.match(skill, /Astra 6\.3/i)
  assert.match(skill, /DONE.*TEACHER_REQUEST/is)
  assert.doesNotMatch(skill, /HUMAN_REQUEST/)
})

test("uses AW v9 Hstack defaults, Poteto summary, and opt-in Animatic", () => {
  const skill = read("SKILL.md")
  const hstack = read("references/hstack.md")
  const routing = read("references/routing.md")
  const completion = skill.split("## Completion summary and animatic")[1]
  assert.match(skill, /poteto-core\.md.*poteto-mode\/SKILL\.md/s)
  assert.match(skill, /\.\.\/poteto-mode\/poteto-core\.md.*relative to this skill/s)
  assert.match(skill, /final summary/i)
  assert.match(skill, /recommended_hstack_skills/)
  assert.match(hstack, /poteto_style_reference/)
  assert.match(completion, /opt-in/i)
  assert.match(completion, /never\s+mandatory/i)
  assert.match(completion, /never a blocker/i)
  assert.match(hstack, /opt-in/i)
  assert.match(hstack, /never report missing Animatic tools as a\s+task blocker/i)
  assert.match(routing, /opt-in only/i)
  assert.match(routing, /never as a mandatory\s+step on every task/i)
  assert.match(routing, /never as a blocker if tools are missing/i)
})

test("keeps one active operating trial and explicit Hstack escalation", () => {
  const policy = JSON.parse(read("playbooks/current.json"))
  assert.equal(policy.schema_version, 4)
  assert.ok(Object.hasOwn(policy.operating_learning, "active_trial"))
  assert.deepEqual(policy.operating_learning.rollup_dimensions, [
    "playbook_version", "host", "route", "worker_model",
  ])

  const hstack = read("references/hstack.md")
  assert.match(hstack, /correct.*principle-encode-lessons-in-structure/)
  assert.match(hstack, /friction.*h-retro/)
  assert.match(hstack, /reflect.*explicit user request/)
  const lessons = read("references/lessons.md")
  assert.match(lessons, /\.aw\/lessons\.json/)
  assert.match(lessons, /selectReviewedLessons/)
})

test("routes evidence gaps, human authority, and lean TDD explicitly", () => {
  const routing = read("references/routing.md")
  const teacher = read("references/teacher.md")
  for (const state of ["MISSING_DECISIVE", "CONFLICTING", "EXHAUSTED"]) {
    assert.match(routing, new RegExp(state))
  }
  assert.match(routing, /HUMAN_DECISION_REQUIRED/)
  assert.match(routing, /Grilling/)
  assert.match(routing, /dependent decision tree/i)
  for (const workflow of ["fix", "implement"]) {
    const procedure = read(`workflows/${workflow}.md`)
    assert.match(procedure, /project-local `verify-\*` skill/)
    assert.match(procedure, /verify\.command.*verify\.expected/s)
    assert.match(procedure, /SEAM -> RED -> MINIMAL CHANGE -> GREEN/)
  }
  assert.match(teacher, /two ASK rounds/i)
  assert.match(teacher, /four teacher replies/i)
  assert.match(teacher, /same teacher thread/i)
  assert.match(teacher, /one ASK repair/i)
  assert.match(teacher, /one evidence repair/i)
})

test("prefers useful MCP evidence without forcing redundant calls", () => {
  const skill = read("SKILL.md")
  const worker = read("prompts/core/worker.md")
  assert.match(worker, /Codebase Memory/)
  assert.match(worker, /Context7/)
  assert.match(skill, /Codebase Memory/)
  assert.match(skill, /Context7/)

  assert.match(worker, /reuse.*supplied evidence|reuse sufficient supplied evidence/is)

  assert.match(worker, /useful and cheaper/is)
  assert.match(worker, /skip unavailable, redundant, or non-decisive\s+calls/is)

  for (const text of [skill, worker]) {
    assert.doesNotMatch(text, /always call/i)
  }

  const codex = read("references/runtimes-codex.md")
  const opencode = read("references/runtimes-opencode.md")
  const copilot = read("references/runtimes-copilot.md")
  assert.match(codex, /configured native MCPs/i)
  assert.match(opencode, /explicitly allow both (?:MCP )?namespaces/i)
  assert.match(copilot, /configured MCP servers/i)
  assert.match(copilot, /unavailable tools remain UNKNOWN/i)

  const teacher = read("prompts/core/teacher.md")
  assert.match(teacher, /Use no tools or outside\s+evidence/i)
  assert.doesNotMatch(teacher, /Codebase Memory|Context7/)
})

test("binds dedicated native harness profiles without recursive agents", () => {
  for (const name of ["aw-worker", "aw-reviewer"]) {
    const profile = read(`agents/opencode/${name}.md`)
    const config = frontmatter(`agents/opencode/${name}.md`)
    assert.match(read(`agents/generated/opencode/${name}.md`), /^model: openai\/gpt-6\.1-terra#medium$/m)
    assert.match(profile, /mode: all/)
    assert.match(config, /task: deny/)
    assert.match(config, /"codebase-memory-mcp_\*": allow/)
    assert.match(config, /"context7_\*": allow/)
    assert.match(profile, /DONE.*TEACHER_REQUEST/is)
    assert.doesNotMatch(profile, /HUMAN_REQUEST/)
    if (name === "aw-worker") {
      assert.match(config, /edit: allow/)
      assert.match(config, /write: allow/)
    }
  }
  assert.match(frontmatter("agents/opencode/aw-reviewer.md"), /edit: deny/)
  assert.match(frontmatter("agents/opencode/aw-reviewer.md"), /write: deny/)

  const opencode = read("references/runtimes-opencode.md")
  assert.match(opencode, /aw-worker/)
  assert.match(opencode, /aw-reviewer/)
  assert.match(opencode, /aw-teacher/)
  assert.match(opencode, /dedicated AW profiles are the default/i)
  assert.doesNotMatch(opencode, /subagent_type:\s*(?:general|explore)/)
  assert.match(opencode, /providerID.*modelID/is)
  assert.match(opencode, /mismatch.*stop/is)

  const codex = read("references/runtimes-codex.md")
  assert.match(codex, /explicit native model selection/i)
  assert.match(codex, /prompt profile/i)
  assert.match(codex, /gpt-6\.1-terra/)
  assert.match(codex, /venice-responses\/openai-gpt-63-astra/)
  const copilot = read("references/runtimes-copilot.md")
  assert.match(copilot, /unresolved.*unknown/is)
  assert.match(copilot, /exclude.*model-specific/is)
  const copilotAgent = read("agents/generated/copilot/aw-worker.agent.md")
  assert.match(copilotAgent, /model: venice\/deepseek-v4-1-flash-1017/)
  assert.match(copilotAgent, /- codebase-memory-mcp\/\*/)
  assert.match(copilotAgent, /- context7\/\*/)
  assert.doesNotMatch(`${codex}\n${copilot}`, /\bv3\b/)
})

test("benchmarks resolved v8 component sets including Venice fallback", () => {
  const cases = JSON.parse(read("benchmarks/use-cases.json"))
  for (const item of cases.filter((entry) => !["direct", "human"].includes(entry.expected_route))) {
    assert.equal(typeof item.host, "string", item.id)
    assert.ok("expected_profile_id" in item, item.id)
  }
  const alternate = cases.find((item) => item.id === "architecture_venice")
  assert.equal(alternate.expected_model, "venice-responses/openai-gpt-63-astra")
  assert.equal(alternate.primary_failure, "primary-http-429")
  assert.equal(alternate.expected_profile_id, "astra-63-teacher-v1")

  const benchmark = read("scripts/benchmark.mjs")
  assert.match(benchmark, /resolveSelection/)
  assert.match(benchmark, /component_ids/)
  assert.match(benchmark, /profile_id/)
  assert.doesNotMatch(benchmark, /version:\s*"v3"/)
})


test("routing keeps bounded local edits direct and reserves delegation for when it pays off", () => {
  const skill = read("SKILL.md")
  const routing = read("references/routing.md")
  assert.match(skill, /references\/routing\.md/)
  assert.match(skill, /Handle bounded single-slice repo edits and\s+self-contained checks directly/i)
  assert.match(skill, /Main alone dispatches resolved workers\/reviewers/i)
  assert.match(skill, /maximizing parallel\s+dispatch of ready independent slices up to the live host cap/i)
  const rows = routing.split("\n")
    .filter((line) => line.startsWith("| `"))
    .map((line) => line.split("|").slice(1, 4).map((cell) => cell.trim()))
  const direct = rows.filter(([, , route]) => route === "`direct`")
  assert.equal(direct.length, 2)
  assert.deepEqual(direct.map(([id]) => id), ["`tiny_local`", "`bounded_local`"])
  assert.match(direct[0][1], /self-contained answer or non-repository check.*one verified step/)
  assert.match(direct[1][1], /bounded single-slice repo edit/i)
  const directIndex = Math.max(...direct.map((row) => rows.indexOf(row)))
  for (const [id, route] of [
    ["read_only_map", "explore"],
    ["unknown_bug", "diagnose"],
    ["diagnosed_bug", "fix"],
    ["known_change", "implement"],
    ["completed_change", "review"],
  ]) {
    const index = rows.findIndex(([key]) => key === `\`${id}\``)
    assert.ok(index > directIndex, id)
    assert.equal(rows[index][2], `\`${route}\``, id)
  }
  assert.match(routing, /Default to `direct` for `tiny_local` and `bounded_local`/i)
  assert.match(routing, /trigger-based escalation/i)
})

test("worker handoffs share one contract", () => {
  const explore = read("workflows/explore.md")
  assert.match(explore, /contracts\/worker\.md/)
  assert.doesNotMatch(explore, /STATUS \| EVIDENCE|native `explore` subagent/)
  assert.match(read("contracts/teacher.md"), /main agent.*EVIDENCE/is)
  assert.match(read("contracts/worker.md"), /unfinished|unmet/)
})

test("AW v9 uses tiered opt-in orchestration, direct bounded edits, and trigger-based teacher", () => {
  const cases = JSON.parse(read("benchmarks/use-cases.json"))
  const route = (id) => cases.find((item) => item.id === id)?.expected_route
  assert.equal(route("unclear_goal"), "human")
  assert.equal(route("tiny_repo_edit"), "direct")
  assert.equal(route("tiny_read_only"), "direct")
  const skill = read("SKILL.md")
  const teacher = read("references/teacher.md")
  assert.match(skill, /first prompt.*ask the user one focused.*continue independent discovery/is)
  assert.match(skill, /Default \(`lite` \/ on-demand\)/i)
  assert.match(skill, /Strict \(`\$aw strict`/i)
  assert.match(skill, /trigger-based/i)
  assert.match(teacher, /trigger-based escalation/i)
  assert.doesNotMatch(skill, /every material technical choice/i)
  const registry = JSON.parse(read("prompts/profiles.json"))
  for (const profile of Object.values(registry.worker_profiles)) {
    assert.match(read(profile.core), /repository-wide impact.*both directions.*final snapshot/is)
    assert.match(read(profile.contract), /each affected.*SUCCESS ID.*missing checks/is)
  }
  for (const flow of ["review", "contract-review", "completion-review"]) {
    assert.doesNotMatch(read(`workflows/${flow}.md`), /`aw-reviewer`/)
  }
  for (const profile of Object.values(registry.teacher_profiles)) {
    const core = read(profile.core)
    assert.match(core, /disprove.*security.*peak performance.*robustness.*pragmatism.*resource\s+efficiency/is)
    assert.match(core, /observations from estimates/i)
    assert.match(read(profile.contract), /decisive evidence.*alternative loses/i)
  }
  assert.match(skill, /never free mirrors.*deepseek-v4\.1-flash-free/is)
  assert.match(skill, /Antigravity Gemini 4 Neon.*main itself runs\s+Astra/is)
  assert.match(read("references/runtimes-codex.md"), /providerInstanceId:\s*"antigravity".*gemini-4-neon.*thought_level:\s*"high"/is)
  assert.match(read("references/runtimes-opencode.md"), /never\s+`opencode\/deepseek-v4\.1-flash-free`/is)
})

test("documents spec-to-tickets workflow routed to the default DeepSeek unrestricted worker", () => {
  const skill = read("SKILL.md")
  const tickets = read("workflows/tickets.md")
  const routing = read("references/routing.md")
  assert.match(skill, /workflows\/tickets\.md/)
  assert.match(routing, /workflows\/tickets\.md/)
  assert.match(tickets, /grill-with-docs/)
  assert.match(tickets, /to-spec/)
  assert.match(tickets, /to-tickets/)
  assert.match(tickets, /venice\/deepseek-v4-1-flash-1214-unrestricted/)
  assert.match(tickets, /venice-responses\/deepseek-v4-1-flash-1214-unrestricted/)
  assert.match(tickets, /isolation: "worktree"/)
  assert.match(tickets, /h-code-review/)
})
