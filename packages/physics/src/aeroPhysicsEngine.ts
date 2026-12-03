/**
 * AeroLab's quasi-steady, incompressible engineering estimate. Pure TypeScript, SI internally.
 * Origin at the front axle on the road. +X downstream, +Y up, +Z driver's left.
 * CLdown is positive down. CD is positive along the freestream. One frontal reference area.
 */
export const MODEL_VERSION = 'generic-open-wheel/1.0.0'
export const G = 9.80665
export const KIT_IDS = ['frontWing', 'splitter', 'sidepods', 'floor', 'diffuser', 'rearWing'] as const
export type KitId = typeof KIT_IDS[number]
export type PartId = 'bodyWheels' | KitId
export type VehicleModel = 'al01' | 'bmw-m4-gt3'
const GT3_KITS: readonly KitId[] = ['splitter', 'floor', 'diffuser', 'rearWing']
export function availableKits(model?: VehicleModel): readonly KitId[] {
  return model === 'bmw-m4-gt3' ? GT3_KITS : KIT_IDS
}

export interface Wing {
  areaM2: number
  spanM: number
  angleDeg: number // positive angle increases downforce before stall
}
export interface Vehicle {
  /** Older snapshots without a model describe the original open-wheel AL-01. */
  model?: VehicleModel
  massKg: number
  frontalAreaM2: number
  wheelbaseM: number
  rideHeightMm: number
  frontWing: Wing
  rearWing: Wing
  floorAreaM2: number
  diffuserAngleDeg: number
  wheelRadiusM: number
  staticFrontFraction: number
  wheelPowerKw: number
  rollingResistance: number
  tireFriction: number // peak lateral friction at static axle load
}
export interface Boundary {
  windKmh: number
  yawDeg: number
  altitudeM: number
  temperatureC: number
  densityOverrideKgM3: number | null
  movingGround: boolean
  rotatingWheels: boolean
}
export interface TunnelSetup {
  vehicle: Vehicle
  boundary: Boundary
  installed: Record<KitId, boolean>
  drsOpen: boolean
}

export function baselineSetup(model: VehicleModel = 'al01'): TunnelSetup {
  const setup: TunnelSetup = {
    vehicle: {
      model,
      massKg: 800, frontalAreaM2: 1.50, wheelbaseM: 3.55, rideHeightMm: 40,
      frontWing: { areaM2: 0.86, spanM: 1.92, angleDeg: 13 },
      rearWing: { areaM2: 0.78, spanM: 1.22, angleDeg: 15 },
      floorAreaM2: 4.10, diffuserAngleDeg: 10, wheelRadiusM: 0.36,
      staticFrontFraction: 0.46, wheelPowerKw: 560, rollingResistance: 0.015, tireFriction: 1.55,
    },
    boundary: {
      windKmh: 200, yawDeg: 0, altitudeM: 0, temperatureC: 15,
      densityOverrideKgM3: null, movingGround: true, rotatingWheels: true,
    },
    installed: { frontWing: true, splitter: true, sidepods: true, floor: true, diffuser: true, rearWing: true },
    drsOpen: false,
  }
  if (model === 'bmw-m4-gt3') {
    // Original GT3 homologation mass and BMW wheelbase. The 2.35 m² reference
    // area is the head-on projection of the reconstructed mesh at baseline trim.
    // Wing/floor areas, wheel power and the aero coefficients are estimates.
    Object.assign(setup.vehicle, {
      massKg: 1265, frontalAreaM2: 2.35, wheelbaseM: 2.917, rideHeightMm: 50,
      rearWing: { areaM2: 0.56, spanM: 1.82, angleDeg: 5 },
      floorAreaM2: 4.6, diffuserAngleDeg: 9, wheelRadiusM: 0.34,
      staticFrontFraction: 0.5, wheelPowerKw: 375, tireFriction: 1.5,
    })
    setup.installed.frontWing = false
    setup.installed.sidepods = false
  }
  return setup
}

