import { KIT_IDS } from '../../physics/src/aeroPhysicsEngine.ts'
import { geometryConfiguration } from './cfd.ts'
import type { CaseDefinition, CloudLoads, Vec3, VerifiedGeometry } from './cfd.ts'

/** Geometry preprocessing is authoritative. Compare physical assembly state before dispatch. */
export function assertGeometryMatches(c: CaseDefinition, geometry: VerifiedGeometry): void {
  if (c.geometryId !== geometry.geometryId || c.geometrySha256 !== geometry.artifact.sha256) {
    throw new Error('GEOMETRY_MISMATCH: artifact reference')
  }
  const r = geometry.report
  if (!r.watertight || !Number.isSafeInteger(r.triangleCount) || r.triangleCount <= 0 || [r.openEdges, r.nonManifoldEdges, r.inconsistentWindingEdges,
    r.inwardShells, r.degenerateTriangles, r.selfIntersections].some(count => count !== 0)) {
    throw new Error('GEOMETRY_INVALID: surface audit failed')
  }
  const expected = geometryConfiguration(c.setup), actual = geometry.configuration
  if ((expected.shape.model ?? 'al01') !== (actual.shape.model ?? 'al01')) throw new Error('GEOMETRY_MISMATCH: vehicle model')
  const names = new Set<string>()
  const parts = new Set(geometry.patches.map(p => p.part))
  if (!parts.has('bodyWheels')) throw new Error('GEOMETRY_INVALID: missing body patch')
  for (const patch of geometry.patches) {
    if (!patch.name.trim() || names.has(patch.name)) throw new Error('GEOMETRY_INVALID: ambiguous patch names')
    names.add(patch.name)
    if (patch.wheel && (patch.part !== 'bodyWheels' || !Number.isFinite(patch.wheel.radiusM) ||
        patch.wheel.radiusM <= 0 || !patch.wheel.centerM.every(Number.isFinite) ||
        !patch.wheel.axisUnit.every(Number.isFinite) || Math.abs(Math.hypot(...patch.wheel.axisUnit) - 1) > 1e-6)) {
      throw new Error('GEOMETRY_INVALID: wheel patch')
    }
  }
  if (c.setup.boundary.rotatingWheels && !geometry.patches.some(p => p.wheel)) {
    throw new Error('GEOMETRY_MISMATCH: missing rotating wheel patch')
  }
  for (const id of KIT_IDS) {
    if (parts.has(id) !== actual.installed[id]) throw new Error('GEOMETRY_INVALID: patch map for ' + id)
    if (expected.installed[id] !== actual.installed[id]) throw new Error('GEOMETRY_MISMATCH: ' + id)
  }
  if (expected.drsOpen !== actual.drsOpen) throw new Error('GEOMETRY_MISMATCH: DRS')
  for (const key of ['wheelbaseM', 'rideHeightMm', 'floorAreaM2', 'diffuserAngleDeg', 'wheelRadiusM'] as const) {
    if (expected.shape[key] !== actual.shape[key]) throw new Error('GEOMETRY_MISMATCH: ' + key)
  }
  for (const wing of ['frontWing', 'rearWing'] as const) {
    for (const key of ['areaM2', 'spanM', 'angleDeg'] as const) {
      if (expected.shape[wing][key] !== actual.shape[wing][key]) throw new Error('GEOMETRY_MISMATCH: ' + wing)
    }
  }
  for (const i of [0, 1, 2] as const) {
    if (!Number.isFinite(r.boundsM.min[i]) || !Number.isFinite(r.boundsM.max[i]) || r.boundsM.min[i] >= r.boundsM.max[i]) {
      throw new Error('GEOMETRY_INVALID: bounds')
    }
    if (r.boundsM.min[i] < c.domain.minM[i] || r.boundsM.max[i] > c.domain.maxM[i]) {
      throw new Error('INVALID_INPUT: geometry outside tunnel domain')
    }
  }
}

/** Adapter supplies integrated pressure + viscous force on the car, in world axes and SI. */
export function projectLoads(c: CaseDefinition, forceN: Vec3, momentNm: Vec3): CloudLoads {
  if (![...forceN, ...momentNm].every(Number.isFinite)) throw new Error('Non-finite integrated load')
  const d = c.reference.dragUnit
  const dragN = d[0] * forceN[0] + d[1] * forceN[1] + d[2] * forceN[2]
  const downforceN = -forceN[1]
  const qS = c.air.dynamicPressurePa * c.reference.areaM2
  return { forceN, momentNm, downforceN, dragN, clDown: qS > 0 ? downforceN / qS : null, cd: qS > 0 ? dragN / qS : null }
}
