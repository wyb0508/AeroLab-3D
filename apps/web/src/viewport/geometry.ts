import * as T from 'three'

export type Point = [number, number, number]
/** Sections in x, centre y, half width, half height, centre z. */
export type Section = [number, number, number, number, number?]
export const radians = T.MathUtils.degToRad

export function shell(sections: Section[], exponent = 0.84, sides = 32): T.BufferGeometry {
  const vertices: number[] = [],
    indices: number[] = []
  const profile = new T.CatmullRomCurve3(
    sections.map((s) => new T.Vector3(s[0], s[1], s[4] ?? 0)),
    false,
    'catmullrom',
    0.35,
  )
  const widths = new T.CatmullRomCurve3(
    sections.map((s) => new T.Vector3(s[0], s[2], s[3])),
    false,
    'catmullrom',
    0.35,
  )
  const rings = (sections.length - 1) * 5
  const signedPow = (n: number) => Math.sign(n) * Math.abs(n) ** exponent
  for (let i = 0; i <= rings; i++) {
    const center = profile.getPoint(i / rings),
      size = widths.getPoint(i / rings)
    for (let j = 0; j < sides; j++) {
      const phi = (j * Math.PI * 2) / sides
      vertices.push(
        center.x,
        center.y + signedPow(Math.sin(phi)) * Math.max(0.002, size.z),
        center.z + signedPow(Math.cos(phi)) * Math.max(0.002, size.y),
      )
      if (i < rings) {
        const a = i * sides + j,
          b = i * sides + ((j + 1) % sides)
        indices.push(a, a + sides, b + sides, a, b + sides, b)
      }
    }
  }
  for (const end of [0, rings]) {
    const c = profile.getPoint(end / rings),
      k = vertices.length / 3
    vertices.push(c.x, c.y, c.z)
    for (let j = 0; j < sides; j++) {
      const a = end * sides + j,
        b = end * sides + ((j + 1) % sides)
      if (end === 0) indices.push(k, a, b)
      else indices.push(k, b, a)
    }
  }
  return surface(vertices, indices)
}
function surface(vertices: number[], indices: number[]) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}
/** Closed, cambered, inverted section, swept gently aft towards the tips. */
export function foil(span: number, chord: number, sweep = 0.07, tipRise = 0) {
  const vertices: number[] = [],
    indices: number[] = []
  const samples = 42,
    stations = 20
  for (let i = 0; i <= stations; i++) {
    const eta = (2 * i) / stations - 1,
      spanChord = chord * (1 - 0.13 * eta ** 2)
    for (let j = 0; j < samples; j++) {
      const a = (2 * Math.PI * j) / samples,
        t = (1 - Math.cos(a)) / 2
      const thick =
        0.56 * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1036 * t ** 4)
      vertices.push(
        (t - 0.4) * spanChord + sweep * eta ** 2,
        tipRise * eta ** 2 +
          spanChord * (Math.sign(Math.sin(a)) * thick - 0.045 * Math.sin(Math.PI * t)),
        (eta * span) / 2,
      )
      if (i !== stations) {
        const p = i * samples + j,
          q = i * samples + ((j + 1) % samples)
        indices.push(p, p + samples, q + samples, p, q + samples, q)
      }
    }
  }
  for (let j = 1; j < samples - 1; j++) {
    indices.push(0, j, j + 1, stations * samples, stations * samples + j + 1, stations * samples + j)
  }
  return surface(vertices, indices)
}
/** The bevel fits inside the stated thickness along the extrusion axis. */
export function bevel(shape: T.Shape, thickness: number, edge = Math.min(0.0025, thickness * 0.18)) {
  return new T.ExtrudeGeometry(shape, {
    depth: thickness - 2 * edge,
    bevelEnabled: true,
    bevelSize: edge,
    bevelThickness: edge,
    bevelSegments: 2,
    curveSegments: 8,
  }).translate(0, 0, edge)
}
export function planform(points: [number, number][], thickness: number) {
  return bevel(new T.Shape(points.map(([x, z]) => new T.Vector2(x, -z))), thickness).rotateX(
    -Math.PI / 2,
  )
}
export function sidePlate(points: [number, number][], thickness: number) {
  return bevel(new T.Shape(points.map(([x, y]) => new T.Vector2(x, y))), thickness).translate(
    0,
    0,
    -thickness / 2,
  )
}
export function turned(profile: [number, number][], segments = 48) {
  return new T.LatheGeometry(
    profile.map(([radial, axial]) => new T.Vector2(radial, axial)),
    segments,
  )
}
export function rod(a: Point, b: Point, radius: number, flatten = 1) {
  const start = new T.Vector3(...a),
    end = new T.Vector3(...b)
  const dir = end.clone().sub(start),
    half = dir.length() * 0.5,
    rim = Math.min(radius * 0.3, half * 0.2)
  const g = turned(
    [
      [0, -half],
      [radius * 0.78, -half],
      [radius, -half + rim],
      [radius, half - rim],
      [radius * 0.78, half],
      [0, half],
    ],
    12,
  )
  g.scale(1, 1, flatten)
  const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize())
  return g.applyMatrix4(new T.Matrix4().compose(start.lerp(end, 0.5), q, new T.Vector3(1, 1, 1)))
}

