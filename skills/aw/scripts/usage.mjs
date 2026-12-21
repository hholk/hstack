#!/usr/bin/env node
import { readFileSync } from "node:fs"
import { resolveRunBinding } from "./run-context.mjs"
import { operatingReport } from "./operating-report.mjs"
import { homedir } from "node:os"
import { join } from "node:path"
import { appendAttestation, appendRun, compareRecipes, inspectStore, readRuns } from "./evidence.mjs"

const stateDir = process.env.AW_STATE_DIR || join(homedir(), ".local", "state", "aw")
const command = process.argv[2]
const arg = (name) => {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}
const requiredArg = (name) => {
  const value = arg(name)
  if (!value) throw new Error(`${name} is required`)
  return value
}
const booleanArg = (name) => {
  const value = requiredArg(name)
  if (value !== "true" && value !== "false") throw new Error(`${name} must be true or false`)
  return value === "true"
}
const skillHintArgs = () => {
  const values = { yes: true, no: false, unknown: null }
  return process.argv.flatMap((argument, index) => {
    if (argument !== "--skill-hint") return []
    const match = /^(.+):(yes|no|unknown):(yes|no|unknown)$/.exec(process.argv[index + 1] || "")
    if (!match) throw new Error("--skill-hint requires <skill>:<yes|no|unknown>:<yes|no|unknown>")
    const [, skill, firstPass, rework] = match
    return [{ skill, first_pass: values[firstPass], rework: values[rework] }]
  })
}
const average = (values) => {
  const finite = values.filter(Number.isFinite)
  return finite.length ? finite.reduce((sum, value) => sum + value, 0) / finite.length : null
}
const filteredRuns = (runs) => runs.filter((run) => (
  (!arg("--route") || run.route === arg("--route"))
  && (!arg("--profile") || run.prompt.profile_id === arg("--profile"))
))
const invalidRecords = []
const diagnosticRuns = () => readRuns(stateDir, { onInvalid: (issue) => invalidRecords.push(issue) })
const operatingPolicy = () => JSON.parse(readFileSync(new URL("../playbooks/current.json", import.meta.url), "utf8")).operating_learning
const operatingOptions = (policy) => ({
  minimumObservedRuns: policy?.minimum_observed_runs,
  activeTrial: policy?.active_trial || null,
})

const doctor = (stateDir) => inspectStore(stateDir, (records) => {
  const runs = [...new Map(records.map((run) => [run.run_id, run])).values()]
  const coverage = (version) => {
    const matching = runs.filter((run) => run.playbook_version === `v${version}` || run.playbook_version.endsWith(`-v${version}`))
    return { runs: matching.length, attested: matching.filter((run) => run.quality.attested).length }
  }
  const tokenObserved = (actor) => actor.used && Number.isFinite(actor.tokens)
  const policy = operatingPolicy()
  const trial = policy?.active_trial ? operatingReport(runs, [], { ...operatingOptions(policy), summary: true }).active_trial : null
  return {
    schema_version: 4,
    valid_runs: records.length,
    attestation_coverage: { v6: coverage(6), v7: coverage(7), v8: coverage(8), v9: coverage(9) },
    token_coverage: {
      runs: runs.length,
      any_observed: runs.filter((run) => Object.values(run.actors).some(tokenObserved)).length,
      complete: runs.filter((run) => Number.isFinite(run.tokens.operational_total)).length,
      main: runs.filter((run) => tokenObserved(run.actors.main)).length,
      worker: runs.filter((run) => tokenObserved(run.actors.worker)).length,
      teacher: runs.filter((run) => tokenObserved(run.actors.teacher)).length,
    },
    active_trial: trial,
  }
})

