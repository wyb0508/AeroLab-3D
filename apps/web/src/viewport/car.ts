import * as T from 'three'
import { baselineSetup, KIT_IDS, type PartId, type Vehicle } from '../engine'
import {
  foil,
  bevel,
  turned,
  intake,
  slottedEndplate,
  pipe,
  planform,
  radians,
  rod,
  shell,
  sidePlate,
  venturiFloor,
  type Point,
  type Section,
} from './geometry'
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

import type { Livery } from './carMaterials'
export { makeLivery, disposeLivery } from './carMaterials'

function add(
  group: T.Group,
  geometry: T.BufferGeometry,
  material: T.Material,
  pos: Point = [0, 0, 0],
  rot: Point = [0, 0, 0],
) {
  const m = new T.Mesh(geometry, material)
  m.position.set(...pos)
  m.rotation.set(...rot)
  group.add(m)
  m.castShadow = !material.transparent
  m.receiveShadow = !material.transparent
  return m
}
function oval(group: T.Group, mat: T.Material, pos: Point, sizes: Point) {
  return add(group, new T.SphereGeometry(1, 36, 20).scale(...sizes), mat, pos)
}
function box(group: T.Group, mat: T.Material, p: Point, size: Point, rot: Point = [0, 0, 0]) {
  const [w, h, d] = size
  return add(
    group,
    sidePlate(
      [
        [-w / 2, -h / 2],
        [w / 2, -h / 2],
        [w / 2, h / 2],
        [-w / 2, h / 2],
      ],
      d,
    ),
    mat,
    p,
    rot,
  )
}
// Carbon maps are calibrated in metres. Project each face onto its dominant plane
// so the yarn spacing remains consistent on short flap chords and full-length floors.
function metricUV(g: T.BufferGeometry) {
  const p = g.attributes.position,
    n = g.attributes.normal,
    uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i += 3) {
    const nx = Math.abs(n.getX(i) + n.getX(i + 1) + n.getX(i + 2))
    const ny = Math.abs(n.getY(i) + n.getY(i + 1) + n.getY(i + 2))
    const nz = Math.abs(n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2))
    for (let j = i; j < i + 3; j++) {
      const u = nx > ny && nx > nz ? p.getZ(j) : p.getX(j)
      const v = ny >= nx && ny > nz ? p.getZ(j) : p.getY(j)
      uv[j * 2] = u
      uv[j * 2 + 1] = v
    }
  }
  g.setAttribute('uv', new T.BufferAttribute(uv, 2))
}
/** Batch meshes sharing a material. Child transforms are baked; spinning wheels remain distinct groups. */
function batch(group: T.Group) {
  const buckets = new Map<T.Material, T.BufferGeometry[]>()
  for (const obj of [...group.children]) {
    if (!(obj instanceof T.Mesh)) continue
    const mat = obj.material as T.Material
    if (mat.transparent) {
      obj.userData.decal = true
      continue
    }
    obj.updateMatrix()
    const src = obj.geometry as T.BufferGeometry
    const g = src.index ? src.toNonIndexed() : src.clone()
    for (const attr of Object.keys(g.attributes))
      if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') g.deleteAttribute(attr)
    g.applyMatrix4(obj.matrix)
    if (!g.attributes.uv || (mat instanceof T.MeshPhysicalMaterial && mat.normalMap)) metricUV(g)
    g.clearGroups()
    src.dispose()
    group.remove(obj)
    if (!buckets.has(mat)) buckets.set(mat, [])
    buckets.get(mat)!.push(g)
  }
  for (const [mat, geos] of buckets) {
    const geometry = mergeGeometries(geos)!
    add(group, geometry, mat)
    for (const g of geos) g.dispose()
  }
}
function decal(
  group: T.Group,
  target: T.Mesh,
  material: T.Material,
  point: Point,
  rotation: Point,
  size: Point,
) {
  // Project print onto the curved bodywork so that lettering follows the surface.
  target.updateMatrixWorld()
  const geo = new DecalGeometry(
    target,
    new T.Vector3(...point),
    new T.Euler(...rotation),
    new T.Vector3(...size),
  )
  add(group, geo, material)
}
function rotor(radius: number) {
  const shape = new T.Shape()
  shape.absarc(0, 0, radius, 0, 2 * Math.PI, false)
  const hole = (x: number, y: number, r: number) => {
    const path = new T.Path()
    path.absarc(x, y, r, 0, 2 * Math.PI, true)
    shape.holes.push(path)
  }
  hole(0, 0, radius * 0.51)
  for (let i = 0; i < 20; i++)
    for (let j = 0; j < 2; j++) {
      const angle = ((i + 0.38 * j) * Math.PI) / 10,
        track = radius * (0.73 + 0.15 * j)
      hole(track * Math.cos(angle), track * Math.sin(angle), radius * 0.033)
    }
  const disc = new T.ExtrudeGeometry(shape, {
    depth: radius * 0.09,
    steps: 1,
    curveSegments: 5,
    bevelEnabled: false,
  }).translate(0, 0, -radius * 0.045)
  // Earcut can join two tangent drill rows with a collinear cap triangle. Keep a
  // finite cap normal even if a subpixel raster sample hits that bridge face.
  const { position, normal } = disc.attributes
  for (let i = 0; i < normal.count; i++) {
    if (!normal.getX(i) && !normal.getY(i) && !normal.getZ(i))
      normal.setXYZ(i, 0, 0, position.getZ(i) >= 0 ? 1 : -1)
  }
  return disc
}
function wheel(radius: number, width: number, side: number, m: Livery) {
  const group = new T.Group(),
    h = width / 2,
    face = h * side
  // Separate sidewall, crown and inner bead share their terminal rings.
  const lathe = (profile: [number, number][], material: T.Material, sides = 80) => {
    add(
      group,
      turned(
        profile.map(([r, z]) => [r * radius, z * h]),
        sides,
      ).rotateX(Math.PI / 2),
      material,
    )
  }
  lathe(
    [
      [0.595, -0.86],
      [0.61, -0.98],
      [0.66, -1.006],
      [0.79, -1.014],
      [0.88, -1],
      [0.95, -0.945],
      [0.982, -0.82],
    ],
    m.sidewall,
  )
  lathe(
    [
      [0.982, -0.82],
      [0.993, -0.7],
      [0.999, -0.52],
      [1, 0],
      [0.999, 0.52],
      [0.993, 0.7],
      [0.982, 0.82],
    ],
    m.rubber,
  )
  lathe(
    [
      [0.982, 0.82],
      [0.95, 0.945],
      [0.88, 1],
      [0.79, 1.014],
      [0.66, 1.006],
      [0.61, 0.98],
      [0.595, 0.86],
      [0.595, -0.86],
    ],
    m.sidewall,
  )
  // The hollow wheel barrel lets the disc, bell and fixed caliper remain visible between spokes.
  lathe(
    [
      [0.584, -0.9],
      [0.608, -0.92],
      [0.632, -0.88],
      [0.631, 0.83],
      [0.641, 0.94],
      [0.624, 1],
      [0.591, 1],
      [0.577, 0.93],
      [0.579, -0.77],
      [0.584, -0.9],
    ],
    m.rim,
  )
  lathe(
    [
      [0.605, 0.965],
      [0.618, 0.965],
      [0.623, 0.985],
      [0.619, 1.009],
      [0.603, 1.009],
      [0.601, 0.981],
      [0.605, 0.965],
    ].map(([r, z]) => [r, z * side]),
    m.metal,
  )
  add(
    group,
    new T.PlaneGeometry(radius * 2, radius * 2),
    m.tireInk,
    [0, 0, face * 1.027],
    [0, side < 0 ? Math.PI : 0, 0],
  )
  const rotorRadius = 0.494 * radius
  add(group, rotor(rotorRadius), m.ceramic, [0, 0, face * 0.54])
  add(
    group,
    turned([
      [0, -0.026],
      [radius * 0.253, -0.026],
      [radius * 0.281, -0.02],
      [radius * 0.271, 0.014],
      [radius * 0.225, 0.025],
      [0, 0.025],
    ]).rotateX(Math.PI / 2),
    m.rim,
    [0, 0, face * 0.54],
  )
  const spoke = (
    coordinates: [number, number][],
    angle: number,
    z: number,
    depth: number,
    mat: T.Material,
  ) => {
    const shape = new T.Shape(
      coordinates.map(([tangent, radial]) => new T.Vector2(radius * tangent * side, radius * radial)),
    )
    const g = bevel(shape, depth, Math.min(0.0022, depth * 0.14)).translate(0, 0, -depth / 2)
    // Dish the forged arms inwards towards the central hub.
    const pos = g.attributes.position
    for (let i = 0; i < pos.count; i++)
      pos.setZ(
        i,
        pos.getZ(i) - side * 0.032 * (1 - T.MathUtils.clamp((pos.getY(i) / radius - 0.16) / 0.43, 0, 1)),
      )
    g.computeVertexNormals()
    add(group, g, mat, [0, 0, z], [0, 0, angle])
  }
  for (let i = 0; i < 9; i++) {
    const a = (i * 2 * Math.PI) / 9
    spoke(
      [
        [-0.052, 0.16],
        [0.052, 0.16],
        [0.06, 0.36],
        [0.124, 0.58],
        [0.064, 0.602],
        [0.003, 0.393],
        [-0.074, 0.57],
        [-0.118, 0.564],
        [-0.02, 0.35],
      ],
      a,
      face * 0.91,
      0.016,
      m.rim,
    )
    add(
      group,
      turned(
        [
          [0, -0.003],
          [0.006, -0.003],
          [0.007, 0],
          [0.005, 0.003],
          [0, 0.003],
        ],
        8,
      ).rotateX(Math.PI / 2),
      m.titanium,
      [Math.sin(a) * radius * 0.31, Math.cos(a) * radius * 0.31, face * 0.54 + side * 0.013],
    )
  }
  add(
    group,
    turned(
      [
        [0, -0.016],
        [radius * 0.16, -0.016],
        [radius * 0.178, -0.008],
        [radius * 0.165, 0.015],
        [0, 0.015],
      ],
      40,
    ).rotateX(Math.PI / 2),
    m.metal,
    [0, 0, face * 0.9],
  )
  add(
    group,
    turned(
      [
        [0, -0.013],
        [radius * 0.108, -0.013],
        [radius * 0.122, -0.008],
        [radius * 0.122, 0.01],
        [radius * 0.097, 0.015],
        [0, 0.015],
      ],
      6,
    ).rotateX(Math.PI / 2),
    m.titanium,
    [0, 0, face * 0.99],
  )
  batch(group)
  return group
}

