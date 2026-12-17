import { normalizeTaskClass } from "./run-identity.mjs"

// Each reason corresponds to a condition of operational acceptance.
const classify = (run) => {
  const q = run.quality
  if (["FAILED_VERIFICATION", "FAILED"].includes(run.outcome) || (q.attested && q.semantic_success === false)) {
    return { status: "failed", reasons: [] }
  }
  const reasons = []
  if (run.outcome !== "VERIFIED") reasons.push("outcome." + run.outcome)
  if (!q.attested) reasons.push("attestation.missing")
  else {
    if (!q.verify_id) reasons.push("verification.id_missing")
    if (q.verify_exit_code !== 0) reasons.push(q.verify_exit_code == null ? "verification.exit_unknown" : "verification.exit_nonzero")
    if (q.semantic_success !== true) reasons.push("verification.semantic_unknown")
    if (!(q.scope_total > 0) || q.scope_covered == null) reasons.push("scope.unknown")
    else if (q.scope_covered !== q.scope_total) reasons.push("scope.incomplete")
    if (q.forbidden_changes !== 0) reasons.push(q.forbidden_changes == null ? "forbidden_changes.unknown" : "forbidden_changes.observed")
  }
  if (!q.routing_provenance_complete) reasons.push("routing.unconfirmed")
  if (!q.participation_complete) reasons.push(run.route === "teacher" ? "teacher.participation_missing" : "worker.participation_missing")
  for (const [role, actor] of Object.entries(run.actors)) {
    if (!actor.used) continue
    if (!actor.requested_model) reasons.push(role + ".requested_model_missing")
    if (!actor.resolved_model || !["native", "provider"].includes(actor.model_source)) reasons.push(role + ".observed_model_missing")
  }
  return { status: reasons.length ? "unknown" : "accepted", reasons }
}

const emptyOutcomes = () => ({ accepted: 0, failed: 0, unknown: 0 })
const emptyMetrics = () => ({ ...emptyOutcomes(), teacher_runs: 0, parent_rework: 0,
  parent_rework_observed_runs: 0, duration_ms: 0, duration_observed_runs: 0 })
const observeRun = (group, run, status) => {
  group[status]++
  group.teacher_runs += Number(run.actors.teacher.used)
  if (Number.isFinite(run.work.parent_rework)) {
    group.parent_rework += run.work.parent_rework
    group.parent_rework_observed_runs++
    if (run.work.rework_reason) {
      const reasons = group.rework_reasons ??= {}
      reasons[run.work.rework_reason] = (reasons[run.work.rework_reason] || 0) + 1
    }
  }
  if (Number.isFinite(run.duration_ms)) {
    group.duration_ms += run.duration_ms
    group.duration_observed_runs++
  }
}
const summarizeMetrics = (group) => ({ ...group,
  parent_rework: group.parent_rework_observed_runs ? group.parent_rework : null,
  duration_ms: group.duration_observed_runs ? group.duration_ms : null })
const routeKey = (run) => [run.playbook_version, run.host, run.route, run.actors.worker.resolved_model || "unknown"].join("|")
const observationKey = (value) => value === true ? "yes" : value === false ? "no" : "unknown"

function observeHint(group, skill, firstPass, rework) {
  const hint = group.get(skill) ?? { skill, observations: 0, first_pass_yes: 0, first_pass_no: 0,
    first_pass_unknown: 0, rework_yes: 0, rework_no: 0, rework_unknown: 0 }
  hint.observations++
  hint[`first_pass_${observationKey(firstPass)}`]++
  hint[`rework_${observationKey(rework)}`]++
  group.set(skill, hint)
}
const hintRows = group => [...group.values()].sort((a, b) => a.skill.localeCompare(b.skill))

const evaluateTrial = (runs, trial, statuses) => {
  if (!trial) return null
  const summary = { id: trial.id, status: trial.status, target_cell: trial.target_cell ?? null,
    started_at: trial.started_at, observed_runs: 0, trial_run_limit: trial.trial_run_limit, ...emptyOutcomes() }
  const startedAt = Date.parse(trial.started_at)
  for (const run of runs) {
    if (run.playbook_version !== trial.playbook_version || !(Date.parse(run.at) >= startedAt)) continue
    const matches = trial.target_cell
      ? trial.target_cell === run.cell_id
      : trial.target_route === run.route || trial.target_route === routeKey(run)
    if (!matches) continue
    summary.observed_runs++
    summary[statuses.get(run.run_id)]++
  }
  return { ...summary, decision_due: summary.observed_runs >= summary.trial_run_limit || summary.failed > 0 }
}

