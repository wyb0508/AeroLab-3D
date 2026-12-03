import * as T from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import { m4BodySurface as body } from './m4Body.ts'

type Pair = [number, number]
type Point = [number, number, number]
type Surface = (u: number, v: number, depth: number) => Point
type Section = [scaleU: number, scaleV: number, depth: number, color: string]

// Continue the head-on projection around the bumper corners and onto the bonnet.
// This keeps the lens in one piece in both the front and the side elevation.
function bumper(front: boolean, side: number): Surface {
  return (u, y, depth) => {
    const z = side * u
    const end = front ? -0.86 : 3.94
    const surface = front ? body.front : body.rear
    const inside = (x: number) => {
      const w = body.deck(x, 1)[2]
      return Math.abs(z) <= body.flank(x, y, 1)[2] && y <= body.deck(x, T.MathUtils.clamp(z / w, -1, 1))[1]
    }
    let px = surface(z, y)[0]
    if (!inside(end)) {
      let a = end,
        b = front ? -0.26 : 3.39
      for (let i = 0; i < 12; i++) {
        const mid = (a + b) / 2
        if (inside(mid)) b = mid
        else a = mid
      }
      const w = body.deck(b, 1)[2]
      const deck = body.deck(b, z / w)
      px = Math.abs(deck[1] - y) < 0.003 ? deck[0] : body.flank(b, y, side)[0]
    }
    return [px + (front ? -depth : depth), y, z]
  }
}

function rounded(points: Pair[], radius: number) {
  const corners = points.map(([x, y]) => new T.Vector2(x, y))
  const result: Pair[] = []
  for (let i = 0; i < corners.length; i++) {
    const p = corners[i]!
    const towards = (q: T.Vector2) => p.clone().lerp(q, Math.min(0.42, radius / p.distanceTo(q)))
    const a = towards(corners[(i + corners.length - 1) % corners.length]!)
    const b = towards(corners[(i + 1) % corners.length]!)
    for (let j = 0; j <= 4; j++) {
      const t = j / 4,
        s = 1 - t
      result.push([s * s * a.x + 2 * s * t * p.x + t * t * b.x, s * s * a.y + 2 * s * t * p.y + t * t * b.y])
    }
  }
  return result
}

// A backed, closed pressing: mounting flange, external lip, throat, then an inset
// face. Different finishes on the same closed STL solid expose the recess depth.
function pressing(outline: Pair[], surface: Surface, sections: Section[]) {
  const cx = (Math.max(...outline.map((p) => p[0])) + Math.min(...outline.map((p) => p[0]))) / 2
  const cy = (Math.max(...outline.map((p) => p[1])) + Math.min(...outline.map((p) => p[1]))) / 2
  const positions: number[] = [],
    colors: number[] = []
  const tint = new T.Color()
  const tri = (a: Point, b: Point, c: Point) => {
    positions.push(...a, ...b, ...c)
    for (let i = 0; i < 3; i++) colors.push(tint.r, tint.g, tint.b)
  }
  const loop = (s: Section, contraction = 1) =>
    outline.map(([u, v]) =>
      surface(cx + (u - cx) * s[0] * contraction, cy + (v - cy) * s[1] * contraction, s[2]),
    )
  const bridge = (a: Point[], b: Point[]) => {
    for (let i = 0; i < a.length; i++) {
      const j = (i + 1) % a.length
      tri(a[i]!, a[j]!, b[j]!)
      tri(a[i]!, b[j]!, b[i]!)
    }
  }
  let prev = loop(sections[0]!)
  const bottom = prev
  for (let i = 1; i < sections.length; i++) {
    const next = loop(sections[i]!)
    tint.set(sections[i - 1]![3])
    bridge(prev, next)
    prev = next
  }
  for (const [section, boundary, reverse] of [
    [sections[0]!, bottom, true],
    [sections.at(-1)!, prev, false],
  ] as const) {
    tint.set(section[3])
    let outer = boundary
    for (const shrink of [0.75, 0.5, 0.25]) {
      const inner = loop(section, shrink)
      if (reverse) bridge(inner, outer)
      else bridge(outer, inner)
      outer = inner
    }
    const center = surface(cx, cy, section[2])
    for (let i = 0; i < outer.length; i++) {
      const j = (i + 1) % outer.length
      if (reverse) tri(outer[j]!, outer[i]!, center)
      else tri(outer[i]!, outer[j]!, center)
    }
  }
  // The opposite side of the car is reflected. Correct winding after projection.
  let volume = 0
  const p = new T.Vector3(),
    q = new T.Vector3(),
    r = new T.Vector3()
  for (let i = 0; i < positions.length; i += 9) {
    p.fromArray(positions, i)
    q.fromArray(positions, i + 3)
    r.fromArray(positions, i + 6)
    volume += p.dot(q.cross(r))
  }
  if (volume < 0)
    for (let i = 0; i < positions.length; i += 9) {
      for (let k = 0; k < 3; k++)
        [positions[i + 3 + k], positions[i + 6 + k]] = [positions[i + 6 + k]!, positions[i + 3 + k]!]
    }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  return toCreasedNormals(g, 0.7)
}

