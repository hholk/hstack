import test from "node:test"
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { discoverSkills } from "./skill-discovery.mjs"

function bundle(t) {
  const base = mkdtempSync(join(tmpdir(), "aw-skills-"))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const skills = []
  function add(name, { description = "Measure queue starvation.", tier = "core", flags = "", policy, body = "", header } = {}) {
    const path = "skills/engineering/" + name
    const folder = join(base, path)
    mkdirSync(join(folder, "agents"), { recursive: true })
    skills.push({ name, path, tier })
    writeFileSync(join(base, "skills-manifest.json"), JSON.stringify({ version: 1, skills }))
    writeFileSync(join(folder, "SKILL.md"), header ?? `---\nname: ${name}\ndescription: ${description}\n${flags}---\n${body}`)
    if (policy) writeFileSync(join(folder, "agents/openai.yaml"), policy)
    return folder
  }
  const select = (signals, route = "explore", taskClass = "read-only-map") =>
    discoverSkills(join(base, "skills"), { signals, route, taskClass }).map(item => item.name)
  return { add, select }
}

test("installed methods cover concrete risks without broadening a repository map into research", t => {
  const { add, select } = bundle(t)
  for (const name of ["writing-for-agents", "diagnosing-bugs", "domain-modeling", "codebase-design",
    "research", "h-code-review", "design-taste-frontend", "implicit-state-machine", "pr"]) add(name)
  assert.deepEqual(select([]), [])
  assert.deepEqual(select([], "explore", "explore"), [])
  assert.deepEqual(select([], "explore", "architecture"), ["codebase-design"])
  assert.deepEqual(select(["recherche"]), ["research"])
  assert.deepEqual(select(["pr"]), [])
  assert.deepEqual(select(["pr-body"]), ["pr"])
  assert.deepEqual(select(["docs/AGENTS.md", "SKILL.md"]), ["writing-for-agents"])
  assert.deepEqual(select(["GlOssar", "ADR"]), ["domain-modeling"])
  assert.deepEqual(select(["langsam"]), ["diagnosing-bugs"])
  assert.deepEqual(select(["ui-race"], "implement", "ui"), ["design-taste-frontend", "implicit-state-machine"])
  const signals = ["AGENTS.md", "ui", "glossary.md", "ui"]
  assert.deepEqual(select(signals, "review"), ["h-code-review", "design-taste-frontend"])
  assert.deepEqual(select(signals, "review"), select(signals.reverse(), "review"))
})

test("metadata discovers new methods, never includes bodies and rechecks invocation policy", t => {
  const { add, select } = bundle(t)
  const folder = add("latency-probe", { description: ">-\n  Measure queue\n  starvation.",
    flags: "disable-model-invocation: false\n", body: "secret payload" })
  assert.deepEqual(select(["queue"]), [])
  assert.deepEqual(select(["secret", "payload"]), [])
  assert.deepEqual(select(["queue", "starvation"]), ["latency-probe"])
  writeFileSync(join(folder, "agents/openai.yaml"), "policy:\n  allow_implicit_invocation: false\n")
  assert.deepEqual(select(["latency-probe"]), [])
  rmSync(folder, { recursive: true })
  assert.deepEqual(select(["queue", "starvation"]), [])
})

test("explicit signals cannot activate opt-in, experimental, malformed or manual-only entries", t => {
  const { add, select } = bundle(t)
  for (const name of ["aw", "prototype", "setup-hstack", "animatic", "grilling", "swarm"]) add(name)
  add("experimental", { tier: "in-progress" })
  add("manual", { flags: "disable-model-invocation: true\n" })
  add("ambiguous", { flags: "disable-model-invocation: false\ndisable-model-invocation: true\n" })
  add("broken", { header: "description: queue starvation" })
  add("large", { description: "queue starvation" + "x".repeat(8192) })
  add("review-policy", { policy: "policy: {allow_implicit_invocation: false}" })
  assert.deepEqual(select(["queue", "starvation", "manual", "review-policy", "prototype", "aw"]), [])
})
