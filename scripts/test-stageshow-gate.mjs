#!/usr/bin/env node
// Exercise the real StageShow finishReport and verification logic without a browser.
// A sampled framing finding must flow through clipFindings -> gate -> process exit code.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { coverage, motionFindings, printCoverage, reportResult } from '../skills/stageshow/scripts/verification.mjs'

const film = readFileSync(new URL('../skills/stageshow/scripts/film.mjs', import.meta.url), 'utf8')
const begin = film.indexOf('const clipFindings = ')
const end = film.indexOf('\nconst shots = []', begin)
assert.ok(begin > 0 && end > begin, 'StageShow reporting functions must remain discoverable')
const reportCode = film.slice(begin, end)

function runCapture({ gate = false, strict = false, finding = null, incomplete = false } = {}) {
  const output = []
  const childProcess = { exitCode: 0 }
  // Five well-spaced, populated animation samples make the coverage COMPLETE.
  const frames = [0, 16, 32, 48, 64].map((t) => ({ t, items: [{ tag: 'span' }] }))
  const snapshot = {
    stages: {
      'stage-1': {
        label: 'test-stage',
        frames,
        motion: { start: 0, ink: [], flagged: [] },
      },
    },
    errors: incomplete ? ['recording unavailable'] : [],
  }
  const clipped = new Map()
  if (finding) {
    clipped.set('stage-1: ' + finding, {
      stageKey: 'stage-1',
      message: finding,
      at: ['0.0s', '0.1s'],
    })
  }
  const ctx = {
    snapshot,
    process: childProcess,
    console: { log: (...parts) => output.push(parts.join(' ')), error: (...parts) => output.push(parts.join(' ')) },
    has: (flag) => flag === 'gate' ? gate : flag === 'strict' ? strict : false,
    notes: [],
    still: false,
    slow: 1,
    reportPath: null,
    scaleNotes: [],
    clipped,
    clipSamples: new Map([['stage-1', 2]]),
    layoutSamples: new Map(),
    layoutDeferred: new Map(),
    cameraSkipped: [],
    sideSatellites: new Set(),
    coverage,
    reportResult,
    printCoverage,
    motionFindings,
    contentChanges: () => [],
    analyse: () => [],
  }
  runInNewContext(reportCode + '\nfinishReport(snapshot, 64)', ctx, { timeout: 2000 })
  return { exitCode: childProcess.exitCode, output: output.join('\n') }
}

const bad = 'framing: hero window is cut by the crop'
const nonGate = 'touching: label sits close to another box'

const cases = [
  ['gate failure, no strict', { gate: true, finding: bad }, 1, /rehearsal failed: 1 never-intentional/],
  ['gate failure, strict', { gate: true, strict: true, finding: bad }, 1, /rehearsal failed/],
  ['clean gate', { gate: true }, 0, /rehearsal passed/],
  ['non-gate finding does not fail gate', { gate: true, finding: nonGate }, 0, /rehearsal passed/],
  ['strict without gate retains its failure', { strict: true, finding: bad }, 1, /film: issues/],
  ['non-strict without gate retains ordinary mode', { finding: bad }, 0, /film: issues/],
  ['incomplete gate with failing finding preserves exit 2', { gate: true, finding: bad, incomplete: true }, 2, /rehearsal failed/],
  ['incomplete without gate preserves exit 2', { incomplete: true }, 2, /film: inconclusive/],
]

for (const [name, opts, expectedExit, outputPattern] of cases) {
  const result = runCapture(opts)
  assert.equal(result.exitCode, expectedExit, name + '\n' + result.output)
  assert.match(result.output, outputPattern, name)
  console.log('PASS ' + name)
}