/** Four longitudinal edges define a return, valance or recessed backing panel. */
function sill(map: Surface, sections: [number, number, number][], inner: number, outer: number) {
  const pos: number[] = [],
    idx: number[] = []
  for (const [z, bottom, top] of sections) {
    for (const [y, d] of [
      [bottom, inner],
      [top, inner],
      [top, outer],
      [bottom, outer],
    ] as Pair[]) {
      pos.push(...map(z, y, d))
    }
  }
  const last = (sections.length - 1) * 4
  idx.push(0, 2, 1, 0, 3, 2, last, last + 1, last + 2, last, last + 2, last + 3)
  for (let i = 0; i < sections.length - 1; i++)
    for (let k = 0; k < 4; k++) {
      const a = i * 4 + k,
        b = i * 4 + ((k + 1) % 4)
      idx.push(a, b, b + 4, a, b + 4, a + 4)
    }
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3()
  let volume = 0
  for (let i = 0; i < idx.length; i += 3)
    volume += a
      .fromArray(pos, 3 * idx[i]!)
      .dot(b.fromArray(pos, 3 * idx[i + 1]!).cross(c.fromArray(pos, 3 * idx[i + 2]!)))
  if (volume < 0)
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2]!, idx[i + 1]!]
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  const smooth = toCreasedNormals(g, 0.5)
  g.dispose()
  return smooth
}

const black = '#111519',
  rubber = '#212428',
  graphite = '#33383d',
  alloy = '#667077'
const painted = '#e8edf0'
const kidney: Pair[] = [
  [0.028, 0.128],
  [0.038, 0.433],
  [0.059, 0.493],
  [0.095, 0.523],
  [0.28, 0.523],
  [0.313, 0.508],
  [0.343, 0.446],
  [0.357, 0.361],
  [0.345, 0.258],
  [0.282, 0.143],
  [0.249, 0.108],
  [0.064, 0.107],
]
const lamp: Pair[] = [
  [0.389, 0.477],
  [0.405, 0.497],
  [0.523, 0.521],
  [0.72, 0.549],
  [0.88, 0.59],
  [0.957, 0.606],
  [0.95, 0.572],
  [0.896, 0.506],
  [0.857, 0.476],
  [0.723, 0.449],
  [0.513, 0.433],
  [0.446, 0.442],
]
const brakeInlet: Pair[] = [
  [0.362, 0.08],
  [0.371, 0.176],
  [0.394, 0.254],
  [0.506, 0.249],
  [0.553, 0.222],
  [0.582, 0.15],
  [0.545, 0.085],
]
const tailLamp: Pair[] = [
  [0.27, 0.752],
  [0.425, 0.753],
  [0.617, 0.773],
  [0.756, 0.789],
  [0.864, 0.779],
  [0.94, 0.779],
  [0.949, 0.733],
  [0.908, 0.699],
  [0.817, 0.661],
  [0.722, 0.659],
  [0.617, 0.694],
  [0.36, 0.701],
]