function inRange(name: string, value: number, min: number, max: number) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${name} must be finite and in [${min}, ${max}]`)
  }
}
function booleanInput(name: string, value: boolean) {
  if (typeof value !== 'boolean') throw new TypeError(`${name} must be boolean`)
}
export function validateSetup({ vehicle: v, boundary: b, installed, drsOpen }: TunnelSetup) {
  if (v.model !== undefined && v.model !== 'al01' && v.model !== 'bmw-m4-gt3') throw new RangeError('Unknown vehicle model')
  if (v.model === 'bmw-m4-gt3' && (installed.frontWing || installed.sidepods || drsOpen)) {
    throw new RangeError('The M4 GT3 has no front wing, open-wheel sidepods or DRS')
  }
  inRange('massKg', v.massKg, 100, 5000)
  inRange('frontalAreaM2', v.frontalAreaM2, 0.2, 6)
  inRange('wheelbaseM', v.wheelbaseM, 1, 6)
  inRange('rideHeightMm', v.rideHeightMm, 1, 300)
  for (const name of ['frontWing', 'rearWing'] as const) {
    inRange(name + '.areaM2', v[name].areaM2, 0.05, 3)
    inRange(name + '.spanM', v[name].spanM, 0.4, 3.5)
    inRange(name + '.angleDeg', v[name].angleDeg, -15, 40)
  }
  inRange('floorAreaM2', v.floorAreaM2, 0.2, 10)
  inRange('diffuserAngleDeg', v.diffuserAngleDeg, 0, 30)
  inRange('wheelRadiusM', v.wheelRadiusM, 0.15, 0.65)
  inRange('staticFrontFraction', v.staticFrontFraction, 0.25, 0.75)
  inRange('wheelPowerKw', v.wheelPowerKw, 0, 2000)
  inRange('rollingResistance', v.rollingResistance, 0, 0.10)
  inRange('tireFriction', v.tireFriction, 0.1, 3)
  inRange('windKmh', b.windKmh, 0, 400)
  inRange('yawDeg', b.yawDeg, -15, 15)
  inRange('altitudeM', b.altitudeM, -500, 11000)
  inRange('temperatureC', b.temperatureC, -65, 65)
  if (b.densityOverrideKgM3 !== null) inRange('densityOverrideKgM3', b.densityOverrideKgM3, 0.15, 2)
  for (const id of KIT_IDS) booleanInput(id, installed[id])
  booleanInput('movingGround', b.movingGround)
  booleanInput('rotatingWheels', b.rotatingWheels)
  booleanInput('drsOpen', drsOpen)
}

const rad = (deg: number) => deg * Math.PI / 180
function smoothstep(start: number, end: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - start) / (end - start)))
  return t * t * (3 - 2 * t)
}
export interface AirState {
  temperatureK: number
  absolutePressurePa: number
  densityKgM3: number
  viscosityPaS: number
  speedMS: number
  dynamicPressurePa: number
  reynoldsWheelbase: number
  mach: number
  inletVelocityMS: readonly [number, number, number]
  beltSpeedMS: number
  wheelSpeedRadS: number // magnitude; rotation vector is +Z for road velocity +X at the contact patch
}
function airState(v: Vehicle, b: Boundary): AirState {
  const temperatureK = b.temperatureC + 273.15
  const gasR = 287.05287
  const isaPressure = 101325 * (1 - 0.0065 * b.altitudeM / 288.15) ** (G / (gasR * 0.0065))
  const densityKgM3 = b.densityOverrideKgM3 ?? isaPressure / (gasR * temperatureK)
  const speedMS = b.windKmh / 3.6
  const axialMS = speedMS * Math.cos(rad(b.yawDeg))
  const viscosityPaS = 1.716e-5 * (temperatureK / 273.15) ** 1.5 * (273.15 + 110.4) / (temperatureK + 110.4)
  return {
    temperatureK, absolutePressurePa: densityKgM3 * gasR * temperatureK, densityKgM3,
    viscosityPaS, speedMS, dynamicPressurePa: 0.5 * densityKgM3 * speedMS ** 2,
    reynoldsWheelbase: densityKgM3 * speedMS * v.wheelbaseM / viscosityPaS,
    mach: speedMS / Math.sqrt(1.4 * gasR * temperatureK),
    inletVelocityMS: [axialMS, 0, speedMS * Math.sin(rad(b.yawDeg))],
    beltSpeedMS: b.movingGround ? axialMS : 0,
    wheelSpeedRadS: b.rotatingWheels ? axialMS / v.wheelRadiusM : 0,
  }
}
/** Resolve the same air and wall kinematics used by the local force model and cloud export. */
export function resolveAir(s: TunnelSetup): AirState {
  validateSetup(s)
  return airState(s.vehicle, s.boundary)
}
function skinFriction(re: number): number {
  if (re === 0) return 0
  const r = Math.max(1, re)
  const blend = smoothstep(3e5, 1e6, r)
  return (1 - blend) * 1.328 / Math.sqrt(r) + blend * 0.074 / r ** 0.2
}

export interface FloorState {
  criticalHeightMm: number
  attachedFraction: number // 0 = choked/separated, 1 = attached
  throatSpeedRatio: number
  meanCp: number // area-averaged, relative to ambient upper-surface pressure
  status: 'removed' | 'no-flow' | 'attached' | 'transition' | 'stalled'
}
function floorMap(s: TunnelSetup, air: AirState): FloorState {
  const { vehicle: v, installed: k, boundary: b } = s
  // Surrogate for a moving-belt test article. Each constant below is an uncalibrated prior.
  const fixedGroundPenalty = b.movingGround ? 0 : 4
  const criticalHeightMm = 20 + fixedGroundPenalty + (k.diffuser ? 0.42 * v.diffuserAngleDeg : 0)
  const attachedFraction = smoothstep(0.78 * criticalHeightMm, 1.23 * criticalHeightMm, v.rideHeightMm)
  const diffuserRecovery = k.diffuser
    ? 1 + 0.22 * Math.sin(rad(v.diffuserAngleDeg)) / Math.sin(rad(12)) * (1 - smoothstep(13, 23, v.diffuserAngleDeg))
    : 0.84
  const feed = (k.splitter ? 1 : 0.90) * (v.model === 'bmw-m4-gt3' ? 1 : (k.sidepods ? 1 : 0.92) * (k.frontWing ? 1 : 0.96))
  const sealing = Math.cos(rad(b.yawDeg)) ** 5 * (b.movingGround ? 1 : 0.82)
  const contraction = 0.56 / (0.48 + (v.rideHeightMm / 45) ** 0.86)
  const chokedFeed = 0.08 * Math.min(1, v.rideHeightMm / criticalHeightMm)
  const throatSpeedRatio = k.floor
    ? 1 + contraction * (chokedFeed + (1 - chokedFeed) * attachedFraction) * diffuserRecovery * sealing * feed
    : 1
  return {
    criticalHeightMm, attachedFraction: k.floor ? attachedFraction : 0, throatSpeedRatio,
    meanCp: 0.54 * (1 - throatSpeedRatio ** 2),
    status: !k.floor ? 'removed' : air.speedMS === 0 ? 'no-flow' :
      attachedFraction < 0.2 ? 'stalled' : attachedFraction < 0.95 ? 'transition' : 'attached',
  }
}

interface Polar { clDown: number; cd: number }
function wingPolar(wing: Wing, camberDeg: number, stallDeg: number, drs: boolean): Polar {
  const oswald = 0.82
  const aspectRatio = wing.spanM ** 2 / wing.areaM2
  const slope = 2 * Math.PI / (1 + 2 / (oswald * aspectRatio))
  const angle = (wing.angleDeg + camberDeg) * (drs ? 0.45 : 1)
  const separation = smoothstep(stallDeg, stallDeg + 9, Math.abs(angle))
  const attached = slope * rad(Math.min(Math.abs(angle), stallDeg)) * Math.sign(angle)
  const clDown = attached * (1 - 0.55 * separation)
  const profile = drs ? 0.027 : 0.045
  return { clDown, cd: profile + clDown ** 2 / (Math.PI * oswald * aspectRatio) + 0.29 * separation }
}

export interface PartLoad extends Polar {
  id: PartId
  installed: boolean
  centerXM: number
  downforceN: number
  dragN: number
  frontAxleN: number
  rearAxleN: number
  efficiency: number | null
  sharePercent: number | null
}
interface LoadState extends Polar {
  air: AirState
  floor: FloorState
  parts: PartLoad[]
  downforceN: number
  dragN: number
  frontAxleN: number
  rearAxleN: number
}

function loads(s: TunnelSetup): LoadState {
  const { vehicle: v, boundary: b, installed: k } = s
  const air = airState(v, b)
  const floor = floorMap(s, air)
  const qS = air.dynamicPressurePa * v.frontalAreaM2
  const axialFactor = Math.cos(rad(b.yawDeg)) ** 2
  const yawLoss = 1 - axialFactor
  const L = v.wheelbaseM
  const parts: PartLoad[] = []
  // Inputs are coefficient * local surface area (m²). Convert exactly once to the common Sref.
  function add(id: PartId, x: number, liftArea: number, dragArea: number) {
    const installed = id === 'bodyWheels' || k[id]
    const clDown = installed ? liftArea / v.frontalAreaM2 : 0
    const cd = installed ? dragArea / v.frontalAreaM2 : 0
    const downforceN = qS * clDown
    const rearAxleN = downforceN * x / L
    parts.push({
      id, installed, centerXM: x, clDown, cd, downforceN, dragN: qS * cd,
      rearAxleN, frontAxleN: downforceN - rearAxleN, efficiency: cd > 0 ? clDown / cd : null,
      sharePercent: null,
    })
  }
  const gt3 = v.model === 'bmw-m4-gt3'
  // Closed wheel housings shelter the tyres. This surrogate is not a BMW aero map.
  const wheelDrag = gt3 ? (b.rotatingWheels ? 0.082 : 0.098) :
    (b.rotatingWheels ? 0.225 : 0.254) * (k.frontWing ? 0.94 : 1) * (k.sidepods ? 0.97 : 1)
  const frictionArea = skinFriction(air.reynoldsWheelbase) * (2.4 * L + 1.2)
  add('bodyWheels', 0.49 * L, -0.035 * v.frontalAreaM2 * axialFactor,
    (0.245 + wheelDrag + 0.42 * yawLoss) * v.frontalAreaM2 + frictionArea)

  const fw = wingPolar(v.frontWing, 5, 21, false)
  const wingGround = 1 + 0.14 * Math.exp(-v.rideHeightMm / 80)
  add('frontWing', -0.55, fw.clDown * v.frontWing.areaM2 * axialFactor * wingGround,
    fw.cd * v.frontWing.areaM2 * (1 + yawLoss))
  add('splitter', gt3 ? -0.78 : -0.27, (gt3 ? 0.39 : 0.26) * wingGround * axialFactor * (k.frontWing ? 1.08 : 1), 0.047 + 0.04 * yawLoss)
  add('sidepods', 0.48 * L, 0.14 * axialFactor * (b.rotatingWheels ? 1.04 : 0.96), 0.12 + 0.26 * yawLoss)

  add('floor', 0.47 * L, -floor.meanCp * v.floorAreaM2,
    v.floorAreaM2 * (0.012 + 0.022 * (1 - floor.attachedFraction) + 0.015 * Math.abs(floor.meanCp)))
  const recovery = Math.sin(rad(v.diffuserAngleDeg)) * (1 - 0.75 * smoothstep(13, 24, v.diffuserAngleDeg))
  const diffuserFeed = k.floor ? floor.throatSpeedRatio ** 2 * (0.12 + 0.88 * floor.attachedFraction) : 0.28
  add('diffuser', 0.91 * L, 1.35 * recovery * diffuserFeed * axialFactor,
    0.035 + 0.25 * recovery ** 2 + 0.055 * smoothstep(13, 24, v.diffuserAngleDeg))
  const rw = wingPolar(v.rearWing, 7, 25, s.drsOpen)
  const rearInflow = (k.diffuser ? 1 + 0.055 * diffuserFeed : 0.95) * (gt3 || k.sidepods ? 1 : 0.94)
  add('rearWing', L + (gt3 ? 0.89 : 0.29), rw.clDown * v.rearWing.areaM2 * rearInflow * axialFactor,
    rw.cd * v.rearWing.areaM2 * rearInflow * (1 + yawLoss))

  let clDown = 0, cd = 0, downforceN = 0, dragN = 0, frontAxleN = 0, rearAxleN = 0
  for (const p of parts) {
    clDown += p.clDown
    cd += p.cd
    downforceN += p.downforceN
    dragN += p.dragN
    frontAxleN += p.frontAxleN
    rearAxleN += p.rearAxleN
  }
  for (const p of parts) p.sharePercent = Math.abs(downforceN) > 1e-9 ? 100 * p.downforceN / downforceN : null
  return { air, floor, parts, clDown, cd, downforceN, dragN, frontAxleN, rearAxleN }
}

export interface TopSpeed {
  speedKmh: number
  rangeLimited: boolean // true = at least 400 km/h under these assumptions
}
function topSpeed(s: TunnelSetup): TopSpeed {
  const v = s.vehicle
  const availableW = v.wheelPowerKw * 1000
  if (availableW === 0) return { speedKmh: 0, rangeLimited: false }
  // Re-evaluate Re-dependent drag and rolling load at each trial speed in still ambient air.
  const trial: TunnelSetup = { ...s, boundary: { ...s.boundary, yawDeg: 0 } }
  function requiredW(kmh: number) {
    trial.boundary.windKmh = kmh
    const { dragN, downforceN } = loads(trial)
    return kmh / 3.6 * (dragN + v.rollingResistance * Math.max(0, v.massKg * G + downforceN))
  }
  if (requiredW(400) <= availableW) return { speedKmh: 400, rangeLimited: true }
  let lo = 0, hi = 400
  for (let i = 0; i < 27; i++) {
    const mid = (lo + hi) * 0.5
    if (requiredW(mid) > availableW) hi = mid
    else lo = mid
  }
  return { speedKmh: (lo + hi) * 0.5, rangeLimited: false }
}
function corneringG(v: Vehicle, l: LoadState) {
  // Constant-speed bicycle model. Required front/rear lateral forces follow static mass shares.
  function axleLimit(staticShare: number, extraN: number) {
    const staticN = staticShare * v.massKg * G
    const relativeLoad = Math.max(0, 1 + extraN / staticN)
    return v.tireFriction * relativeLoad ** 0.90
  }
  return Math.min(axleLimit(v.staticFrontFraction, l.frontAxleN), axleLimit(1 - v.staticFrontFraction, l.rearAxleN))
}
export interface AeroResult extends LoadState {
  modelVersion: typeof MODEL_VERSION | 'generic-gt3/1.0.0'
  source: 'local-estimate'
  downforceKgf: number
  liftDragRatio: number | null
  frontPercent: number | null
  rearPercent: number | null
  centerOfPressureXM: number | null
  topSpeed: TopSpeed
  maxLateralG: number
  warnings: string[]
}
/** A steady load sample for geometry sweeps, without a separate terminal-speed solve. */
export function solveAeroLoads(s: TunnelSetup) {
  validateSetup(s)
  const l = loads(s)
  const frontPercent = l.downforceN > 1e-9 ? 100 * l.frontAxleN / l.downforceN : null
  return {
    ...l, frontPercent, rearPercent: frontPercent === null ? null : 100 - frontPercent,
    liftDragRatio: l.dragN > 0 ? l.downforceN / l.dragN : null,
  }
}
export function solveAero(s: TunnelSetup): AeroResult {
  const l = solveAeroLoads(s)
  const { frontPercent } = l
  const warnings: string[] = []
  if (l.air.mach >= 0.30) warnings.push('mach-above-incompressible-range')
  if (l.floor.status === 'stalled' || l.floor.status === 'transition') warnings.push('floor-separation')
  if (s.drsOpen && !s.installed.rearWing) warnings.push('drs-without-rear-wing')
  if (l.air.speedMS > 0 && l.downforceN <= 0) warnings.push('net-lift')
  if (frontPercent !== null && (frontPercent < 0 || frontPercent > 100)) warnings.push('pressure-center-outside-wheelbase')
  return {
    ...l, source: 'local-estimate', modelVersion: s.vehicle.model === 'bmw-m4-gt3' ? 'generic-gt3/1.0.0' : MODEL_VERSION, downforceKgf: l.downforceN / G,
    centerOfPressureXM: frontPercent === null ? null : s.vehicle.wheelbaseM * (1 - frontPercent / 100),
    topSpeed: topSpeed(s), maxLateralG: corneringG(s.vehicle, l), warnings,
  }
}

export interface InstallationDelta {
  id: KitId
  deltaDownforceN: number
  deltaDragN: number
  marginalLiftDragRatio: number | null // marginal ΔFL/ΔFD
}
/** Compare present vs absent at identical conditions, holding all OTHER kits fixed. */
export function installationDeltas(s: TunnelSetup): InstallationDelta[] {
  validateSetup(s)
  const current = loads(s)
  return availableKits(s.vehicle.model).map(id => {
    const other = loads({ ...s, installed: { ...s.installed, [id]: !s.installed[id] } })
    const sign = s.installed[id] ? 1 : -1
    const deltaDownforceN = sign * (current.downforceN - other.downforceN)
    const deltaDragN = sign * (current.dragN - other.dragN)
    return { id, deltaDownforceN, deltaDragN, marginalLiftDragRatio: Math.abs(deltaDragN) > 1e-9 ? deltaDownforceN / deltaDragN : null }
  })
}

export interface HeaveState { heightMm: number; velocityMS: number; delayedLoadN: number }
export interface HeaveParameters { stiffnessNPerM: number; dampingNsPerM: number; aeroLagS: number; effectiveMassKg: number }
/**
 * Optional one-degree-of-freedom heave experiment. setup.rideHeightMm is the zero-aero
 * static trim; gravity is already balanced by spring preload. A positive velocity raises the car.
 */
export function stepHeave(s: TunnelSetup, state: HeaveState, dtS: number, p: HeaveParameters): HeaveState {
  validateSetup(s)
  inRange('dtS', dtS, 0, 0.25)
  inRange('heightMm', state.heightMm, 1, 300)
  inRange('velocityMS', state.velocityMS, -100, 100)
  if (!Number.isFinite(state.delayedLoadN)) throw new RangeError('delayedLoadN must be finite')
  inRange('stiffnessNPerM', p.stiffnessNPerM, 1e4, 5e6)
  inRange('dampingNsPerM', p.dampingNsPerM, 0, 2e5)
  inRange('aeroLagS', p.aeroLagS, 0.001, 1)
  inRange('effectiveMassKg', p.effectiveMassKg, 100, 5000)
  if (dtS === 0) return { ...state }
  const n = Math.ceil(dtS / 0.0005), dt = dtS / n
  let h = state.heightMm / 1000, velocity = state.velocityMS, force = state.delayedLoadN
  const trial = { ...s, vehicle: { ...s.vehicle } }
  for (let i = 0; i < n; i++) {
    trial.vehicle.rideHeightMm = h * 1000
    const target = loads(trial).downforceN
    force += (target - force) * -Math.expm1(-dt / p.aeroLagS)
    const springN = p.stiffnessNPerM * (s.vehicle.rideHeightMm / 1000 - h)
    velocity += dt * (springN - p.dampingNsPerM * velocity - force) / p.effectiveMassKg
    h += velocity * dt
    if (h <= 0.001) { h = 0.001; velocity = Math.max(0, velocity) }
    if (h >= 0.300) { h = 0.300; velocity = Math.min(0, velocity) }
  }
  return { heightMm: h * 1000, velocityMS: velocity, delayedLoadN: force }
}
