import * as T from 'three'
import { createVehicleModel } from '../viewport/vehicleModel'
import { KIT_IDS, type TunnelSetup } from '../engine'
import type { WallPatch } from './types'

// Binary STL in metres. The uint16 attribute stores the index into the manifest's patch list.
export async function exportCar(setup: TunnelSetup) {
  const car = createVehicleModel(setup.vehicle, setup.drsOpen)
  try {
    const patches: WallPatch[] = []
    const surfaces: { mesh: T.Mesh; patch: number }[] = []
    let count = 0
    function collect(group: T.Object3D, patch: WallPatch, skipWheels = false) {
      const i = patches.push(patch) - 1
      function visit(obj: T.Object3D) {
        if (skipWheels && car.wheels.some((w) => w === obj)) return
        if (obj instanceof T.Mesh && !obj.userData.decal && (!obj.material.transparent || obj.userData.glazing)) {
          surfaces.push({ mesh: obj, patch: i })
          count += (obj.geometry.index ?? obj.geometry.attributes.position).count / 3
        }
        obj.children.forEach(visit)
      }
      visit(group)
    }
    collect(car.parts.bodyWheels, { name: 'bodyWheels' }, true)
    for (const [i, wheel] of car.wheels.entries()) {
      collect(wheel, {
        name: 'wheel' + i,
        wheelCenter: wheel.getWorldPosition(new T.Vector3()).toArray(),
        ...(wheel.userData.radiusM ? { wheelRadiusM: wheel.userData.radiusM } : {}),
      })
    }
    for (const id of KIT_IDS) if (setup.installed[id]) collect(car.parts[id], { name: id })
    const buffer = new ArrayBuffer(84 + count * 50),
      view = new DataView(buffer)
    view.setUint32(80, count, true)
    const vertex = new T.Vector3()
    let at = 84
    for (const { mesh, patch } of surfaces) {
      const { index, attributes } = mesh.geometry
      const n = index?.count ?? attributes.position.count
      for (let j = 0; j < n; j += 3) {
        for (let k = 0; k < 3; k++) {
          vertex
            .fromBufferAttribute(attributes.position, index ? index.getX(j + k) : j + k)
            .applyMatrix4(mesh.matrixWorld)
          const offset = at + 12 + k * 12
          view.setFloat32(offset, vertex.x, true)
          view.setFloat32(offset + 4, vertex.y, true)
          view.setFloat32(offset + 8, vertex.z, true)
        }
        view.setUint16(at + 48, patch, true)
        at += 50
      }
    }
    const digest = await crypto.subtle.digest('SHA-256', buffer)
    const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(
      '',
    )
    return { surface: new Blob([buffer], { type: 'application/octet-stream' }), sha256, patches }
  } finally {
    car.dispose()
  }
}