function fixedBrake(
  body: T.Group,
  axle: number,
  radius: number,
  track: number,
  width: number,
  side: number,
  m: Livery,
) {
  const brake = new T.Group()
  brake.position.set(axle, radius, side * track)
  body.add(brake)
  const z = side * width * 0.33,
    outer = 0.53 * radius,
    inner = 0.397 * radius
  const jaw = new T.Shape()
  jaw.absarc(0, 0, outer, -0.57, 0.67, false)
  jaw.absarc(0, 0, inner, 0.67, -0.57, true)
  jaw.closePath()
  add(brake, bevel(jaw, radius * 0.147, radius * 0.012).translate(0, 0, -radius * 0.0735), m.caliper, [
    0,
    0,
    z,
  ])
  for (const a of [-0.35, 0.43]) {
    const xx = 0.462 * radius * Math.cos(a),
      yy = 0.462 * radius * Math.sin(a)
    add(
      brake,
      turned(
        [
          [0, -0.003],
          [0.009, -0.003],
          [0.011, 0.001],
          [0.008, 0.004],
          [0, 0.004],
        ],
        10,
      ).rotateX(Math.PI / 2),
      m.metal,
      [xx, yy, z + side * (radius * 0.074 + 0.001)],
    )
  }
  // A flared carbon inlet and recessed throat divert air into the inboard rotor face.
  const center: [number, number, number] = [-0.23 * radius, 0.035 * radius, -side * (width * 0.47 + 0.035)]
  add(brake, intake(0.047, 0.07, 0.09), m.carbon, center, [0, -side * 0.19, -0.07])
  oval(brake, m.black, [center[0] + 0.083, center[1], center[2]], [0.012, 0.051, 0.038])
  batch(brake)
  return brake
}