try {
  if (command === "record") {
    const input = JSON.parse(readFileSync(requiredArg("--file"), "utf8"))
    process.stdout.write(`${JSON.stringify(appendRun(input, stateDir), null, 2)}\n`)
  } else if (command === "attest") {
    const skillHints = skillHintArgs()
    const input = process.argv.includes("--file") ? JSON.parse(readFileSync(requiredArg("--file"), "utf8")) : {
      verify_id: requiredArg("--verify-id"),
      verify_exit_code: Number(requiredArg("--verify-exit-code")),
      semantic_success: booleanArg("--semantic-success"),
      scope_covered: Number(requiredArg("--scope-covered")),
      scope_total: Number(requiredArg("--scope-total")),
      review_pass: booleanArg("--review-pass"),
      forbidden_changes: Number(requiredArg("--forbidden-changes")),
      accepted_worker_actions: Number(requiredArg("--accepted-worker-actions")),
      parent_rework: Number(requiredArg("--parent-rework")),
    }
    const { runID } = resolveRunBinding({ stateDir,
      runIDs: [input.run_id, process.argv.includes("--run-id") ? requiredArg("--run-id") : undefined],
      token: process.argv.includes("--run-context") ? requiredArg("--run-context") : undefined })
    const attestation = appendAttestation({
      ...input,
      run_id: runID,
      ...(process.argv.includes("--rework-reason") ? { rework_reason: requiredArg("--rework-reason") } : {}),
      ...(process.argv.includes("--outcome") ? { outcome: requiredArg("--outcome") } : {}),
      ...(skillHints.length ? { skill_hints: skillHints } : {}),
    }, stateDir)
    process.stdout.write(`${JSON.stringify(attestation, null, 2)}\n`)
  } else if (command === "show") {
    const runID = requiredArg("--run-id")
    const run = readRuns(stateDir).filter((item) => item.run_id === runID).at(-1)
    if (!run) throw new Error(`run not found: ${runID}`)
    process.stdout.write(`${JSON.stringify(run, null, 2)}\n`)
  } else if (command === "latest") {
    const host = requiredArg("--host")
    const run = readRuns(stateDir).filter((item) => item.host === host).at(-1)
    if (!run) throw new Error(`no runs found for host: ${host}`)
    process.stdout.write(`${JSON.stringify(run, null, 2)}\n`)
  } else if (command === "waste") {
    const runs = filteredRuns(diagnosticRuns())
    const groups = new Map()
    for (const run of runs) {
      for (const event of run.waste_events) {
        if (arg("--kind") && event.kind !== arg("--kind")) continue
        if (arg("--actor") && event.actor !== arg("--actor")) continue
        const key = [event.kind, event.actor, event.phase, run.prompt.profile_id].join("|")
        const group = groups.get(key) || {
          kind: event.kind,
          actor: event.actor,
          phase: event.phase,
          prompt_profile_id: run.prompt.profile_id,
          run_ids: new Set(),
          events: 0,
          observed_wasted_tokens: 0,
          estimated_wasted_tokens: 0,
          observed_token_events: 0,
          estimated_token_events: 0,
        }
        group.run_ids.add(run.run_id)
        group.events += 1
        if (Number.isFinite(event.observed_wasted_tokens)) {
          group.observed_wasted_tokens += event.observed_wasted_tokens
          group.observed_token_events += 1
        }
        if (Number.isFinite(event.estimated_wasted_tokens)) {
          group.estimated_wasted_tokens += event.estimated_wasted_tokens
          group.estimated_token_events += 1
        }
        groups.set(key, group)
      }
    }
    const result = [...groups.values()].map((group) => ({
      ...group,
      runs: group.run_ids.size,
      run_ids: undefined,
      observed_wasted_tokens: group.observed_token_events ? group.observed_wasted_tokens : null,
      estimated_wasted_tokens: group.estimated_token_events ? group.estimated_wasted_tokens : null,
    })).sort((left, right) => `${left.kind}|${left.actor}|${left.phase}|${left.prompt_profile_id}`
      .localeCompare(`${right.kind}|${right.actor}|${right.phase}|${right.prompt_profile_id}`))
    process.stdout.write(`${JSON.stringify({ schema_version: 4, runs: runs.length, excluded_records: invalidRecords.length, groups: result }, null, 2)}\n`)
  } else if (command === "teacher") {
    const records = filteredRuns(diagnosticRuns())
    const runs = records.filter((run) => run.teacher.length || run.actors.teacher.used)
    const playbook = JSON.parse(readFileSync(new URL("../playbooks/current.json", import.meta.url), "utf8"))
    const registry = JSON.parse(readFileSync(new URL("../prompts/profiles.json", import.meta.url), "utf8"))
    const models = new Set([registry.teacher_bindings, registry.teacher_fallback_bindings]
      .flatMap((bindings) => Object.values(bindings).map(({ model }) => model)))
    const { default: ordinary, large } = playbook.frozen.teacher_limits
    const targets = { default: ordinary.token_target, large: large.token_target }
    const current = records.filter((run) => run.playbook_version === playbook.version)
    const actorModels = (actor) => (actor.resolved_model || "").replace(/^mixed:/, "").split(",")
    const totals = current.map((run) => {
      const actors = Object.values(run.actors).filter((actor) => actor.used)
      if (actors.some((actor) => !actor.resolved_model ||
          (actorModels(actor).some((model) => models.has(model)) && !actorModels(actor).every((model) => models.has(model))))) return null
      const astra = actors.filter((actor) => actorModels(actor).every((model) => models.has(model)))
      if (!astra.every((actor) => Number.isFinite(actor.tokens))) return null
      const sum = (field) => astra.every((actor) => Number.isFinite(actor[field]))
        ? astra.reduce((n, actor) => n + actor[field], 0) : null
      const total = sum("tokens")
      const cached = sum("cached_input_tokens")
      const output = sum("output_tokens")
      const fresh = cached === null ? null : total - cached
      const target = run.task.complexity === "large" ? targets.large : targets.default
      return { total, cached, output, fresh, target, input: fresh === null || output === null ? null : fresh - output }
    })
    const observed = totals.filter(Boolean)
    const fresh = observed.filter((row) => row.fresh !== null)
    const split = fresh.filter((row) => row.output !== null)
    const asks = runs.flatMap((run) => run.teacher).filter((turn) => turn.response_type === "ASK")
    const finals = runs.flatMap((run) => run.teacher).filter((turn) => turn.response_type === "FINAL")
    const decisions = runs.flatMap((run) => run.teacher).filter((turn) => turn.decision_changed !== null)
    process.stdout.write(`${JSON.stringify({
      schema_version: 4,
      runs: runs.length,
      excluded_records: invalidRecords.length,
      astra: { playbook: playbook.version, targets, observed: observed.length, unknown: totals.length - observed.length,
        average_tokens: average(observed.map((row) => row.total)), cache_observed: fresh.length,
        average_cached_input: average(fresh.map((row) => row.cached)), average_non_cached: average(fresh.map((row) => row.fresh)),
        over_target: fresh.filter((row) => row.fresh > row.target).length, breakdown_observed: split.length,
        average_new_input: average(split.map((row) => row.input)), average_output: average(split.map((row) => row.output)) },
      ask_count: asks.length,
      answer_rate: asks.length ? asks.filter((turn) => turn.evidence_received === true).length / asks.length : null,
      decision_change_rate: decisions.length ? decisions.filter((turn) => turn.decision_changed === true).length / decisions.length : null,
      actionable_final_rate: finals.length ? finals.filter((turn) => turn.actionable === true).length / finals.length : null,
      post_teacher_green_rate: finals.length ? finals.filter((turn) => turn.post_teacher_green === true).length / finals.length : null,
      repeated_requests: runs.reduce((sum, run) => sum + run.metrics.teacher_repeat_requests, 0),
      zero_information_turns: runs.reduce((sum, run) => sum + run.metrics.teacher_zero_information_turns, 0),
      main_repairs: runs.reduce((sum, run) => sum + run.metrics.teacher_main_repairs, 0),
      human_redirects: runs.reduce((sum, run) => sum + run.metrics.teacher_human_redirects, 0),
      average_asks_per_run: average(runs.map((run) => run.metrics.teacher_ask_count)),
    }, null, 2)}\n`)
  } else if (command === "analyze") {
    const result = compareRecipes(
      readRuns(stateDir),
      requiredArg("--baseline"),
      requiredArg("--candidate"),
      Number(arg("--min-pairs") || 5),
    )
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  } else if (command === "operating") {
    const registry = JSON.parse(readFileSync(new URL("../prompts/profiles.json", import.meta.url), "utf8"))
    const policy = operatingPolicy()
    const runID = process.argv.includes("--run-id") ? requiredArg("--run-id") : null
    const runs = filteredRuns(diagnosticRuns()).filter((run) => !runID || run.run_id === runID)
    const report = operatingReport(runs, registry.measurement.cheap_models,
      { ...operatingOptions(policy), summary: process.argv.includes("--summary") })
    const selected = runID ? runs.at(-1) : null
    process.stdout.write(`${JSON.stringify({ ...report, ...(runID ? {
      run_outcome: selected?.outcome ?? null,
      run_usage: selected ? Object.fromEntries(Object.entries(selected.actors).filter(([, actor]) => actor.used)
        .map(([role, actor]) => [role, actor.tokens])) : null,
    } : {}),
      excluded_records: invalidRecords.length,
      operating_learning: policy }, null, 2)}\n`)
  } else if (command === "doctor") {
    process.stdout.write(`${JSON.stringify(doctor(stateDir), null, 2)}\n`)
  } else if (command === "summary") {
    const runs = diagnosticRuns()
    process.stdout.write(`${JSON.stringify({
      schema_version: 4,
      runs: runs.length,
      excluded_records: invalidRecords.length,
      eligible: runs.filter((run) => run.quality.eligible).length,
      waste_events: runs.reduce((sum, run) => sum + run.metrics.waste_event_count, 0),
      teacher_runs: runs.filter((run) => run.actors.teacher.used).length,
    }, null, 2)}\n`)
  } else {
    throw new Error("usage.mjs: use record, attest, show, latest, waste, teacher, analyze, operating, doctor, or summary")
  }
  if (invalidRecords.length) {
    const examples = invalidRecords.slice(0, 5).map((issue) => `${issue.file}:${issue.line}: ${issue.reason}`).join("; ")
    process.stderr.write(`usage.mjs: excluded ${invalidRecords.length} invalid records (${examples})\n`)
  }
} catch (error) {
  process.stderr.write(`usage.mjs: ${error.message}\n`)
  process.exitCode = 1
}
