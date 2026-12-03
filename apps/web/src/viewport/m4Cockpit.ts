import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { m4BodySurface } from './m4Body.ts'

type Position = [number, number, number]

/** Upper cabin visible through the polycarbonate windows of the 2022 M4 GT3.
 * Cage, seat and instruments are visual details inside the closed CFD shell.
 */
export function buildM4Cockpit(): T.Group {
  const group = new T.Group()
  group.name = 'BMW M4 GT3 cockpit'
  const enamel = new T.MeshStandardMaterial({ name: 'Cage enamel', color: '#c4c9cb', roughness: 0.36, metalness: 0.28 })
  const composite = new T.MeshStandardMaterial({ name: 'Dashboard composite', color: '#171c21', roughness: 0.64 })
  const fabric = new T.MeshStandardMaterial({ name: 'Seat padding', color: '#23282e', roughness: 0.96 })
  const webbing = new T.MeshStandardMaterial({ name: 'Safety harness', color: '#444b4d', roughness: 0.94 })
  const display = new T.MeshStandardMaterial({ name: 'Display glass', color: '#293940', roughness: 0.27 })
  const silver = new T.MeshStandardMaterial({ name: 'Wheel hardware', color: '#68757b', metalness: 0.55, roughness: 0.4 })
  const buckets = new Map<T.Material, T.BufferGeometry[]>()

  function add(material: T.Material, geometry: T.BufferGeometry) {
    const pieces = buckets.get(material) ?? []
    pieces.push(geometry)
    buckets.set(material, pieces)
  }

  function tube(material: T.Material, points: Position[], radius: number) {
    const curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)))
    add(material, new T.TubeGeometry(curve, points.length * 4, radius, 8, false))
  }

  function pad(material: T.Material, center: Position, radius: Position) {
    const g = new T.SphereGeometry(1, 18, 12)
    add(material, g.scale(...radius).translate(...center))
  }

  // The cabin sill follows the curved deck so no white exterior surface is visible inside.
  const sill: number[] = []
  const widthShape = new T.SplineCurve([
    new T.Vector2(0.76, 0.65), new T.Vector2(0.96, 0.764),
    new T.Vector2(1.65, 0.781), new T.Vector2(2.38, 0.778),
    new T.Vector2(3.14, 0.739), new T.Vector2(3.34, 0.644),
  ])
  const rows = widthShape.getPoints(38).map(({ x, y: halfWidth }) => {
    const width = m4BodySurface.deck(x, 1)[2]
    return Array.from({ length: 21 }, (_, i): Position => {
      const f = ((i - 10) / 10) * (halfWidth - .010) / width
      const [px, py, pz] = m4BodySurface.deck(x, f)
      return [px, py + 0.006, pz]
    })
  })
  for (let i = 1; i < rows.length; i++) {
    const previous = rows[i - 1]!, next = rows[i]!
    for (let j = 1; j < next.length; j++) {
      sill.push(...previous[j - 1]!, ...previous[j]!, ...next[j]!,
        ...previous[j - 1]!, ...next[j]!, ...next[j - 1]!)
    }
  }
  const lining = new T.BufferGeometry()
  lining.setAttribute('position', new T.Float32BufferAttribute(sill, 3))
  lining.computeVertexNormals()
  add(composite, lining)

  // Bent A-posts feed into the roof rails; the main hoop and crossed stays sit behind the seat.
  for (const side of [-1, 1]) {
    const z = (v: number) => side * v
    tube(enamel, [[1.00, .817, z(.684)], [1.10, .908, z(.616)], [1.45, 1.126, z(.555)],
      [1.59, 1.186, z(.533)], [1.83, 1.229, z(.531)], [2.32, 1.221, z(.523)]], .021)
    tube(enamel, [[2.32, 1.220, z(.525)], [2.50, 1.180, z(.480)],
      [2.84, 1.040, z(.320)], [3.21, .899, z(.488)]], .019)
    tube(enamel, [[2.34, 1.205, z(.506)], [2.76, 1.044, 0], [3.18, .906, z(-.500)]], .017)
    tube(enamel, [[1.16, .858, z(.694)], [1.56, .905, z(.685)], [2.29, 1.017, z(.672)]], .017)
  }
  tube(enamel, [[2.30, .826, -.708], [2.32, 1.032, -.659], [2.32, 1.181, -.571],
    [2.32, 1.223, -.514], [2.32, 1.231, 0], [2.32, 1.223, .514],
    [2.32, 1.181, .571], [2.32, 1.032, .659], [2.30, .826, .708]], .021)
  tube(enamel, [[1.59, 1.186, -.533], [1.60, 1.215, 0], [1.59, 1.186, .533]], .019)

  // Single fixed seat on the driver's left, with wraparound head restraints and shoulder belts.
  const driverZ = .295
  pad(fabric, [1.98, .962, driverZ], [.105, .168, .190])
  pad(fabric, [2.017, 1.107, driverZ], [.076, .093, .102])
  for (const side of [-1, 1]) {
    pad(fabric, [1.967, 1.092, driverZ + side * .123], [.123, .074, .043])
    pad(composite, [1.957, .947, driverZ + side * .176], [.138, .115, .040])
    const strap = new T.BoxGeometry(.012, .161, .041)
    add(webbing, strap.rotateZ(.30).translate(1.884, .966, driverZ + side * .077))
  }
  pad(composite, [1.02, .841, 0], [.158, .050, .627])
  add(composite, new T.BoxGeometry(.053, .113, .223).rotateZ(.12).translate(1.209, .932, driverZ))
  add(display, new T.BoxGeometry(.006, .080, .186).rotateZ(.12).translate(1.237, .934, driverZ))

  // The GT wheel has two grips joined at the bottom and an open top.
  tube(composite, [[1.42, .856, driverZ - .128], [1.424, .823, driverZ - .101],
    [1.425, .819, driverZ], [1.424, .823, driverZ + .101], [1.42, .856, driverZ + .128]], .014)
  for (const side of [-1, 1]) {
    const z = driverZ + side * .128
    tube(fabric, [[1.42, .853, z], [1.415, .899, z + side * .009], [1.399, .983, z],
      [1.397, 1.002, z - side * .023]], .018)
    tube(composite, [[1.404, .979, z], [1.411, .956, driverZ + side * .065],
      [1.414, .923, driverZ]], .017)
    pad(silver, [1.416, .970, driverZ + side * .082], [.005, .0065, .0065])
  }
  pad(composite, [1.409, .914, driverZ], [.027, .051, .058])
  tube(silver, [[1.222, .880, driverZ], [1.407, .914, driverZ]], .020)

  // Batch the interior by finish to avoid additional draw calls for each cage joint.
  for (const [material, pieces] of buckets) {
    const geometry = pieces.map((piece) => {
      const flat = piece.index ? piece.toNonIndexed() : piece
      if (flat !== piece) piece.dispose()
      flat.deleteAttribute('uv')
      return flat
    })
    const merged = mergeGeometries(geometry)!
    const mesh = new T.Mesh(merged, material)
    mesh.name = material.name
    mesh.userData.decal = true
    group.add(mesh)
    geometry.forEach((piece) => piece.dispose())
  }
  return group
}
