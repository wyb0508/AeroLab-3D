import assert from 'node:assert/strict'
import test from 'node:test'
import {
  baselineSetup, G, installationDeltas, KIT_IDS, solveAero, stepHeave, validateSetup,
} from '../src/aeroPhysicsEngine.ts'
import type { PartId } from '../src/aeroPhysicsEngine.ts'
function close(actual: number, expected: number, rel = 1e-10) {
  assert.ok(Math.abs(actual - expected) <= rel * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`)
}
const base = baselineSetup()
const atHeight = (h: number) => solveAero({ ...base, vehicle: { ...base.vehicle, rideHeightMm: h } })
const atWind = (v: number) => solveAero({ ...base, boundary: { ...base.boundary, windKmh: v } })

test('sea level atmosphere, viscosity, dynamic pressure, Re and ideal gas law', () => {
  const { air } = solveAero(base)
  close(air.densityKgM3, 1.225, 1e-6)
  close(air.viscosityPaS, 1.7893e-5, 1e-9)
  close(air.dynamicPressurePa, air.densityKgM3 * (200 / 3.6) ** 2 / 2)
  close(air.absolutePressurePa, 101325)
  close(air.reynoldsWheelbase, air.densityKgM3 * air.speedMS * base.vehicle.wheelbaseM / air.viscosityPaS)
})
test('altitude, temperature and density override', () => {
  const s = baselineSetup(), a = solveAero(s)
  s.boundary.altitudeM = 2000
  assert.ok(solveAero(s).downforceN < a.downforceN)
  s.boundary.temperatureC = 35
  assert.ok(solveAero(s).air.viscosityPaS > a.air.viscosityPaS)
  s.boundary.densityOverrideKgM3 = 0.98
  const r = solveAero(s)
  close(r.air.densityKgM3, 0.98)
  close(r.air.absolutePressurePa, 0.98 * 287.05287 * 308.15)
  close(r.downforceN / a.downforceN, 0.98 / a.air.densityKgM3)
})
test('square law for downforce, drag uses its own Re-dependent CD', () => {
  const a = atWind(100), b = atWind(200), area = base.vehicle.frontalAreaM2
  close(b.downforceN, 4 * a.downforceN)
  close(b.downforceN, b.air.dynamicPressurePa * area * b.clDown)
  close(b.dragN, b.air.dynamicPressurePa * area * b.cd)
  close(b.dragN / a.dragN, 4 * b.cd / a.cd)
  assert.ok(b.cd < a.cd)
  close(b.downforceKgf, b.downforceN / G)
})
test('zero wind has zero aerodynamic forces and undefined force ratios', () => {
  const r = atWind(0)
  assert.equal(r.downforceN, 0)
  assert.equal(r.dragN, 0)
  assert.equal(r.liftDragRatio, null)
  assert.equal(r.frontPercent, null)
  assert.equal(r.centerOfPressureXM, null)
  assert.equal(r.floor.status, 'no-flow')
  close(r.maxLateralG, base.vehicle.tireFriction)
  assert.ok(r.parts.every(p => p.sharePercent === null))
})
test('ground effect grows, reaches a peak, then collapses below the critical range', () => {
  const high = atHeight(90), attached = atHeight(40), peak = atHeight(29), stalled = atHeight(16)
  assert.ok(peak.downforceN > attached.downforceN && attached.downforceN > high.downforceN)
  assert.equal(peak.floor.status, 'attached')
  assert.equal(stalled.floor.status, 'stalled')
  assert.ok(stalled.downforceN < 0.6 * peak.downforceN)
  close(peak.floor.meanCp, 0.54 * (1 - peak.floor.throatSpeedRatio ** 2))
  for (const factor of [0.78, 1, 1.23]) {
    const h = attached.floor.criticalHeightMm * factor
    assert.ok(Math.abs(atHeight(h - 1e-5).downforceN - atHeight(h + 1e-5).downforceN) < 0.1)
  }
})
test('floor and wheel boundary conditions independently affect wall kinematics and loads', () => {
  const s = baselineSetup(), a = solveAero(s)
  s.boundary.movingGround = false
  const fixed = solveAero(s)
  assert.ok(fixed.downforceN < a.downforceN)
  assert.equal(fixed.air.beltSpeedMS, 0)
  assert.ok(fixed.air.wheelSpeedRadS > 0)
  s.boundary.rotatingWheels = false
  const stopped = solveAero(s)
  assert.ok(stopped.dragN > fixed.dragN)
  assert.equal(stopped.air.wheelSpeedRadS, 0)
})
test('yaw symmetry and wheel rolling velocity', () => {
  const s = baselineSetup()
  s.boundary.yawDeg = 15
  const left = solveAero(s)
  s.boundary.yawDeg = -15
  const right = solveAero(s)
  close(left.downforceN, right.downforceN)
  close(left.dragN, right.dragN)
  close(left.air.inletVelocityMS[2], -right.air.inletVelocityMS[2])
  close(left.air.wheelSpeedRadS * s.vehicle.wheelRadiusM, left.air.beltSpeedMS)
  assert.ok(left.downforceN < solveAero(base).downforceN)
})
test('DRS reduces rear load and drag, moves balance forward and raises top speed', () => {
  const s = baselineSetup(), a = solveAero(s)
  s.drsOpen = true
  const b = solveAero(s)
  assert.ok(b.downforceN < a.downforceN && b.dragN < a.dragN)
  assert.ok(b.frontPercent! > a.frontPercent! && b.topSpeed.speedKmh > a.topSpeed.speedKmh)
  s.installed.rearWing = false
  const removed = solveAero(s)
  assert.ok(removed.warnings.includes('drs-without-rear-wing'))
  s.drsOpen = false
  close(removed.downforceN, solveAero(s).downforceN)
})
test('wing angle changes lift, induced drag and separated polar', () => {
  const s = baselineSetup()
  function wing(aoa: number) {
    s.vehicle.frontWing.angleDeg = aoa
    return solveAero(s).parts.find(p => p.id === 'frontWing')!
  }
  const low = wing(4), attached = wing(15), stalled = wing(35)
  assert.ok(attached.downforceN > low.downforceN && attached.dragN > low.dragN)
  assert.ok(stalled.downforceN < attached.downforceN)
  assert.ok(wing(-14).downforceN < 0)
})
test('diffuser angle changes recovery; an over-expanded diffuser loses floor suction', () => {
  const s = baselineSetup()
  function cp(deg: number) { s.vehicle.diffuserAngleDeg = deg; return solveAero(s).floor.meanCp }
  assert.ok(cp(12) < cp(4))
  assert.ok(cp(28) > cp(12))
})
test('all 64 assemblies conserve force, first moment, component shares and axle loads', () => {
  for (let mask = 0; mask < 64; mask++) {
    const s = baselineSetup()
    KIT_IDS.forEach((id, i) => { s.installed[id] = Boolean(mask & (1 << i)) })
    const r = solveAero(s)
    close(r.downforceN, r.parts.reduce((a, p) => a + p.downforceN, 0))
    close(r.dragN, r.parts.reduce((a, p) => a + p.dragN, 0))
    close(r.rearAxleN * s.vehicle.wheelbaseM, r.parts.reduce((a, p) => a + p.centerXM * p.downforceN, 0))
    close(r.frontAxleN + r.rearAxleN, r.downforceN)
    close(r.parts.reduce((a, p) => a + p.sharePercent!, 0), 100)
    for (const p of r.parts.filter(p => !p.installed)) {
      assert.equal(p.downforceN, 0)
      assert.equal(p.dragN, 0)
    }
  }
})
test('removal delta captures interference on other parts, also when starting uninstalled', () => {
  const s = baselineSetup(), a = solveAero(s), deltas = installationDeltas(s)
  function load(r: typeof a, id: PartId) { return r.parts.find(p => p.id === id)!.downforceN }
  s.installed.splitter = false
  const b = solveAero(s), d = deltas.find(p => p.id === 'splitter')!
  close(d.deltaDownforceN, a.downforceN - b.downforceN)
  close(d.deltaDragN, a.dragN - b.dragN)
  assert.ok(d.deltaDownforceN > load(a, 'splitter'))
  assert.ok(load(a, 'floor') > load(b, 'floor'))
  assert.deepEqual(d, installationDeltas(s).find(p => p.id === 'splitter'))
})
test('top speed solves wheel power balance and flags upper range saturation', () => {
  const s = baselineSetup()
  const terminal = solveAero(s).topSpeed
  assert.equal(terminal.rangeLimited, false)
  const r = atWind(terminal.speedKmh)
  close((r.dragN + s.vehicle.rollingResistance * (s.vehicle.massKg * G + r.downforceN)) * r.air.speedMS,
    1000 * s.vehicle.wheelPowerKw, 1e-7)
  s.vehicle.wheelPowerKw = 2000
  assert.deepEqual(solveAero(s).topSpeed, { speedKmh: 400, rangeLimited: true })
  s.vehicle.wheelPowerKw = 0
  assert.equal(solveAero(s).topSpeed.speedKmh, 0)
})
test('mass changes lateral acceleration, independently of steady aerodynamic loads', () => {
  const s = baselineSetup(), a = solveAero(s)
  s.vehicle.massKg = 1000
  const b = solveAero(s)
  assert.ok(b.maxLateralG < a.maxLateralG)
  close(a.downforceN, b.downforceN)
})
test('heave integrates a lagged aero load and is consistent under time subdivision', () => {
  const s = baselineSetup(), state = { heightMm: 40, velocityMS: 0, delayedLoadN: 0 }
  const p = { effectiveMassKg: 680, stiffnessNPerM: 530000, dampingNsPerM: 7500, aeroLagS: 0.045 }
  const single = stepHeave(s, state, 0.1, p)
  const half = stepHeave(s, stepHeave(s, state, 0.05, p), 0.05, p)
  assert.ok(single.heightMm < state.heightMm && single.delayedLoadN > 0)
  close(single.heightMm, half.heightMm)
  assert.deepEqual(stepHeave(s, state, 0, p), state)
  s.boundary.windKmh = 0
  assert.deepEqual(stepHeave(s, state, 0.1, p), state)
})
test('input ownership, numeric boundaries and high Mach advisory', () => {
  const s = baselineSetup()
  const saved = structuredClone(s)
  solveAero(s)
  installationDeltas(s)
  assert.deepEqual(s, saved)
  assert.ok(atWind(400).warnings.includes('mach-above-incompressible-range'))
  for (const x of [-1, 401, NaN, Infinity]) {
    s.boundary.windKmh = x
    assert.throws(() => validateSetup(s), RangeError)
  }
  s.boundary.windKmh = 10
  s.vehicle.massKg = 0
  assert.throws(() => solveAero(s), RangeError)
  assert.equal(baselineSetup().vehicle.massKg, 800)
})
