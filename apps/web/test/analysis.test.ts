import assert from 'node:assert/strict'
import test from 'node:test'
import { baselineSetup, solveAero } from '../src/engine.ts'
import {
  captureRun,
  coefficient,
  difference,
  loadArchive,
  makeSnapshot,
  SNAPSHOT_PREFIX,
  sweep,
  waterfall,
} from '../src/analysis/model.ts'

const baseline = baselineSetup()
const result = solveAero(baseline)
test('waterfalls preserve signed running load and the whole-car total across zero', () => {
  for (const field of ['downforceN', 'dragN'] as const) {
    const steps = waterfall(result, field)
    assert.equal(steps.length, 8)
    assert.equal(steps[0]!.start, 0)
    if (field === 'downforceN') assert.ok(steps[0]!.end < 0 && steps[1]!.end > 0)
    for (let i = 1; i < 7; i++) assert.equal(steps[i]!.start, steps[i - 1]!.end)
    assert.equal(steps[7]!.start, 0)
    assert.equal(steps[6]!.end, steps[7]!.end)
    assert.equal(steps[7]!.end, result[field])
  }
})
test('zero flow has missing measured coefficients and no comparable delta', () => {
  const setup = baselineSetup()
  setup.boundary.windKmh = 0
  const r = solveAero(setup)
  for (const key of ['cd', 'clDown', 'liftDragRatio'] as const) assert.equal(coefficient(r, key), null)
  assert.equal(difference(coefficient(r, 'cd'), result.cd), null)
  assert.ok(
    sweep(setup, 'height').every((p) => p.cd === null && p.clDown === null && p.liftDragRatio === null),
  )
  const speed = sweep(setup, 'speed')
  assert.equal(speed[0]!.x, 0)
  assert.equal(speed[0]!.cd, null)
  assert.ok(speed[1]!.cd! > 0)
})
test('saved operating point belongs to both scans; editing the working copy cannot alter a snapshot', () => {
  const setup = baselineSetup()
  setup.boundary.windKmh = 207
  setup.vehicle.rideHeightMm = 37.5
  const r = solveAero(setup)
  const run = captureRun(setup, r)
  const saved = makeSnapshot('  方案 A  ', run)
  assert.equal(saved.name, '方案 A')
  assert.equal(saved.sweeps.speed.find((x) => x.x === 207)!.cd, r.cd)
  assert.equal(saved.sweeps.height.find((x) => x.x === 37.5)!.clDown, r.clDown)
  setup.installed.floor = false
  run.sweeps.height[0]!.cd = -1
  run.result.parts[0]!.dragN = -1
  assert.equal(saved.payload.setup.installed.floor, true)
  assert.ok(saved.sweeps.height[0]!.cd! > 0)
  assert.ok(saved.payload.result.parts[0]!.dragN > 0)
  assert.throws(() => makeSnapshot('   ', run))
})
test('archive skips broken entries, preserves separate same-name saves and ignores unrelated keys', () => {
  const run = captureRun(baseline, result),
    a = makeSnapshot('赛道', run),
    b = makeSnapshot('赛道', run)
  const items = new Map([
    ['other', 'not ours'],
    [SNAPSHOT_PREFIX + a.id, JSON.stringify(a)],
    [SNAPSHOT_PREFIX + b.id, JSON.stringify(b)],
    [SNAPSHOT_PREFIX + 'broken', '{'],
  ])
  const storage = {
    get length() {
      return items.size
    },
    key: (i: number) => [...items.keys()][i] ?? null,
    getItem: (k: string) => items.get(k) ?? null,
  } as Storage
  const before = [...items]
  const { records, skipped } = loadArchive(storage)
  assert.equal(skipped, 1)
  assert.deepEqual(new Set(records.map((r) => r.id)), new Set([a.id, b.id]))
  assert.deepEqual([...items], before)
})

test('model selection survives snapshots and legacy runs keep the open-wheel baseline', () => {
  const gt3 = baselineSetup('bmw-m4-gt3')
  const legacy = baselineSetup()
  delete legacy.vehicle.model
  const old = makeSnapshot('旧工况', captureRun(legacy, solveAero(legacy)))
  const entry = makeSnapshot('GT3', captureRun(gt3, solveAero(gt3)))
  assert.ok('geometry' in old.payload && 'geometry' in entry.payload)
  assert.equal(old.payload.geometry.modelId, 'AL-01')
  assert.equal(entry.payload.geometry.modelId, 'BMW M4 GT3')
  assert.equal(gt3.vehicle.wheelbaseM, 2.917)
  assert.equal(gt3.installed.frontWing, false)
  assert.equal(gt3.installed.sidepods, false)
  assert.deepEqual(entry.installationDeltas?.map((p) => p.id), ['splitter', 'floor', 'diffuser', 'rearWing'])
  assert.throws(() => solveAero({ ...gt3, drsOpen: true }))
  const records = [old, entry]
  const storage = {
    length: 2,
    key: (i: number) => SNAPSHOT_PREFIX + records[i]!.id,
    getItem: (key: string) => JSON.stringify(records.find((r) => SNAPSHOT_PREFIX + r.id === key)),
  } as Storage
  assert.equal(loadArchive(storage).records.length, 2)
})
