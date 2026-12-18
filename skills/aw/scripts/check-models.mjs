#!/usr/bin/env node
// Single source of truth: prompts/profiles.json. Templates keep placeholders;
// rendered agent files must match the current registry.
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const profiles = JSON.parse(readFileSync(join(root, "prompts/profiles.json"), "utf8"))
const read = (path) => readFileSync(join(root, path), "utf8")
const worker = profiles.worker_defaults
const expected = [
  ["agents/generated/copilot/aw-worker.agent.md", "model: " + worker["github-copilot"]],
]

for (const host of ["codex", "opencode"]) {
  for (const binding of [profiles.teacher_bindings[host], profiles.teacher_fallback_bindings[host]]) {
    const file = "agents/generated/" + host + "/" + binding.native_agent
    if (host === "codex") {
      for (const [key, value] of Object.entries({ name: binding.native_agent, model: binding.model,
        model_provider: binding.model_provider, model_reasoning_effort: binding.reasoning_effort })) {
        expected.push([file + ".toml", key + ' = "' + value + '"'])
      }
    } else expected.push([file + ".md", "model: " + binding.model + "#" + binding.reasoning_effort])
  }
  for (const model of [worker[host], profiles.worker_fallback.models[host]]) {
    const { binding } = profiles.worker_profiles[host + "|" + model]
    for (const name of [binding.write_agent, binding.read_agent]) {
      const file = "agents/generated/" + host + "/" + name
      if (host === "codex") {
        expected.push([file + ".toml", 'model = "' + model + '"'],
          [file + ".toml", 'model_provider = "' + binding.model_provider + '"'])
        if (binding.reasoning_effort) expected.push([file + ".toml", 'model_reasoning_effort = "' + binding.reasoning_effort + '"'])
      } else {
        expected.push([file + ".md", "model: " + model + (binding.reasoning_effort ? "#" + binding.reasoning_effort : "")])
      }
    }
  }
}

const failures = expected.filter(([path, line]) => !read(path).split("\n").includes(line)).map(([path]) => path)
const neon = profiles.teacher_astra_main_bindings?.t3
if (!neon || neon.model !== "gemini-4-neon" || neon.model_provider !== "antigravity" ||
    neon.provider_instance_id !== "antigravity" || neon.thought_level !== "high" ||
    profiles.teacher_profiles?.[neon.model]?.id !== neon.profile_id) {
  failures.push("prompts/profiles.json:teacher_astra_main_bindings.t3")
}
for (const doc of ["references/runtimes-codex.md", "references/runtimes-opencode.md", "references/teacher.md"]) {
  if (!read(doc).includes("gemini-4-neon")) failures.push(doc)
}
if (!/Antigravity.*Neon/i.test(read("SKILL.md"))) failures.push("SKILL.md")
if (failures.length) {
  console.error(`model drift vs prompts/profiles.json: ${failures.join(", ")}`)
  process.exitCode = 1
} else {
  console.log("models consistent with prompts/profiles.json")
}
