import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Vector3, type Object3D } from 'three'
import { createServer } from 'vite'
import { baselineSetup } from '../../../packages/physics/src/aeroPhysicsEngine.ts'

test('original M4 GT3 preserves hard points, aero extremities and grounded wheels through heave', async () => {
  const server = await createServer({
    configFile: false, logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  try {
    const { createVehicleModel } = await server.ssrLoadModule('/apps/web/src/viewport/vehicleModel.ts')
    const { vehiclePose } = await server.ssrLoadModule('/apps/web/src/viewport/car.ts')
    const { vehicle } = baselineSetup('bmw-m4-gt3')
    const car = createVehicleModel(vehicle, false)
    try {
      const box = (node: Object3D) => new Box3().setFromObject(node, true)
      const close = (actual: number, expected: number) =>
        assert.ok(Math.abs(actual - expected) < 0.001, `${actual} differs from ${expected} m`)
      const envelope = box(car.root)
      const size = envelope.getSize(new Vector3())
      close(size.x, 5.020)
      close(size.y, 1.308)
      close(size.z, 2.040)
      close(box(car.parts.splitter).min.x, envelope.min.x)
      close(box(car.parts.rearWing).max.x, envelope.max.x)

      const { exportCar } = await server.ssrLoadModule('/apps/web/src/cfd/exportCar.ts')
      const { surface, patches } = await exportCar(baselineSetup('bmw-m4-gt3'))
      assert.deepEqual(patches.map((patch: { name: string }) => patch.name),
        ['bodyWheels', 'wheel0', 'wheel1', 'wheel2', 'wheel3', 'splitter', 'floor', 'diffuser', 'rearWing'])
      const stl = new DataView(await surface.arrayBuffer())
      const triangles = stl.getUint32(80, true)
      assert.equal(stl.byteLength, 84 + triangles * 50)
      // The windshield, pillars and roof share a translucent material. The roof
      // must remain present in the shell that is actually submitted to the solver.
      let topOfBody = 0
      for (let offset = 84; offset < stl.byteLength; offset += 50) {
        if (stl.getUint16(offset + 48, true) === 0) {
          for (const vertexY of [16, 28, 40]) {
            topOfBody = Math.max(topOfBody, stl.getFloat32(offset + vertexY, true))
          }
        }
      }
      close(topOfBody, 1.308)

      const centres = car.wheels.map((w: Object3D) => w.getWorldPosition(new Vector3()))
        .sort((a: Vector3, b: Vector3) => a.x - b.x || a.z - b.z)
      assert.equal(centres.length, 4)
      close(centres[2].x - centres[0].x, 2.917)
      close(centres[1].z - centres[0].z, 1.705)
      close(centres[3].z - centres[2].z, 1.698)
      for (const wheel of car.wheels) {
        const bounds = box(wheel)
        close(bounds.min.y, 0)
        close(bounds.max.y, wheel.position.x === 0 ? 0.680 : 0.710)
      }

      const tip = box(car.parts.splitter).min.y
      const originalWing = box(car.parts.rearWing)
      vehicle.rearWing.angleDeg += 10
      car.pose(vehiclePose(vehicle, false))
      car.root.updateMatrixWorld(true)
      assert.ok(Math.abs(box(car.parts.rearWing).max.x - originalWing.max.x) > 0.001)
      vehicle.rideHeightMm += 20
      car.pose(vehiclePose(vehicle, false))
      car.root.updateMatrixWorld(true)
      close(box(car.parts.splitter).min.y, tip + 0.020)
      for (const wheel of car.wheels) close(box(wheel).min.y, 0)
    } finally {
      car.dispose()
    }
  } finally {
    await server.close()
  }
})