/** One rigid link mounted between two moving spherical bearings. */
function articulatedLink(
  group: T.Group,
  material: T.Material,
  radius: number,
  length: number,
  flatten = 1,
) {
  const link = new T.Group()
  group.add(link)
  add(link, rod([0, -length / 2, 0], [0, length / 2, 0], radius, flatten), material)
  const y = new T.Vector3(0, 1, 0),
    direction = new T.Vector3()
  return (a: T.Vector3, b: T.Vector3) => {
    direction.subVectors(b, a)
    link.scale.y = direction.length() / length
    link.quaternion.setFromUnitVectors(y, direction.normalize())
    link.position.addVectors(a, b).multiplyScalar(0.5)
  }
}
export function vehiclePose(v: Vehicle, drs: boolean) {
  return {
    wheelbase: v.wheelbaseM,
    bodyWidth: Math.sqrt(v.frontalAreaM2 / 1.5),
    clearance: v.rideHeightMm / 1000,
    radius: v.wheelRadiusM,
    floorWidth: Math.sqrt(v.floorAreaM2 / 4.1),
    frontSpan: v.frontWing.spanM,
    rearSpan: v.rearWing.spanM,
    frontChord: v.frontWing.areaM2 / v.frontWing.spanM,
    rearChord: v.rearWing.areaM2 / v.rearWing.spanM,
    frontAngle: radians(v.frontWing.angleDeg),
    rearAngle: radians(v.rearWing.angleDeg),
    flapAngle: radians(v.rearWing.angleDeg * (drs ? 0.45 : 1) + (drs ? 0 : 8)),
    diffuserAngle: radians(v.diffuserAngleDeg),
  }
}
type Pose = ReturnType<typeof vehiclePose>
/** The renderer and the STL exporter pose the same rig. No geometry allocation during parameter edits. */
export function buildCar(vehicle: Vehicle, drsOpen: boolean, m: Livery) {
  const v = baselineSetup().vehicle
  const constraints: ((pose: Pose) => void)[] = []
  const root = new T.Group(),
    wheels: T.Group[] = []
  const parts = {} as Record<PartId, T.Group>
  const L = v.wheelbaseM,
    h = v.rideHeightMm / 1000,
    r = v.wheelRadiusM
  const bodyWidth = Math.sqrt(v.frontalAreaM2 / 1.5),
    stretch = L / 3.55
  const x = (value: number) => value * stretch
  const groups: PartId[] = ['bodyWheels', ...KIT_IDS]
  for (const id of groups) {
    const g = new T.Group()
    g.name = id
    parts[id] = g
    root.add(g)
  }
  const body = parts.bodyWheels
  const sprung = new T.Group()
  sprung.position.y = h
  body.add(sprung)
  function skin(group: T.Group, stations: Section[], mat: T.Material, shape = 0.83) {
    return add(
      group,
      shell(
        stations.map(([sx, y, w, hh, cz]) => [x(sx), y, w * bodyWidth, hh, (cz ?? 0) * bodyWidth]),
        shape,
      ),
      mat,
    )
  }
  // Monocoque, tapered crash nose, cockpit sill and sculpted engine cover.
  skin(
    sprung,
    [
      [-0.83, 0.21, 0.085, 0.045],
      [-0.67, 0.246, 0.125, 0.067],
      [-0.13, 0.34, 0.16, 0.085],
      [0.36, 0.43, 0.214, 0.132],
      [0.84, 0.43, 0.285, 0.184],
      [1.19, 0.358, 0.325, 0.225],
      [1.71, 0.276, 0.33, 0.19],
      [2.38, 0.23, 0.26, 0.155],
      [3.48, 0.2, 0.13, 0.11],
    ],
    m.silver,
    0.67,
  )
  skin(
    sprung,
    [
      [-0.855, 0.236, 0.061, 0.017],
      [-0.65, 0.296, 0.084, 0.026],
      [-0.12, 0.413, 0.08, 0.025],
      [0.43, 0.545, 0.084, 0.033],
      [0.85, 0.6, 0.095, 0.02],
      [1.05, 0.536, 0.082, 0.012],
    ],
    m.lime,
    0.72,
  )
  skin(
    sprung,
    [
      [0.75, 0.3, 0.16, 0.08],
      [1.14, 0.384, 0.315, 0.17],
      [1.66, 0.361, 0.332, 0.18],
      [2.08, 0.37, 0.29, 0.19],
      [2.5, 0.3, 0.18, 0.14],
    ],
    m.dark,
  )
  const engineCover = skin(
    sprung,
    [
      [1.85, 0.48, 0.23, 0.23],
      [2.04, 0.54, 0.3, 0.35],
      [2.25, 0.52, 0.285, 0.36],
      [2.53, 0.453, 0.245, 0.295],
      [2.95, 0.37, 0.195, 0.21],
      [3.42, 0.268, 0.135, 0.12],
      [3.73, 0.205, 0.073, 0.065],
    ],
    m.ice,
  )
  for (const sign of [-1, 1]) {
    decal(
      sprung,
      engineCover,
      m.flank,
      [x(2.82), 0.47, 0.17 * bodyWidth * sign],
      [0, sign < 0 ? Math.PI : 0, 0],
      [x(0.64), 0.34, 0.24],
    )
    decal(
      sprung,
      engineCover,
      m.number,
      [x(2.36), 0.59, 0.235 * bodyWidth * sign],
      [0, sign < 0 ? Math.PI : 0, 0],
      [0.38, 0.195, 0.26],
    )
  }
  skin(
    sprung,
    [
      [1.99, 0.747, 0.17, 0.147],
      [2.16, 0.754, 0.156, 0.15],
      [2.42, 0.69, 0.105, 0.127],
      [2.86, 0.536, 0.071, 0.087],
      [3.38, 0.354, 0.055, 0.06],
    ],
    m.lime,
    0.68,
  )
  add(sprung, intake(0.12 * bodyWidth, 0.091, 0.095), m.carbon, [x(1.952), 0.772, 0])
  oval(sprung, m.black, [x(1.98), 0.771, 0], [0.012, 0.074, 0.094 * bodyWidth])
  // A thin rolled titanium exhaust exit terminates the coke-bottle tail.
  add(
    sprung,
    turned(
      [
        [0.05, -0.1],
        [0.066, -0.09],
        [0.069, 0.07],
        [0.068, 0.1],
        [0.059, 0.103],
        [0.056, 0.06],
        [0.05, -0.1],
      ],
      48,
    ).rotateZ(-Math.PI / 2),
    m.titanium,
    [x(3.67), 0.267, 0],
  )
  oval(sprung, m.black, [x(3.69), 0.267, 0], [0.012, 0.055, 0.055])
  add(
    sprung,
    sidePlate(
      [
        [x(2.25), 0.77],
        [x(3.29), 0.59],
        [x(3.45), 0.306],
        [x(2.6), 0.488],
      ],
      0.023,
    ),
    m.carbon,
  )
  oval(sprung, m.black, [x(1.49), 0.536, 0], [x(0.39), 0.059, 0.243])
  oval(sprung, m.rim, [x(1.77), 0.55, 0], [0.094, 0.1, 0.213])
  oval(sprung, m.ice, [x(1.61), 0.625, 0], [0.136, 0.154, 0.121])
  oval(sprung, m.visor, [x(1.572), 0.653, 0], [0.112, 0.064, 0.124])
  add(
    sprung,
    pipe(
      [
        [x(1.83), 0.59, 0.243],
        [x(1.65), 0.745, 0.253],
        [x(1.37), 0.759, 0.232],
        [x(1.15), 0.744, 0],
        [x(1.37), 0.759, -0.232],
        [x(1.65), 0.745, -0.253],
        [x(1.83), 0.59, -0.243],
      ],
      0.027,
    ),
    m.dark,
  )
  add(sprung, rod([x(1.15), 0.744, 0], [x(1.05), 0.505, 0], 0.029), m.carbon)
  add(
    sprung,
    new T.PlaneGeometry(0.23, 0.1),
    m.number,
    [x(0.13), 0.478, 0.0],
    [-Math.PI / 2, 0, -Math.PI / 2],
  )
  for (const sign of [-1, 1]) {
    add(sprung, rod([x(0.88), 0.466, 0.25 * sign], [x(1.0), 0.594, 0.54 * sign], 0.016), m.carbon)
    oval(sprung, m.lime, [x(1), 0.605, 0.539 * sign], [0.096, 0.047, 0.081])
  }
  // Suspension links meet road-fixed hubs while chassis attachments move with ride height.
  for (const axle of [0, L])
    for (const side of [-1, 1]) {
      const width = axle === 0 ? 0.32 : 0.38,
        track = (axle === 0 ? 0.835 : 0.81) * bodyWidth
      const w = wheel(r, width, side, m)
      w.position.set(axle, r, side * track)
      body.add(w)
      wheels.push(w)
      const fixed = fixedBrake(body, axle, r, track, width, side, m)
      oval(fixed, m.metal, [0, (0.25 * r) / 0.36 - r, -side * 0.08], [0.025, 0.024, 0.022])
      constraints.push((p) => {
        const ax = axle === 0 ? 0 : p.wheelbase
        w.position.set(ax, p.radius, side * track * p.bodyWidth)
        w.scale.set(p.radius / r, p.radius / r, 1)
        fixed.position.copy(w.position)
        fixed.scale.copy(w.scale)
      })
      for (const [dx, innerY, outerY, isTip] of [
        [-0.25, 0.23, 0.24, 0],
        [0.36, 0.23, 0.24, 0],
        [-0.2, 0.42, 0.37, 0],
        [0.31, 0.42, 0.37, 0],
        [0.39, 0.47, 0.25, 0],
        [0.39, 0.47, 0.25, 1],
      ]) {
        const a = new T.Vector3(),
          b = new T.Vector3()
        const move = articulatedLink(
          body,
          isTip ? m.titanium : m.carbon,
          isTip ? 0.0125 : 0.017,
          isTip ? 0.11 : 0.72,
          isTip ? 1 : 1.22,
        )
        constraints.push((p) => {
          const ax = axle === 0 ? 0 : p.wheelbase
          a.set(ax + dx, p.clearance + innerY, side * 0.16 * p.bodyWidth)
          b.set(ax, (outerY * p.radius) / 0.36, side * (track * p.bodyWidth - 0.08))
          if (isTip) {
            b.lerp(a, 0.09)
            a.lerp(b, 0.76 / 0.91)
          }
          move(a, b)
        })
      }
    }
  batch(sprung)
  batch(body)

  const sidepods = parts.sidepods
  sidepods.position.y = h
  for (const s of [-1, 1]) {
    skin(
      sidepods,
      [
        [0.98, 0.306, 0.095, 0.128, s * 0.466],
        [1.08, 0.322, 0.215, 0.156, s * 0.485],
        [1.36, 0.316, 0.241, 0.15, s * 0.503],
        [1.75, 0.247, 0.238, 0.146, s * 0.5],
        [2.19, 0.211, 0.188, 0.128, s * 0.456],
        [2.67, 0.154, 0.128, 0.091, s * 0.383],
        [3.09, 0.126, 0.067, 0.058, s * 0.269],
      ],
      m.dark,
      0.61,
    )
    const fairing = skin(
      sidepods,
      [
        [0.986, 0.392, 0.165, 0.048, s * 0.475],
        [1.12, 0.422, 0.235, 0.068, s * 0.493],
        [1.5, 0.394, 0.243, 0.086, s * 0.495],
        [1.91, 0.319, 0.215, 0.092, s * 0.483],
        [2.41, 0.245, 0.157, 0.068, s * 0.429],
        [2.89, 0.176, 0.081, 0.042, s * 0.33],
      ],
      m.silver,
      0.72,
    )
    skin(
      sidepods,
      [
        [1.07, 0.402, 0.015, 0.024, s * 0.682],
        [1.25, 0.408, 0.035, 0.042, s * 0.701],
        [1.57, 0.358, 0.043, 0.048, s * 0.693],
        [2, 0.272, 0.032, 0.043, s * 0.65],
        [2.5, 0.19, 0.015, 0.021, s * 0.532],
      ],
      m.lime,
    )
    add(
      sidepods,
      intake(0.166 * bodyWidth, 0.08, 0.113),
      m.carbon,
      [x(0.946), 0.335, 0.485 * s * bodyWidth],
      [0, -s * 0.04, -0.05],
    )
    oval(sidepods, m.black, [x(0.969), 0.332, 0.485 * s * bodyWidth], [0.014, 0.067, 0.144 * bodyWidth])
    for (let i = 0; i < 6; i++)
      box(
        sidepods,
        m.carbon,
        [x(1.62 + i * 0.078), 0.418 - i * 0.012, s * 0.456 * bodyWidth],
        [0.023, 0.014, 0.17],
        [-s * 0.08, 0.31 * s, -0.17],
      )
    decal(
      sidepods,
      fairing,
      m.ink,
      [x(1.43), 0.419, 0.61 * s * bodyWidth],
      [-s * 0.88, s < 0 ? Math.PI : 0, 0],
      [x(0.65), 0.103, 0.32],
    )
    for (let i = 0; i < 3; i++)
      add(
        sidepods,
        sidePlate(
          [
            [x(0.63 + i * 0.095), 0.02],
            [x(0.75 + i * 0.095), 0.198 - i * 0.032],
            [x(0.88 + i * 0.095), 0.177 - i * 0.032],
            [x(0.96 + i * 0.095), 0.022],
          ],
          0.017,
        ),
        m.carbon,
        [0, 0, s * (0.555 + i * 0.038) * bodyWidth],
        [0, -s * 0.18, 0],
      )
  }

  const floor = parts.floor,
    width = 0.78 * bodyWidth * Math.sqrt(v.floorAreaM2 / 4.1)
  floor.position.y = h
  add(floor, venturiFloor(L, width), m.carbon)
  for (const s of [-1, 1]) {
    box(floor, m.metal, [x(1.96), 0.036, s * (width - 0.013)], [x(1.41), 0.023, 0.025])
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const t = 0.31 + 0.054 * i,
        xx = 0.18 + (L - 0.74) * t
      const wide = 1 - 0.15 * T.MathUtils.smoothstep(t, 0.87, 1)
      add(
        floor,
        sidePlate(
          [
            [-0.07, 0],
            [-0.051, 0.013],
            [0.034, 0.048 + i * 0.0008],
            [0.064, 0.047],
            [0.058, -0.001],
          ],
          0.007,
        ),
        m.carbon,
        [xx, 0.028, side * (wide * width - 0.029)],
        [0, -side * 0.3, -0.035],
      )
    }
  }
  const splitter = parts.splitter
  splitter.position.y = h + 0.038
  add(
    splitter,
    planform(
      [
        [-0.74, -0.17],
        [-0.55, -0.48],
        [-0.22, -0.53],
        [0.42, -0.41],
        [0.56, -0.19],
        [0.56, 0.19],
        [0.42, 0.41],
        [-0.22, 0.53],
        [-0.55, 0.48],
        [-0.74, 0.17],
      ],
      0.025,
    ),
    m.dark,
  )
  for (const s of [-1, 1])
    add(splitter, foil(0.28, 0.19, 0.02), m.carbon, [-0.28, 0.073, s * 0.41], [s * 0.16, -s * 0.12, 0.13])

  const fw = parts.frontWing,
    span = v.frontWing.spanM,
    chord = v.frontWing.areaM2 / span
  fw.position.set(-0.69, h + 0.106, 0)
  // Four independently profiled elements. The chordwise overlap and vertical stagger
  // leave an open slot as the incidence is changed; camber rises at the outboard tips.
  const frontElements = [
    [-0.4, 0, 0.54, 1, 0],
    [-0.012, 0.053, 0.34, 0.992, 2],
    [0.232, 0.1, 0.245, 0.976, 5],
    [0.41, 0.145, 0.18, 0.948, 8],
  ]
  for (const [dx, dy, ratio, spanRatio, offset] of frontElements) {
    const pivot = new T.Group()
    fw.add(pivot)
    const blade = add(pivot, foil(span * spanRatio, chord * ratio, 0.085, 0.033), m.carbon)
    constraints.push((p) => {
      pivot.position.set(dx * p.frontChord, dy, 0)
      pivot.rotation.z = p.frontAngle + radians(offset)
      blade.scale.set(p.frontChord / chord, p.frontChord / chord, 1)
    })
  }
  for (const s of [-1, 1]) {
    for (const widthRatio of [0.42, 0.77]) {
      const z = (s * span * widthRatio) / 2,
        sweep = 0.085 * widthRatio ** 2,
        rise = 0.033 * widthRatio ** 2
      for (let i = 1; i < frontElements.length; i++) {
        const [dx, dy] = frontElements[i]
        add(
          fw,
          sidePlate(
            [
              [-0.035, -0.031],
              [-0.028, -0.034],
              [0.008, 0.009],
              [0.004, 0.012],
            ],
            0.004,
          ),
          m.titanium,
          [dx * chord + sweep, dy + rise - 0.01, z],
        )
      }
    }
    const plate: [number, number][] = [
      [-0.28, -0.033],
      [-0.22, 0.072],
      [-0.14, 0.1],
      [0.05, 0.122],
      [0.235, 0.21],
      [0.333, 0.195],
      [0.346, 0.127],
      [0.326, -0.019],
    ]
    add(
      fw,
      slottedEndplate(
        plate,
        0.022,
        [
          [0.138, 0.1, 0.138, 0.012],
          [0.158, 0.128, 0.127, 0.011],
        ],
        s * 0.022,
      ),
      m.lime,
      [0, 0, (s * span) / 2],
    )
    // Turned-out footplate sheds the lip at the outer end of the endplate.
    add(
      fw,
      planform(
        [
          [-0.265, -0.019],
          [0.304, -0.022],
          [0.343, 0.023],
          [0.196, 0.036],
          [-0.2, 0.022],
        ],
        0.008,
      ),
      m.carbon,
      [0, -0.03, s * (span * 0.5 + 0.012)],
    )
    add(fw, rod([0.06, 0.043, s * 0.114], [-0.05, 0.157, s * 0.102], 0.025), m.carbon)
    for (let i = 0; i < 3; i++)
      add(
        fw,
        sidePlate(
          [
            [-0.17, 0],
            [-0.11, 0.046],
            [0.09, 0.075],
            [0.13, 0.014],
          ],
          0.012,
        ),
        m.dark,
        [0, 0, (s * (0.4 + i * 0.13) * span) / 1.92],
      )
  }
  const diffuser = parts.diffuser
  diffuser.position.set(L - 0.57, h + 0.016, 0)
  diffuser.rotation.z = radians(v.diffuserAngleDeg)
  add(
    diffuser,
    planform(
      [
        [0, -0.59],
        [0.83, -0.56],
        [0.86, 0.56],
        [0, 0.59],
      ],
      0.033,
    ),
    m.carbon,
  )
  const finDepth = 0.01 + 0.76 * Math.tan(radians(v.diffuserAngleDeg))
  const vanes = new T.Group()
  diffuser.add(vanes)
  for (const z of [-0.54, -0.35, -0.17, 0, 0.17, 0.35, 0.54])
    add(
      vanes,
      sidePlate(
        [
          [0, 0.014],
          [0.3, -finDepth * 0.31],
          [0.83, -finDepth],
          [0.83, 0.027],
        ],
        0.017,
      ),
      m.dark,
      [0, 0, z],
    )
  const rw = parts.rearWing,
    rs = v.rearWing.spanM,
    rc = v.rearWing.areaM2 / rs
  rw.position.set(L + 0.16, h + 0.76, 0)
  for (const s of [-1, 1]) {
    add(
      rw,
      sidePlate(
        [
          [-0.21, -0.54],
          [-0.09, -0.45],
          [0.106, -0.026],
          [0.012, 0.04],
          [-0.08, -0.1],
        ],
        0.022,
      ),
      m.carbon,
      [0, 0, s * 0.11],
    )
    const plate: [number, number][] = [
      [-0.19, -0.09],
      [-0.15, 0.13],
      [-0.11, 0.17],
      [0.33, 0.236],
      [0.409, 0.206],
      [0.36, -0.04],
      [0.2, -0.25],
      [0.045, -0.3],
    ]
    add(
      rw,
      slottedEndplate(
        plate,
        0.027,
        [
          [0.082, 0.112, 0.211, 0.011],
          [0.082, 0.083, 0.195, 0.01],
          [0.086, 0.055, 0.163, 0.01],
        ],
        s * 0.017,
      ),
      m.dark,
      [0, 0, (s * rs) / 2],
    )
    add(
      rw,
      sidePlate(
        [
          [-0.13, 0.16],
          [0.34, 0.228],
          [0.396, 0.203],
          [0.37, 0.157],
          [-0.13, 0.115],
        ],
        0.038,
      ),
      m.lime,
      [0, 0, (s * rs) / 2],
    )
  }
  function rearBlade(
    spanRatio: number,
    chordRatio: number,
    sweep: number,
    rise: number,
    material: T.Material,
    position: Point,
    angle: (p: Pose) => number,
  ) {
    const pivot = new T.Group()
    rw.add(pivot)
    pivot.position.set(...position)
    const blade = add(pivot, foil(rs * spanRatio, rc * chordRatio, sweep, rise), material)
    constraints.push((p) => {
      pivot.rotation.z = angle(p)
      blade.scale.set(p.rearChord / rc, p.rearChord / rc, 1)
    })
  }
  rearBlade(1, 0.61, 0.017, 0.023, m.carbon, [0.005, 0, 0], (p) => p.rearAngle)
  rearBlade(0.98, 0.39, 0.017, 0.022, m.lime, [0.205, 0.12, 0], (p) => p.flapAngle)
  rearBlade(0.87, 0.24, 0.036, 0.03, m.carbon, [-0.092, -0.35, 0], (p) => p.rearAngle * 0.74)
  // The two-piece DRS linkage follows the flap hinge when opened.
  for (const side of [-1, 1]) {
    const z = side * rs * 0.415
    add(
      rw,
      sidePlate(
        [
          [-0.06, -0.021],
          [-0.026, -0.031],
          [0.111, 0.044],
          [0.112, 0.059],
          [0.081, 0.059],
        ],
        0.009,
      ),
      m.carbon,
      [0.024, 0.022, z],
    )
    const move = articulatedLink(rw, m.titanium, 0.006, 0.13)
    const pin = new T.Group()
    rw.add(pin)
    const base = new T.Vector3(0.127, 0.071, z)
    constraints.push((p) => {
      pin.position.set(0.205 + 0.055 * Math.cos(p.flapAngle), 0.12 + 0.055 * Math.sin(p.flapAngle), z)
      move(base, pin.position)
    })
    add(
      pin,
      turned(
        [
          [0, -0.005],
          [0.012, -0.005],
          [0.014, 0.003],
          [0.009, 0.007],
          [0, 0.007],
        ],
        12,
      ).rotateX(Math.PI / 2),
      m.metal,
    )
  }
  add(rw, rod([-0.106, 0.012, 0], [0.062, 0.125, 0], 0.018), m.dark)
  add(rw, rod([0.061, 0.124, 0], [0.204, 0.126, 0], 0.008), m.titanium)
  const rearPrint = add(
    rw,
    new T.PlaneGeometry(0.51, 0.069),
    m.ink,
    [0.215, 0.144, 0],
    [-Math.PI / 2, 0, -Math.PI / 2],
  )
  batch(vanes)
  // Bake static details by material while keeping the few moving joints independently poseable.
  for (const id of KIT_IDS) batch(parts[id])
  const pose = (p: Pose) => {
    const lengthScale = p.wheelbase / L
    sprung.scale.set(lengthScale, 1, p.bodyWidth)
    sprung.position.y = p.clearance
    sidepods.scale.copy(sprung.scale)
    sidepods.position.y = p.clearance
    const floorScale = (p.wheelbase - 0.74) / (L - 0.74)
    floor.position.set(0.18 * (1 - floorScale), p.clearance, 0)
    floor.scale.set(floorScale, 1, p.bodyWidth * p.floorWidth)
    splitter.position.y = p.clearance + 0.038
    fw.position.y = p.clearance + 0.106
    fw.scale.z = p.frontSpan / span
    rw.position.set(p.wheelbase + 0.16, p.clearance + 0.76, 0)
    rw.scale.z = p.rearSpan / rs
    rearPrint.rotation.y = p.flapAngle
    diffuser.position.set(p.wheelbase - 0.57, p.clearance + 0.016, 0)
    diffuser.rotation.z = p.diffuserAngle
    const vaneScale = (0.024 + 0.76 * Math.tan(p.diffuserAngle)) / (0.014 + finDepth)
    vanes.scale.y = vaneScale
    vanes.position.y = 0.014 * (1 - vaneScale)
    for (const joint of constraints) joint(p)
  }
  root.traverse((object) => {
    if (!(object instanceof T.Mesh) || object.material.transparent) return
    // Unindexed triangles support both metric carbon UVs and a derivative-filtered wire overlay.
    if (object.geometry.index) {
      const indexed = object.geometry
      object.geometry = indexed.toNonIndexed()
      indexed.dispose()
      if (!object.geometry.attributes.uv || object.material.normalMap) metricUV(object.geometry)
    } else if (!object.geometry.attributes.uv) metricUV(object.geometry)
  })
  pose(vehiclePose(vehicle, drsOpen))
  root.updateMatrixWorld(true)
  return { root, parts, wheels, pose }
}