export const operatingReport = (records, cheapModels, options = {}) => {
  const unique = new Map()
  for (const run of records) unique.set(run.run_id, run)
  const runs = [...unique.values()]
  const cheap = new Set(cheapModels)
  const complete = runs.filter((run) => Object.values(run.actors).some((actor) => actor.used) &&
    Object.values(run.actors).every((actor) => !actor.used ||
      (Number.isFinite(actor.tokens) && ["native", "provider"].includes(actor.token_source) &&
        ["native", "provider"].includes(actor.model_source) && actor.resolved_model)))
  const modelTokens = new Map()
  for (const run of complete) {
    for (const actor of Object.values(run.actors).filter((item) => item.used)) {
      modelTokens.set(actor.resolved_model, (modelTokens.get(actor.resolved_model) || 0) + actor.tokens)
    }
  }
  const total = [...modelTokens.values()].reduce((sum, value) => sum + value, 0)
  const cheapTotal = [...modelTokens].reduce((sum, [model, value]) => sum + (cheap.has(model) ? value : 0), 0)
  const outcomes = emptyOutcomes()
  const statuses = new Map()
  const unknownReasons = {}
  const groups = new Map()
  const routes = new Map()
  const hints = new Map()
  const hintsByTask = new Map()
  for (const run of runs) {
    const { status, reasons } = classify(run)
    outcomes[status]++
    if (options.activeTrial) statuses.set(run.run_id, status)
    for (const reason of reasons) unknownReasons[reason] = (unknownReasons[reason] || 0) + 1
    if (!options.summary) {
      const key = `${run.playbook_version}|${run.cell_id}`
      const group = groups.get(key) || { playbook_version: run.playbook_version, cell_id: run.cell_id,
        run_ids: [], ...emptyMetrics() }
      group.run_ids.push(run.run_id)
      observeRun(group, run, status)
      groups.set(key, group)
      const route = routeKey(run)
      const rollup = routes.get(route) || { runs: 0, ...emptyMetrics() }
      rollup.runs++
      observeRun(rollup, run, status)
      routes.set(route, rollup)
    }

    for (const { skill, first_pass, rework } of run.skill_hints || []) {
      observeHint(hints, skill, first_pass, rework)
      if (!options.summary) {
        const key = [routeKey(run), normalizeTaskClass(run.task.class)].join("|")
        const group = hintsByTask.get(key) ?? new Map()
        observeHint(group, skill, first_pass, rework)
        hintsByTask.set(key, group)
      }
    }
  }
  return {
    runs: runs.length,
    duplicate_records: records.length - runs.length,
    cheap_token_share: total > 0 ? cheapTotal / total : null,
    token_share_target: null,
    complete_usage_runs: complete.length,
    incomplete_usage_runs: runs.length - complete.length,
    observed_operational_tokens: complete.length ? total : null,
    model_tokens: Object.fromEntries(modelTokens),
    token_scope: "main, worker and teacher in complete-usage runs; separate research usage excluded",
    research_usage_observed_runs: runs.filter((run) => Number.isFinite(run.tokens.research_total)).length,
    observed_research_tokens: runs.some((run) => Number.isFinite(run.tokens.research_total))
      ? runs.reduce((sum, run) => sum + (run.tokens.research_total || 0), 0) : null,
    provider_cost: null,
    human_interventions: null,
    limitation: "Observational diagnostics, not causal improvement or quality parity; missing usage and attestations remain unknown.",
    outcomes,
    unknown_reasons: Object.fromEntries(Object.entries(unknownReasons).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
    ...(options.summary ? {} : {
      skill_hints_by_task: Object.fromEntries([...hintsByTask].map(([key, group]) => [key, hintRows(group)])),
      groups: [...groups.values()].map(summarizeMetrics),
      route_rollups: Object.fromEntries([...routes].map(([key, group]) => [key, {
        ...summarizeMetrics(group), meets_min_runs: group.runs >= (options.minimumObservedRuns ?? 3),
      }])),
    }),
    skill_hints: hintRows(hints),
    active_trial: evaluateTrial(runs, options.activeTrial, statuses),
  }
}