export function buildM4Fascia() {
  const root = new T.Group()
  root.name = 'Original GT3 nose and tail assemblies'
  const machined = new T.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.39,
    metalness: 0.37,
  })
  const optics = new T.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    clearcoat: 0.56,
    roughness: 0.31,
    metalness: 0.26,
    clearcoatRoughness: 0.25,
  })
  const trim = new T.MeshStandardMaterial({ color: '#282c30', roughness: 0.53, metalness: 0.24 })
  const gray = new T.MeshStandardMaterial({ color: '#5a6061', roughness: 0.43, metalness: 0.6 })
  const silver = new T.MeshStandardMaterial({ color: '#bdc5c9', roughness: 0.26, metalness: 0.72 })
  const warm = new T.MeshStandardMaterial({
    color: '#fff1c8',
    emissive: '#ffdf92',
    emissiveIntensity: 0.8,
    roughness: 0.25,
  })
  const lightRed = new T.MeshStandardMaterial({
    color: '#be2c30',
    emissive: '#a00812',
    emissiveIntensity: 0.48,
    roughness: 0.25,
  })
  const cherry = new T.MeshStandardMaterial({ color: '#5a1017', roughness: 0.3, metalness: 0.34 })
  const blue = new T.MeshStandardMaterial({ color: '#267fc4', roughness: 0.3, metalness: 0.58 })
  const cavity = new T.MeshStandardMaterial({ color: '#14181a', roughness: 0.89, metalness: 0.04 })
  const graphics = new Map<T.Material, T.BufferGeometry[]>()
  function solid(name: string, geometry: T.BufferGeometry, mat: T.Material) {
    const mesh = new T.Mesh(geometry, mat)
    mesh.name = name
    mesh.castShadow = mesh.receiveShadow = true
    root.add(mesh)
    return mesh
  }
  function graphic(g: T.BufferGeometry, m: T.Material) {
    const tri = g.index ? g.toNonIndexed() : g
    if (tri !== g) g.dispose()
    tri.deleteAttribute('uv')
    for (const key of Object.keys(tri.attributes))
      if (key !== 'position' && key !== 'normal') tri.deleteAttribute(key)
    const list = graphics.get(m) ?? []
    list.push(tri)
    graphics.set(m, list)
  }
  function line(path: Point[], radius: number, mat: T.Material) {
    const curve = new T.CatmullRomCurve3(
      path.map((pt) => new T.Vector3(...pt)),
      false,
      'centripetal',
    )
    graphic(new T.TubeGeometry(curve, Math.max(6, path.length * 3), radius, 6), mat)
  }
  function mappedLine(map: Surface, path: Pair[], depth: number, r: number, mat: T.Material) {
    line(
      path.map(([u, v]) => map(u, v, depth)),
      r,
      mat,
    )
  }
  function piece(
    name: string,
    map: Surface,
    outline: Pair[],
    fillet: number,
    layers: Section[],
    material = machined,
  ) {
    solid(name, pressing(rounded(outline, fillet), map, layers), material)
  }
  function crossing(outline: Pair[], y: number) {
    const hits: number[] = []
    outline.forEach(([x, a], i) => {
      const [xx, b] = outline[(i + 1) % outline.length]!
      if ((a <= y && b > y) || (a > y && b <= y)) hits.push(x + ((xx - x) * (y - a)) / (b - a))
    })
    return [Math.min(...hits), Math.max(...hits)]
  }

  for (const side of [-1, 1]) {
    const front = bumper(true, side),
      rear = bumper(false, side)
    piece('BMW kidney air intake', front, kidney, 0.029, [
      [1.08, 1.045, -0.004, painted],
      [1.065, 1.028, 0.03, painted],
      [1.02, 1.01, 0.042, '#a6adb0'],
      [0.994, 0.996, 0.042, graphite],
      [0.951, 0.965, 0.033, rubber],
      [0.862, 0.919, 0.012, black],
    ])
    // The original car carries a transverse brace over a fine radiator face.
    for (let j = 0; j < 11; j++) {
      const u = 0.072 + j * 0.02
      let lo = 0.134,
        hi = 0.498
      while (lo < 0.24 && (u < crossing(kidney, lo)[0]! + 0.013 || u > crossing(kidney, lo)[1]! - 0.013))
        lo += 0.005
      while (hi > 0.43 && (u < crossing(kidney, hi)[0]! + 0.014 || u > crossing(kidney, hi)[1]! - 0.014))
        hi -= 0.005
      mappedLine(
        front,
        [
          [u, lo],
          [u, (lo + hi) / 2],
          [u, hi],
        ],
        0.016,
        0.0015,
        trim,
      )
    }
    for (const [y, thick] of [
      [0.302, 0.018],
      [0.444, 0.006],
    ] as const) {
      const [lo, hi] = crossing(kidney, y)
      piece(
        'Grille transverse guide',
        front,
        [
          [lo! + 0.011, y - thick],
          [lo! + 0.008, y + thick],
          [hi! - 0.012, y + thick],
          [hi! - 0.01, y - thick],
        ],
        0.006,
        [
          [1, 1, 0.014, black],
          [1, 1, 0.027, rubber],
          [0.998, 0.67, 0.033, graphite],
        ],
      )
    }
    piece('Recessed brake cooling duct', front, brakeInlet, 0.013, [
      [1.17, 1.15, -0.005, painted],
      [1.11, 1.09, 0.03, painted],
      [1, 1, 0.042, graphite],
      [0.84, 0.82, 0.019, rubber],
      [0.78, 0.78, 0.009, black],
    ])
    for (let j = 0; j < 5; j++) {
      const y = 0.114 + j * 0.022
      const [lo, hi] = crossing(brakeInlet, y)
      mappedLine(
        front,
        [
          [lo! + 0.031, y],
          [(lo! + hi!) / 2, y],
          [hi! - 0.032, y],
        ],
        0.016,
        0.0016,
        trim,
      )
    }
    // Painted access cover in the sloping cheek above the brake inlet.
    piece(
      'Bumper access panel',
      front,
      [
        [0.384, 0.274],
        [0.397, 0.35],
        [0.469, 0.353],
        [0.514, 0.281],
      ],
      0.008,
      [
        [1, 1, 0.002, '#949998'],
        [1, 1, 0.011, '#929a9c'],
        [0.94, 0.92, 0.012, painted],
      ],
    )
    piece(
      'Wrapped headlight housing',
      front,
      lamp,
      0.022,
      [
        [1.032, 1.06, -0.007, painted],
        [1.022, 1.036, 0.017, '#818788'],
        [0.998, 1, 0.027, rubber],
        [0.95, 0.9, 0.032, '#333b42'],
        [0.916, 0.852, 0.02, '#202c36'],
      ],
      optics,
    )
    for (const [u, y, w, h] of [
      [0.524, 0.487, 0.131, 0.065],
      [0.69, 0.514, 0.146, 0.083],
    ] as const) {
      const bulb: Pair[] = [
        [u - w * 0.46, y + h * 0.3],
        [u + w * 0.29, y + h * 0.43],
        [u + w * 0.48, y + h * 0.17],
        [u + w * 0.38, y - h * 0.31],
        [u - w * 0.18, y - h * 0.42],
        [u - w * 0.46, y - h * 0.18],
      ]
      piece(
        'LED projector reflector',
        front,
        bulb,
        0.014,
        [
          [1, 1, 0.022, black],
          [0.96, 0.93, 0.029, '#4b5661'],
          [0.73, 0.67, 0.034, '#697785'],
          [0.52, 0.46, 0.031, '#28333e'],
        ],
        optics,
      )
      mappedLine(
        front,
        [
          [u - w * 0.53, y + h * 0.14],
          [u - w * 0.43, y - h * 0.28],
          [u - w * 0.25, y - h * 0.5],
          [u + w * 0.28, y - h * 0.41],
          [u + w * 0.45, y - h * 0.19],
          [u + w * 0.49, y + h * 0.2],
        ],
        0.041,
        0.0063,
        warm,
      )
    }

    piece(
      'Sculpted rear combination light',
      rear,
      tailLamp,
      0.02,
      [
        [1.025, 1.095, -0.006, painted],
        [1.017, 1.053, 0.016, '#5a4448'],
        [1, 1, 0.025, '#421d26'],
        [0.96, 0.9, 0.03, '#4a1f27'],
        [0.91, 0.78, 0.022, '#37151d'],
      ],
      optics,
    )
    mappedLine(
      rear,
      [
        [0.305, 0.744],
        [0.415, 0.729],
        [0.599, 0.726],
        [0.697, 0.704],
        [0.776, 0.683],
        [0.839, 0.699],
        [0.872, 0.729],
        [0.888, 0.757],
      ],
      0.038,
      0.011,
      lightRed,
    )
    mappedLine(
      rear,
      [
        [0.403, 0.718],
        [0.604, 0.715],
        [0.722, 0.69],
        [0.768, 0.676],
      ],
      0.034,
      0.0045,
      cherry,
    )
    // The lens tapers around the rear quarter and remains visible in side view.
    const flank: Surface = (x, y, d) => {
      const p = body.flank(x, y, side)
      return [p[0], p[1], p[2] + side * d]
    }
    const quarter: Pair[] = [
      [3.55, 0.757],
      [3.67, 0.773],
      [3.84, 0.773],
      [3.884, 0.751],
      [3.867, 0.712],
      [3.767, 0.694],
      [3.65, 0.703],
      [3.575, 0.729],
    ]
    piece(
      'Rear quarter lens return',
      flank,
      quarter,
      0.015,
      [
        [1.02, 1.05, -0.006, '#49363a'],
        [1, 1, 0.007, '#5f2630'],
        [0.9, 0.76, 0.01, '#54151e'],
      ],
      optics,
    )
    mappedLine(
      flank,
      [
        [3.59, 0.742],
        [3.682, 0.731],
        [3.763, 0.718],
        [3.842, 0.727],
      ],
      0.013,
      0.0065,
      lightRed,
    )
    piece(
      'Side-exit exhaust sleeve',
      flank,
      [
        [0.483, 0.135],
        [0.516, 0.155],
        [0.625, 0.154],
        [0.681, 0.13],
        [0.661, 0.098],
        [0.565, 0.093],
        [0.506, 0.104],
      ],
      0.014,
      [
        [1.18, 1.2, -0.003, rubber],
        [1.12, 1.12, 0.006, graphite],
        [1, 1, 0.015, alloy],
        [0.91, 0.83, 0.02, '#8b8375'],
        [0.79, 0.66, 0.009, black],
      ],
    )
  }

  const tail: Surface = (z, y, d) => {
    const pt = body.rear(z, y)
    return [pt[0] + d, y, z]
  }
  // The undercut remains open. Its bridge, returns and internal triangulation
  // sit above the diffuser outlet, allowing the fins to show from the rear.
  solid(
    'Tail vent upper carbon bridge',
    sill(
      tail,
      [
        [-0.749, 0.294, 0.316],
        [-0.672, 0.373, 0.414],
        [-0.597, 0.414, 0.448],
        [-0.475, 0.427, 0.452],
        [0, 0.433, 0.454],
        [0.475, 0.427, 0.452],
        [0.597, 0.414, 0.448],
        [0.672, 0.373, 0.414],
        [0.749, 0.294, 0.316],
      ],
      -0.023,
      0.01,
    ),
    trim,
  )
  solid(
    'Recessed rear bay above diffuser',
    sill(
      (z, y, d) => {
        // The duct mouth follows the bumper cut-out, then recedes ahead of the rear panel.
        const lipHeight = 0.431 - 0.116 * T.MathUtils.smoothstep(Math.abs(z), 0.52, 0.716)
        return tail(z, y, d - 0.095 * T.MathUtils.smoothstep(lipHeight - y, 0, 0.067))
      },
      [
        [-0.735, 0.224, 0.308],
        [-0.672, 0.221, 0.384],
        [-0.597, 0.21, 0.421],
        [-0.475, 0.202, 0.435],
        [0, 0.2, 0.443],
        [0.475, 0.202, 0.435],
        [0.597, 0.21, 0.421],
        [0.672, 0.221, 0.384],
        [0.735, 0.224, 0.308],
      ],
      -0.011,
      0.005,
    ),
    cavity,
  )
  for (const y of [0.306, 0.326, 0.346, 0.366]) {
    mappedLine(
      tail,
      [
        [-0.42, y],
        [-0.2, y],
        [0, y],
        [0.2, y],
        [0.42, y],
      ],
      -0.012,
      0.0025,
      trim,
    )
  }
  const nose: Surface = (z, y, d) => bumper(true, z < 0 ? -1 : 1)(Math.abs(z), y, d)
  solid(
    'Black valance above splitter',
    sill(
      nose,
      [
        [-0.84, 0.08, 0.089],
        [-0.735, 0.08, 0.101],
        [-0.595, 0.079, 0.103],
        [-0.54, 0.078, 0.09],
        [-0.346, 0.078, 0.089],
        [-0.288, 0.079, 0.106],
        [0, 0.081, 0.106],
        [0.288, 0.079, 0.106],
        [0.346, 0.078, 0.089],
        [0.54, 0.078, 0.09],
        [0.595, 0.079, 0.103],
        [0.735, 0.08, 0.101],
        [0.84, 0.08, 0.089],
      ],
      -0.003,
      0.017,
    ),
    trim,
  )
  for (const side of [-1, 1]) {
    const rear = bumper(false, side)
    mappedLine(
      rear,
      [
        [0.57, 0.682],
        [0.55, 0.601],
        [0.498, 0.554],
        [0.442, 0.529],
        [0.335, 0.518],
        [0.06, 0.517],
      ],
      0.005,
      0.0032,
      trim,
    )
    for (const [z, y, len] of [
      [0.391, 0.604, 0.094],
      [0.609, 0.531, 0.084],
    ] as const) {
      const plug = rounded(
        [
          [z - len * 0.5, y],
          [z - len * 0.38, y + 0.019],
          [z + len * 0.3, y + 0.022],
          [z + len * 0.51, y + 0.008],
          [z + len * 0.48, y - 0.012],
          [z + len * 0.34, y - 0.021],
          [z - len * 0.38, y - 0.015],
        ],
        0.011,
      )
      solid(
        'Rear bumper service plug',
        pressing(plug, rear, [
          [1, 1, -0.004, rubber],
          [0.97, 0.94, 0.007, '#454849'],
        ]),
        machined,
      )
    }
    mappedLine(
      tail,
      [
        [side * 0.54, 0.405],
        [side * 0.585, 0.336],
        [side * 0.655, 0.261],
      ],
      0.006,
      0.008,
      gray,
    )
    mappedLine(
      tail,
      [
        [side * 0.48, 0.4],
        [side * 0.47, 0.337],
        [side * 0.419, 0.269],
      ],
      -0.006,
      0.008,
      trim,
    )
  }
  mappedLine(
    tail,
    [
      [-0.686, 0.263],
      [-0.37, 0.257],
      [0, 0.256],
      [0.37, 0.257],
      [0.686, 0.263],
    ],
    0.006,
    0.008,
    trim,
  )
  for (const z of [-0.081, 0.021])
    mappedLine(
      tail,
      [
        [z, 0.269],
        [z, 0.313],
        [z, 0.349],
      ],
      -0.003,
      0.0064,
      blue,
    )

  function roundel(map: Surface, r: number) {
    const ring: Pair[] = Array.from({ length: 40 }, (_, i) => [
      r * Math.cos((i * Math.PI) / 20),
      r * Math.sin((i * Math.PI) / 20),
    ])
    solid(
      'Enamel roundel bezel',
      pressing(ring, map, [
        [1, 1, 0, alloy],
        [1, 1, 0.004, '#aab2b9'],
        [0.92, 0.92, 0.0055, '#101820'],
      ]),
      optics,
    )
    for (let i = 0; i < 4; i++) {
      const verts: number[] = []
      const color = i % 2 === 0 ? blue : silver
      for (let j = 0; j < 9; j++) {
        const a = ((i + j / 9) * Math.PI) / 2,
          b = a + Math.PI / 18
        verts.push(
          ...map(0, 0, 0.0068),
          ...map(0.71 * r * Math.cos(a), 0.71 * r * Math.sin(a), 0.0068),
          ...map(0.71 * r * Math.cos(b), 0.71 * r * Math.sin(b), 0.0068),
        )
      }
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(verts, 3))
      g.computeVertexNormals()
      color.side = T.DoubleSide
      graphic(g, color)
    }
  }
  roundel((u, v, d) => nose(u, 0.551 + v * 0.61, d + 0.008), 0.038)
  roundel((u, v, d) => tail(u, 0.736 + v, d + 0.006), 0.04)
  for (const [mat, pieces] of graphics) {
    const merged = mergeGeometries(pieces)!
    const mesh = solid('Optical and surface fittings', merged, mat)
    mesh.userData.decal = true
    for (const g of pieces) g.dispose()
  }
  return root
}
