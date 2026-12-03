import * as T from 'three'
import { KIT_IDS, type PartId, type Vehicle } from '../engine'
import { buildCar, disposeLivery, makeLivery, vehiclePose } from './car'
import { buildM4Body } from './m4Body'
import { buildM4Cockpit } from './m4Cockpit'
import { buildM4Fascia } from './m4Fascia'
import { M4 } from './m4Dimensions'
import { buildM4RunningGear } from './m4RunningGear'

function buildM4(vehicle: Vehicle) {
  const root = new T.Group()
  root.name = 'BMW M4 GT3 (2022)'
  const parts = {} as Record<PartId, T.Group>
  for (const id of ['bodyWheels' as const, ...KIT_IDS]) {
    parts[id] = new T.Group()
    parts[id].name = id
    root.add(parts[id])
  }
  const body = buildM4Body()
  body.add(buildM4Cockpit(), buildM4Fascia())
  const gear = buildM4RunningGear()
  parts.bodyWheels.add(body, ...gear.wheels, gear.brakes)
  parts.splitter.add(gear.splitter)
  parts.rearWing.add(gear.rearWing)
  parts.floor.add(gear.floor)
  parts.diffuser.add(gear.diffuser)
  for (const wheel of gear.wheels) wheel.userData.radiusM = wheel.position.y
  const pose = (p: ReturnType<typeof vehiclePose>) => {
    body.position.y = p.clearance - M4.referenceClearanceMm / 1000
    gear.pose(p.clearance * 1000, T.MathUtils.radToDeg(p.rearAngle), T.MathUtils.radToDeg(p.diffuserAngle))
  }
  pose(vehiclePose(vehicle, false))
  root.updateMatrixWorld(true)
  return { root, parts, wheels: gear.wheels, pose }
}

/** The viewport, physical surface export and standalone model use the same assembly. */
export function createVehicleModel(vehicle: Vehicle, drsOpen: boolean) {
  const livery = vehicle.model === 'bmw-m4-gt3' ? null : makeLivery()
  const car = livery ? buildCar(vehicle, drsOpen, livery) : buildM4(vehicle)
  const materials = new Set<T.Material>()
  const textures = new Set<T.Texture>()
  if (!livery) {
    car.root.traverse((obj) => {
      if (obj instanceof T.Mesh) materials.add(obj.material)
    })
    for (const material of materials) {
      for (const value of Object.values(material)) if (value instanceof T.Texture) textures.add(value)
    }
  }
  return {
    ...car,
    dispose() {
      const geometries = new Set<T.BufferGeometry>()
      car.root.traverse((obj) => {
        if (obj instanceof T.Mesh) geometries.add(obj.geometry)
      })
      for (const g of geometries) g.dispose()
      if (livery) disposeLivery(livery)
      for (const m of materials) m.dispose()
      for (const tex of textures) tex.dispose()
    },
  }
}
