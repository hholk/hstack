import { closeSync, constants, existsSync, fstatSync, openSync, readSync, realpathSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

// Read bounded metadata from the installation only. No workspace crawling or hook execution.
function read(path, limit, prefix = false) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || (!prefix && stat.size > limit)) throw Error("unsupported metadata")
    const bytes = Buffer.alloc(Math.min(limit, stat.size))
    return bytes.toString("utf8", 0, readSync(fd, bytes)).replaceAll("\r\n", "\n")
  } finally { closeSync(fd) }
}

const index = (path) => JSON.parse(read(path, 512 * 1024))
const validName = (name) => typeof name === "string" && /^[a-z0-9][a-z0-9-]{0,62}$/.test(name)

function installed(directory) {
  const base = dirname(directory)
  const manifest = join(base, "skills-manifest.json")
  const lock = join(base, ".skill-lock.json")
  let entries
  let flat
  if (existsSync(manifest)) {
    entries = index(manifest).skills.filter(({ tier, path }) =>
      tier === "core" && /^skills\/(?!in-progress\/)(?:[a-z0-9-]+\/)*[a-z0-9-]+$/.test(path))
      .map(({ name, path }) => [name, join(base, path)])
  } else if (existsSync(lock)) {
    flat = index(lock).skills
    entries = Object.entries(flat).filter(([name, item]) =>
      validName(name) && item.source === "hholk/hstack" && /^skills\/(?!in-progress\/)/.test(item.skillPath))
      .map(([name]) => [name, join(directory, name)])
  } else return []

  // Apply the user's catalog only to its managed release and global Hstack mirror.
  const catalog = join(homedir(), "install/catalog/catalog.json")
  if (!existsSync(catalog)) return entries
  const skills = index(catalog).items.filter(item => item.kind === "skill")
  const aw = skills.find(item => item.id === "aw")?.source?.path
  const mirror = base === join(homedir(), ".agents") && flat?.aw?.source === "hholk/hstack"
  if (aw && existsSync(aw) && (mirror || realpathSync(aw) === join(directory, "aw"))) {
    const enabled = new Map(skills.filter(item => item.enabled === true).map(item => [item.id, item.source?.path]))
    entries = entries.filter(([name]) => enabled.has(name)).map(([name, folder]) => {
      // A linked skill may already be installed in the release instead of duplicated in .agents.
      const source = enabled.get(name)
      if (mirror && !existsSync(folder) && source && join(source, "SKILL.md") === join(dirname(dirname(aw)), flat[name].skillPath)) {
        return [name, source]
      }
      return [name, folder]
    })
  }
  return entries
}

// Support Hstack's plain, quoted and folded fields. Ambiguous invocation flags veto a match.
function description(name, directory) {
  const header = read(join(directory, "SKILL.md"), 8192, true).match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/)?.[1]
  if (!header || /disable-model-invocation|allow_implicit_invocation/i.test(
    header.replace(/^disable-model-invocation:[ \t]*false[ \t]*$/m, ""))) return
  const names = [...header.matchAll(/^name:[ \t]*['"]?([\w-]+)['"]?[ \t]*$/gm)]
  if (names.length !== 1 || names[0][1] !== name) return
  const policy = join(directory, "agents/openai.yaml")
  if (existsSync(policy)) {
    const config = read(policy, 16384)
    if (/allow_implicit_invocation/i.test(config.replace(/^[ \t]*allow_implicit_invocation:[ \t]*true[ \t]*$/m, ""))) return
  }
  return header.match(/^description:[ \t]*(.+(?:\n[ \t]+.*)*)/m)?.[1]
}

const optIn = /^(?:aw|animatic|poteto-mode|architect|arena|swarm|interrogate|reflect|grilling|wizard|prototype|stageshow|setup-.+|git-guardrails-.+|migrate-.+|scaffold-.+)$/
const methods = {
  "diagnosing-bugs": [/^(diagnose|diagnosis|debug|regression|slow|langsam|fehlersuche)$/, "Reproduce the symptom and isolate the cause."],
  "h-code-review": [/^(review|code-review)$/, "Check the diff against both standards and intent."],
  "design-taste-frontend": [/^(ui|frontend|landing-page|webdesign)$/, "Check visual hierarchy at the affected viewports."],
  "codebase-design": [/^(architecture|architektur|refactor|module-boundary)$/, "Trace callers across the proposed module boundary."],
  "writing-for-agents": [/^(skills?|agent-instructions|(?:agents|claude|skill)\.md)$/, "Check trigger clarity and conflicting instructions."],
  "domain-modeling": [/^(glossary(?:\.md)?|glossar|adr|domain-model)$/, "Verify terms against their use in code."],
  "implicit-state-machine": [/^(state-machine|zustandsautomat|ui-race|async-flags)$/, "Test an invalid transition and a late callback."],
  research: [/^(research|recherche)$/, "Verify material findings against primary sources."],
  pr: [/^pr-body$/, "Connect the PR summary to observed verification."],
}

const common = new Set("when this with from that user wants should review project changes code file files task build check writing".split(" "))
const words = text => new Set((text.toLowerCase().match(/[\p{L}\d]{4,}/gu) || []).filter(word => !common.has(word)))
export function discoverSkills(directory, { route, taskClass, signals = [] }) {
  const observed = (Array.isArray(signals) ? signals : []).slice(0, 12)
    .filter(value => typeof value === "string").map(value => value.slice(0, 80).trim().toLowerCase().split("/").pop())
  const tags = new Set([route, taskClass, ...observed])
  const terms = words(observed.join(" "))
  const ranked = new Map()
  let entries
  try { entries = installed(directory) } catch { return [] }
  for (const [name, folder] of entries) {
    if (!validName(name) || optIn.test(name)) continue
    const method = Object.hasOwn(methods, name) ? methods[name] : null
    const triggered = method && [...tags].some(tag => method[0].test(tag))
    if (!triggered && ["research", "pr", "h-code-review"].includes(name)) continue
    if (!triggered && !tags.has(name) && terms.size < 2) continue
    let text
    try { text = description(name, folder) } catch { continue }
    if (!text) continue
    const metadata = words(name + " " + text)
    const matches = [...terms].filter(term => metadata.has(term)).length
    if (!triggered && !tags.has(name) && matches < 2) continue
    const score = tags.has(name) ? 5 : method?.[0].test(route) ? 4 : triggered ? 3 : 2
    const reason = method?.[1] ?? "Check the installed method against the affected behavior."
    ranked.set(name, { score, name, path: join(folder, "SKILL.md"), reason })
  }
  return [...ranked.values()].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, 2).map(({ score, ...skill }) => skill)
}
