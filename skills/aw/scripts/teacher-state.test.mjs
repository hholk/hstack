import test from "node:test"
import assert from "node:assert/strict"
import {
  astraBudget,
  assessTeacherRequest,
  acceptTeacherReply,
  selectEvidenceWorker,
} from "./teacher-state.mjs"

test("accepts a decisive bounded request after a useful probe", () => {
  assert.deepEqual(assessTeacherRequest({
    state: "MISSING_DECISIVE",
    decision: "choose ownership boundary",
    known: ["src/a.js:10"],
    missing: "whether callers require synchronous completion",
    attempted: ["rg caller src"],
    humanDecision: false,
  }), { eligible: true, reason: null })
})

test("rejects ineligible requests with stable reasons", () => {
  assert.equal(assessTeacherRequest({
    state: "MISSING_DECISIVE",
    decision: "choose product behavior",
    known: [],
    missing: "preferred UX",
    attempted: [],
    humanDecision: true,
  }).reason, "HUMAN_DECISION_REQUIRED")
  assert.equal(assessTeacherRequest({
    state: "MISSING_DECISIVE",
    decision: "choose implementation",
    known: [],
    missing: "caller behavior",
    attempted: [],
  }).reason, "MISSING_EVIDENCE_REFERENCES")
  assert.equal(assessTeacherRequest({
    state: "CONFLICTING",
    decision: "cosmetic naming",
    known: ["a.js"],
    missing: "preferred spelling",
    attempted: ["rg name"],
    material: false,
  }).reason, "NOT_DECISION_RELEVANT")
  assert.equal(assessTeacherRequest({
    state: "EXHAUSTED",
    decision: "pick causal fix",
    known: ["test output"],
    missing: "root cause",
    attempted: ["test"],
    cheaperCheckAvailable: true,
  }).reason, "CHEAPER_CHECK_AVAILABLE")
})

test("routes evidence collection by independence need", () => {
  assert.equal(selectEvidenceWorker({ type: "verify", conflicting: false }), "existing")
  assert.equal(selectEvidenceWorker({ type: "compare", conflicting: false }), "fresh-read-only")
  assert.equal(selectEvidenceWorker({ type: "inspect", conflicting: true }), "fresh-read-only")
})

const limits = { max_asks: 2, max_turns: 4 }

test("bundle the first ASK and allow a second only on new, decision-changing evidence", () => {
  const ask = { type: "ASK", valid: true, target: "retry origin" }
  const first = acceptTeacherReply({}, ask, limits)
  assert.equal(first.action, "COLLECT_EVIDENCE")
  const gained = { ...first, informationGain: true }
  assert.equal(acceptTeacherReply(gained, { ...ask, target: " Retry  Origin ", decisionChanging: true }, limits).reason, "REPEATED_TARGET")
  const followup = { ...ask, target: "idempotency key" }
  assert.equal(acceptTeacherReply(gained, followup, limits).reason, "NO_NEW_DECISION_GAP")
  const second = acceptTeacherReply(gained, { ...followup, decisionChanging: true }, limits)
  assert.equal(second.action, "COLLECT_EVIDENCE")
  const last = acceptTeacherReply(second, ask, limits)
  assert.equal(last.action, "FORCE_FINAL")
  assert.equal(acceptTeacherReply(last, ask, limits).terminal, "TEACHER_EXHAUSTED")
  assert.equal(acceptTeacherReply(last, { type: "FINAL" }, limits).terminal, "FINAL")
  const repair = acceptTeacherReply({}, { type: "ASK", valid: false }, limits)
  assert.equal(repair.action, "REPAIR_ASK")
  assert.equal(acceptTeacherReply(repair, { type: "ASK", valid: false }, limits).action, "FORCE_FINAL")
})

test("stops more questions after zero information gain", () => {
  const value = acceptTeacherReply(
    { asks: 1, turns: 2, askRepairs: 0, informationGain: false },
    { type: "ASK", valid: true },
    limits,
  )
  assert.equal(value.action, "FORCE_FINAL")
  assert.equal(value.reason, "NO_INFORMATION_GAIN")
})

test("FINAL ends the thread immediately", () => {
  const value = acceptTeacherReply(
    { asks: 1, turns: 2, askRepairs: 0, informationGain: true },
    { type: "FINAL", valid: true },
    limits,
  )
  assert.equal(value.terminal, "FINAL")
  assert.equal(value.turns, 3)
})

test("a material choice precedes failure and needs distinct options, counterevidence and a falsifier", () => {
  const request = { state: "MATERIAL_CHOICE", material: true, decision: "deduplication owner",
    known: ["client.js:42 sends retries"], attempted: ["inspect retry path"], missing: "which layer owns retries",
    options: ["client", "server"], counterevidence: "two clients can retry independently", falsifier: "replay across clients" }
  assert.equal(assessTeacherRequest(request).eligible, true)
  for (const change of [{ options: ["client", " Client "] }, { counterevidence: "" }, { falsifier: null }]) {
    assert.equal(assessTeacherRequest({ ...request, ...change }).reason, "INCOMPLETE_DECISION")
  }
  assert.equal(assessTeacherRequest({ ...request, humanDecision: true }).reason, "HUMAN_DECISION_REQUIRED")
})

test("cache hits free planning room and the soft target never blocks a critical decision", () => {
  const warm = astraBudget(4500, 9000, 7000, "large")
  assert.equal(warm.remaining, 2500)
  assert.equal(warm.case_tokens, 2600)
  assert.equal(astraBudget(4500, 0, null, "small").case_tokens, 800)
  const cold = astraBudget(4500, 9000)
  assert.equal(cold.cached_input, null)
  assert.equal(cold.remaining, 0)
  const reply = (type, decisionChanging) => acceptTeacherReply({}, { type, decisionChanging }, { ...limits, astra: cold })
  assert.equal(reply("ASK").action, "FORCE_FINAL")
  assert.equal(reply("ASK", true).action, "COLLECT_EVIDENCE")
  assert.equal(reply("FINAL").terminal, "FINAL")
  assert.equal(reply("HUMAN_QUESTION").action, "ASK_HUMAN")
  for (const spent of [-1, 0.1, NaN, null]) assert.throws(() => astraBudget(4500, spent), /invalid Astra/)
  assert.throws(() => astraBudget(4500, 400, 401), /invalid Astra/)
})

test("large cases collect five productive ASKs with one repair and still accept FINAL", () => {
  const limits = { max_asks: 5, max_turns: 7 }
  for (const repair of [false, true]) {
    let state = {}
    if (repair) {
      state = acceptTeacherReply(state, { type: "ASK", valid: false }, limits)
      assert.equal(state.action, "REPAIR_ASK")
    }
    for (let ask = 1; ask <= 5; ask++) {
      state = acceptTeacherReply({ ...state, informationGain: true },
        { type: "ASK", valid: true, target: `Decision gap ${ask}`, decisionChanging: true }, limits)
      assert.equal(state.action, "COLLECT_EVIDENCE")
      assert.equal(state.asks, ask)
    }
    const extra = acceptTeacherReply({ ...state, informationGain: true },
      { type: "ASK", valid: true, target: "Sixth question", decisionChanging: true }, limits)
    assert.equal(extra.action, repair ? "STOP" : "FORCE_FINAL")
    const final = acceptTeacherReply(state, { type: "FINAL" }, limits)
    assert.equal(final.terminal, "FINAL")
    assert.equal(final.turns, repair ? 7 : 6)
    if (repair) assert.equal(acceptTeacherReply(final, { type: "FINAL" }, limits).terminal, "TEACHER_EXHAUSTED")
  }
})