/** Closed rounded intake lip, x is the duct axis. Outer and inner surfaces meet behind the mouth. */
export function intake(width: number, height: number, depth: number) {
  const vertices: number[] = [],
    indices: number[] = [],
    sides = 48
  const rings = [
    [depth, 0.92],
    [depth * 0.45, 1],
    [0.004, 1],
    [-0.004, 0.97],
    [-0.004, 0.88],
    [0.007, 0.85],
    [depth, 0.68],
  ]
  rings.forEach(([x, scale], i) => {
    for (let j = 0; j < sides; j++) {
      const angle = (2 * Math.PI * j) / sides,
        c = Math.cos(angle),
        s = Math.sin(angle)
      vertices.push(
        x,
        height * scale * Math.sign(c) * Math.abs(c) ** 0.7,
        width * scale * Math.sign(s) * Math.abs(s) ** 0.7,
      )
      const a = i * sides + j,
        b = i * sides + ((j + 1) % sides)
      const next = ((i + 1) % rings.length) * sides
      indices.push(a, next + j, next + ((j + 1) % sides), a, next + ((j + 1) % sides), b)
    }
  })
  return surface(vertices, indices)
}

/** Curved, slotted carbon endplate. The cut-outs pass through the press-formed panel. */
export function slottedEndplate(
  points: [number, number][],
  thickness: number,
  slots: [number, number, number, number][],
  bend: number,
) {
  const shape = new T.Shape(points.map(([x, y]) => new T.Vector2(x, y)))
  for (const [cx, cy, w, h] of slots) {
    const slot = new T.Path()
    slot.absellipse(cx, cy, w / 2, h / 2, 0.0, Math.PI * 2, true, 0.11)
    shape.holes.push(slot)
  }
  const g = bevel(shape, thickness, Math.min(0.0015, thickness * 0.15)).translate(0, 0, -thickness / 2)
  const pos = g.attributes.position
  const minX = Math.min(...points.map((p) => p[0])),
    span = Math.max(...points.map((p) => p[0])) - minX
  for (let i = 0; i < pos.count; i++)
    pos.setZ(i, pos.getZ(i) + bend * ((pos.getX(i) - minX) / span) ** 2)
  g.computeVertexNormals()
  return g
}
export function pipe(points: Point[], radius: number) {
  return new T.TubeGeometry(
    new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p))),
    40,
    radius,
    10,
    false,
  )
}

/** A closed undertray with two recessed passages and a central skid; the lowest point is y=0. */
export function venturiFloor(length: number, halfWidth: number) {
  const nx = 40,
    nz = 40,
    layer = (nx + 1) * (nz + 1),
    vertices: number[] = [],
    faces: number[] = []
  for (let upper = 0; upper < 2; upper++)
    for (let i = 0; i <= nx; i++) {
      const t = i / nx,
        x = 0.18 + (length - 0.74) * t
      const wide =
        0.42 + 0.58 * T.MathUtils.smoothstep(t, 0, 0.18) - 0.15 * T.MathUtils.smoothstep(t, 0.87, 1)
      const gap =
        0.012 +
        0.064 * (1 - T.MathUtils.smoothstep(t, 0, 0.68)) +
        0.012 * T.MathUtils.smoothstep(t, 0.72, 1)
      for (let j = 0; j <= nz; j++) {
        const z = (2 * j) / nz - 1
        const channel = Math.sin(Math.PI * T.MathUtils.clamp((Math.abs(z) - 0.09) / 0.9, 0, 1)) ** 1.6
        vertices.push(x, gap * channel + upper * 0.028, z * halfWidth * wide)
      }
    }
  function quad(a: number, b: number, c: number, d: number) {
    faces.push(a, b, c, a, c, d)
  }
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const a = i * (nz + 1) + j,
        b = a + nz + 1,
        c = b + 1,
        d = a + 1
      quad(a, b, c, d)
      quad(a + layer, d + layer, c + layer, b + layer)
      if (j === 0) quad(a, a + layer, b + layer, b)
      if (j === nz - 1) quad(d, c, c + layer, d + layer)
      if (i === 0) quad(a, d, d + layer, a + layer)
      if (i === nx - 1) quad(b, b + layer, c + layer, c)
    }
  return surface(vertices, faces)
}
