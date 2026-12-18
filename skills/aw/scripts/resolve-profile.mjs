#!/usr/bin/env node
import { closeSync, constants, existsSync, fstatSync, openSync, readFileSync, readSync, realpathSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { effectivePolicy, hostCapabilities, validateActorProvenance } from "./effective-policy.mjs"
import { assessTeacherInspection, astraBudget } from "./teacher-state.mjs"
import { selectReviewedLessons } from "./learning-policy.mjs"
import { writeSelectionReceipt } from "./selection-receipt.mjs"
import { normalizeTaskClass, resolveTaskIdentity } from "./run-identity.mjs"
import { discoverSkills } from "./skill-discovery.mjs"
import { resolveRunBinding } from "./run-context.mjs"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"))
const defaultRegistry = readJson(join(root, "prompts/profiles.json"))
const defaultPlaybook = readJson(join(root, "playbooks/current.json"))
const own = (object, key) => object && Object.hasOwn(object, key) ? object[key] : undefined
const workerRoutes = new Set(["explore", "diagnose", "fix", "implement", "review", "computer-use"])

const skillDirectory = dirname(root)
const potetoStyleReference = () => {
  const core = join(skillDirectory, "poteto-mode/poteto-core.md")
  if (existsSync(core)) return { path: core, mode: "core", exists: true }
  const full = join(skillDirectory, "poteto-mode/SKILL.md")
  const exists = existsSync(full)
  return { path: full, mode: exists ? "full" : "missing", exists }
}

const assertComponents = (components) => {
  for (const component of components) {
    if (!existsSync(join(root, component))) throw new Error(`component not found: ${component}`)
  }
}

const resolvePromptProfile = (input, registry, playbook, nativeProfile) => {
  const id = input.promptProfileID || playbook.defaults?.prompt_profile_id
  const profile = own(registry.prompt_profiles, id)
  if (!profile) throw new Error(`unknown prompt profile: ${id}`)
  const overlay = own(profile.overlays, nativeProfile.id) || null
  if (id !== "model-bound-v1" && !overlay) {
    throw new Error(`prompt profile ${id} is not applicable to ${nativeProfile.id}`)
  }
  return { id, overlay }
}

export const isAstraModel = (model) => typeof model === "string" &&
  /(?:^|[/:.])(?:openai[-.])?gpt-\d+(?:\.\d+)?-astra(?:[-.]pro)?$/i.test(model.trim().split("#")[0])

export const resolveSelection = (input, overrides = {}) => {
  const registry = overrides.registry || defaultRegistry
  const playbook = overrides.playbook || defaultPlaybook
  if (registry.schema_version !== 1) throw new Error("profile registry schema_version 1 is required")
  if (input.actors !== undefined) validateActorProvenance(input.actors)
  const capabilities = hostCapabilities(input.host, input.providerHost)
  const profileHost = capabilities.profile_host
  const taskIdentity = resolveTaskIdentity(input)
  const taskClass = input.taskClass ?? input.task?.class
  const canonicalTaskClass = normalizeTaskClass(taskClass)
  const skillReferences = {
    canonical_task_class: canonicalTaskClass,
    recommended_hstack_skills: input.role === "worker" ? discoverSkills(skillDirectory, {
      route: input.route, taskClass: canonicalTaskClass === "research" ? taskClass : canonicalTaskClass, signals: input.signals,
    }) : [],
    poteto_style_reference: potetoStyleReference(),
  }
  const modelCapability = (model) => ({ status: "unverified", model, provider_host: profileHost, reason: "CONFIGURATION_ONLY" })
  if (!new Set(["worker", "teacher"]).has(input.role)) throw new Error(`unknown role: ${input.role}`)

  if (input.role === "teacher") {
    if (input.route !== "teacher") throw new Error(`unknown route for teacher: ${input.route}`)
    const observedMainModel = input.actors?.main?.used ? input.actors.main.resolved_model : undefined
    if (input.mainModel && observedMainModel && input.mainModel.trim() !== observedMainModel.trim()) {
      throw new Error("mainModel must match observed actors.main.resolved_model")
    }
    const effectiveMainModel = input.mainModel ?? observedMainModel
    const mainIsAstra = isAstraModel(effectiveMainModel)
    const astraMainBinding = own(registry.teacher_astra_main_bindings, input.host)
    const explicitAstraMainModel = input.host === "t3" && astraMainBinding && input.model === astraMainBinding.model
    if (mainIsAstra || explicitAstraMainModel) {
      if (!astraMainBinding) {
        throw new Error("BLOCKED_ENVIRONMENT: antigravity/gemini-4-neon teacher requires --host t3 when main is Astra")
      }
      const neonProfile = own(registry.teacher_profiles, astraMainBinding.model)
      if (!neonProfile || !astraMainBinding.model || !astraMainBinding.model_provider ||
          !astraMainBinding.provider_instance_id || !astraMainBinding.thought_level ||
          astraMainBinding.profile_id !== neonProfile.id) {
        throw new Error(`inconsistent astra-main teacher binding: ${input.host}`)
      }
      if (input.primaryFailure !== undefined) {
        throw new Error("fallback blocked: no fallback teacher configured for antigravity/gemini-4-neon")
      }
      if (input.model && input.model !== astraMainBinding.model) {
        throw new Error(`unsupported teacher model when main is Astra: ${input.model}`)
      }
      if (input.actors?.teacher.used && input.actors.teacher.resolved_model !== astraMainBinding.model) {
        throw new Error("observed teacher model must match the selected teacher model")
      }
      const policy = effectivePolicy(input, { playbook })
      const promptProfile = resolvePromptProfile({ ...input, promptProfileID: policy.prompt_profile_id }, registry, playbook, neonProfile)
      const components = [neonProfile.core, neonProfile.contract, neonProfile.model_delta, promptProfile.overlay,
        input.inspectionRequest ? "references/teacher-inspection.md" : null].filter(Boolean)
      const assessment = input.inspectionRequest ? assessTeacherInspection(input.inspectionRequest) : null
      assertComponents(components)
      return {
        host: input.host,
        frontend_host: capabilities.frontend_host,
        provider_host: profileHost,
        role: input.role,
        route: input.route,
        ...astraMainBinding,
        ...(mainIsAstra ? { teacher_selection_reason: "MAIN_IS_ASTRA" } : {}),
        ...skillReferences,
        model_capability: { status: "unverified", model: astraMainBinding.model, provider_host: astraMainBinding.model_provider, reason: "CONFIGURATION_ONLY" },
        profile_id: neonProfile.id,
        prompt_profile_id: promptProfile.id,
        recipe_id: null,
        effective_policy: policy,
        components,
        teacher: {
          astra: astraBudget(playbook.frozen.astra_token_target, input.astraSpent, input.astraCached, input.complexity),
          max_asks: playbook.frozen.teacher_max_asks,
          max_turns: playbook.frozen.teacher_max_turns,
          ...(assessment ? { inspection: {
            status: assessment.eligible ? "UNSUPPORTED_HOST" : "INELIGIBLE",
            reason: assessment.eligible ? "UNSUPPORTED_HOST" : assessment.reason,
            fallback: "WORKER_EVIDENCE",
            capability: "teacher-text-snapshot-v1",
          } } : {}),
        },
      }
    }
    const defaultBinding = own(registry.teacher_bindings, profileHost)
    if (!defaultBinding) throw new Error(`unsupported teacher host: ${input.host}`)
    const alternate = own(registry.teacher_fallback_bindings, profileHost)
    const profile = own(registry.teacher_profiles, registry.teacher_default)
    if (!profile || playbook.frozen.teacher_default !== registry.teacher_default ||
        ![defaultBinding, alternate].every((item) => item?.model && item.model_provider &&
          item.native_agent && item.profile_id === profile.id && item.reasoning_effort) ||
        alternate.native_agent === defaultBinding.native_agent || alternate.model === defaultBinding.model) {
      throw new Error(`inconsistent teacher binding: ${profileHost}`)
    }
    const eligible = !input.model && !input.explicitModelRequest
    const switching = input.primaryFailure !== undefined
    if (switching && (!eligible || !registry.availability_failures.includes(input.primaryFailure))) {
      throw new Error("fallback blocked: requires an unpinned default teacher and a confirmed availability failure")
    }
    if (input.model && ![registry.teacher_default, defaultBinding.model, alternate.model].includes(input.model)) {
      throw new Error(`unsupported teacher model: ${input.model}`)
    }
    const binding = switching || input.model === alternate.model ? alternate : defaultBinding
    if (input.actors?.teacher.used && input.actors.teacher.resolved_model !== binding.model) {
      throw new Error("observed teacher model must match the selected teacher model")
    }
    const policy = effectivePolicy(input, { playbook })
    const promptProfile = resolvePromptProfile({ ...input, promptProfileID: policy.prompt_profile_id }, registry, playbook, profile)
    const components = [profile.core, profile.contract, profile.model_delta, promptProfile.overlay,
      input.inspectionRequest ? "references/teacher-inspection.md" : null].filter(Boolean)
    const assessment = input.inspectionRequest ? assessTeacherInspection(input.inspectionRequest) : null
    assertComponents(components)
    return {
      host: input.host,
      frontend_host: capabilities.frontend_host,
      provider_host: profileHost,
      role: input.role,
      route: input.route,
      ...binding,
      ...(switching ? { primary_model: defaultBinding.model, fallback_reason: input.primaryFailure }
        : eligible ? { fallback: { model: alternate.model, reasons: registry.availability_failures } } : {}),
      ...skillReferences,
      model_capability: modelCapability(binding.model),
      profile_id: profile.id,
      prompt_profile_id: promptProfile.id,
      recipe_id: null,
      effective_policy: policy,
      components,
      teacher: {
        astra: astraBudget(playbook.frozen.astra_token_target, input.astraSpent, input.astraCached, input.complexity),
        max_asks: playbook.frozen.teacher_max_asks,
        max_turns: playbook.frozen.teacher_max_turns,
        ...(assessment ? { inspection: {
          status: assessment.eligible ? "UNSUPPORTED_HOST" : "INELIGIBLE",
          reason: assessment.eligible ? "UNSUPPORTED_HOST" : assessment.reason,
          fallback: "WORKER_EVIDENCE",
          capability: "teacher-text-snapshot-v1",
        } } : {}),
      },
    }
  }

  if (!workerRoutes.has(input.route)) throw new Error(`unknown route: ${input.route}`)
  const routeModel = own(own(registry.worker_route_models, input.route), profileHost)
  if (routeModel && input.model && input.model !== routeModel) {
    throw new Error(`route ${input.route} requires worker model: ${routeModel}`)
  }
  const primary = routeModel || input.model || own(registry.worker_defaults, profileHost)
  const fallback = registry.worker_fallback
  const alternate = own(fallback?.models, profileHost)
  const eligible = primary && !input.model && !input.explicitModelRequest && !routeModel &&
    alternate && alternate !== primary && Array.isArray(registry.availability_failures)
  const switching = input.primaryFailure !== undefined
  if (switching && (!eligible || !registry.availability_failures.includes(input.primaryFailure))) {
    throw new Error("fallback blocked: requires an unpinned default worker and a confirmed availability failure")
  }
  const primaryProfile = own(registry.worker_profiles, `${profileHost}|${primary}`)
  if (switching && (!primaryProfile?.id || primaryProfile.retired || primaryProfile.unsupported_reason)) {
    throw new Error("fallback blocked: invalid primary profile")
  }
  const model = switching ? alternate : primary
  if (!model) throw new Error(`missing default worker model: ${input.host}`)
  const profile = own(registry.worker_profiles, `${profileHost}|${model}`)
  if (!profile) throw new Error(`unknown worker profile: ${input.host}|${model}`)
  if (!profile.binding?.model_provider || !profile.binding.write_agent || !profile.binding.read_agent) throw new Error("incomplete worker binding")
  if (profile.retired) throw new Error(`retired worker profile: ${input.host}|${model}`)
  if (profile.unsupported_reason) throw new Error(`BLOCKED_ENVIRONMENT: unsupported worker profile: ${input.host}|${model}: ${profile.unsupported_reason}`)
  if (input.actors && (!input.actors.worker.used || input.actors.worker.resolved_model !== model)) {
    throw new Error("observed worker model must match the selected worker model")
  }
  const policy = effectivePolicy(input, { playbook })
  if (input.lessons !== undefined && (!input.prerequisites || typeof input.prerequisites !== "object" || Array.isArray(input.prerequisites) ||
      Object.values(input.prerequisites).some((value) => !["string", "number", "boolean"].includes(typeof value)))) {
    throw new Error("reviewed lessons require explicit scalar prerequisite facts")
  }
  const lessons = input.lessons === undefined ? [] : selectReviewedLessons(input.lessons, {
    project_id: input.projectID,
    project_version: input.projectVersion,
    policy_version: policy.playbook_version,
    prerequisites: input.prerequisites,
  })
  const promptProfile = resolvePromptProfile({ ...input, promptProfileID: policy.prompt_profile_id }, registry, playbook, profile)
  const recipeID = policy.recipe_id
  const components = [...new Set([
    profile.core,
    profile.contract,
    profile.model_delta,
    promptProfile.overlay,
    `workflows/${input.route}.md`,
    `playbooks/recipes/${recipeID}.md`,
  ].filter(Boolean))]
  assertComponents(components)
  return {
    host: input.host,
    frontend_host: capabilities.frontend_host,
    provider_host: profileHost,
    role: input.role,
    route: input.route,
    task_class: taskClass || null,
    ...skillReferences,
    complexity: input.complexity || null,
    task_identity: taskIdentity,
    model,
    ...(switching ? { primary_model: primary, primary_profile_id: primaryProfile.id, fallback_reason: input.primaryFailure }
      : eligible ? { fallback: { model: alternate, reasons: registry.availability_failures } } : {}),
    model_capability: modelCapability(model),
    model_provider: profile.binding.model_provider,
    ...(profile.binding.reasoning_effort ? { reasoning_effort: profile.binding.reasoning_effort } : {}),
    native_agent: profile.binding[["fix", "implement", "computer-use"].includes(input.route) ? "write_agent" : "read_agent"],
    effective_policy: policy,
    budget: {
      context_tokens: policy.context_budget,
      worker_steps: policy.worker_step_budget,
      failed_hypotheses: policy.teacher_after_failed_hypotheses,
    },
    profile_id: profile.id,
    prompt_profile_id: promptProfile.id,
    recipe_id: recipeID,
    components,
    teacher: null,
    lessons,
  }
}

const arg = (name) => {
  const index = process.argv.indexOf(name)
  if (index < 0) return undefined
  if (process.argv.lastIndexOf(name) !== index) throw new Error(`${name} may be supplied only once`)
  const value = process.argv[index + 1]
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a value`)
  return value
}

// Read bounded regular JSON files supplied by the caller or the opt-in project lesson path.
const readBoundedJson = (path, maxBytes) => {
  const fd = openSync(resolve(path), constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    if (!fstatSync(fd).isFile()) throw new Error("JSON input must be a regular file")
    const buffer = Buffer.alloc(maxBytes + 1)
    let size = 0
    while (size < buffer.length) {
      const count = readSync(fd, buffer, size, buffer.length - size, null)
      if (count === 0) break
      size += count
    }
    if (size > maxBytes) throw new Error(`JSON input exceeds ${maxBytes} bytes`)
    return JSON.parse(buffer.subarray(0, size).toString("utf8"))
  } finally { closeSync(fd) }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const tokenCount = (flag) => {
      const raw = arg(flag)
      if (raw === undefined) return undefined
      if (!/^\d+$/.test(raw)) throw new Error(`invalid Astra token count for ${flag}`)
      return Number(raw)
    }
    const actorsPath = arg("--actors")
    const legacyLessonsPath = arg("--lessons")
    const explicitLessonsPath = arg("--project-lessons")
    const legacyProject = arg("--project")
    const projectID = arg("--project-id")
    const projectVersion = arg("--project-version")
    const prerequisitesPath = arg("--prerequisites")
    const workspace = arg("--workspace")
    const role = arg("--role")
    const playbookPath = arg("--playbook")
    if (legacyLessonsPath && explicitLessonsPath) throw new Error("provide only one of --project-lessons and --lessons")
    if (projectID && legacyProject) throw new Error("provide only one of --project-id and --project")
    const explicitPath = explicitLessonsPath ?? legacyLessonsPath
    if (explicitPath && (!(projectID ?? legacyProject) || !projectVersion || !prerequisitesPath)) {
      throw new Error(`${explicitLessonsPath ? "--project-lessons" : "--lessons"} requires --project-id (or --project), --project-version and --prerequisites`)
    }
    const projectLessonsPath = role === "worker" && workspace && projectID && projectVersion && prerequisitesPath
      ? resolve(workspace, ".aw/lessons.json") : undefined
    const lessonsPath = explicitPath ?? (projectLessonsPath && existsSync(projectLessonsPath) ? projectLessonsPath : undefined)
    const value = resolveSelection({
      actors: actorsPath ? readBoundedJson(actorsPath, 16384) : undefined,
      lessons: lessonsPath ? readBoundedJson(lessonsPath, 262144) : undefined,
      projectID: projectID ?? legacyProject,
      projectVersion,
      prerequisites: prerequisitesPath ? readBoundedJson(prerequisitesPath, 16384) : undefined,
      host: arg("--host"),
      providerHost: arg("--provider-host"),
      role,
      model: arg("--model"),
      mainModel: arg("--main-model"),
      route: arg("--route"),
      taskClass: arg("--task-class"),
      signals: arg("--signals")?.split(",").map((signal) => signal.trim()),
      complexity: arg("--complexity"),
      taskID: arg("--task-id"),
      snapshotID: arg("--snapshot-id"),
      checkVersion: arg("--check-version"),
      promptProfileID: arg("--prompt-profile-id"),
      explicitModelRequest: process.argv.includes("--explicit-model-request"),
      primaryFailure: arg("--primary-failure"),
      astraSpent: tokenCount("--astra-spent"),
      astraCached: tokenCount("--astra-cached"),
    }, playbookPath ? { playbook: readBoundedJson(playbookPath, 1048576) } : {})
    const { runID, context } = resolveRunBinding({ token: arg("--run-context"), runIDs: [arg("--run-id")],
      profileHost: value.provider_host, playbookVersion: value.effective_policy.playbook_version })
    if (runID) value.run_id = runID
    if (value.role === "worker" && runID) {
      if (!value.task_class || !value.complexity) {
        value.selection_receipt = { status: "UNRECORDED", reason: "MISSING_TASK_IDENTITY" }
      } else {
        writeSelectionReceipt({ runID, selection: value })
        value.selection_receipt = { status: "RECORDED", source: context ? "run-context" : "supplied-run-id" }
      }
    }
    process.stdout.write(`${JSON.stringify(value, null, 2)}\n`)
  } catch (error) {
    process.stderr.write(`resolve-profile.mjs: ${error.message}\n`)
    process.exitCode = 1
  }
}
