import * as T from 'three'
import { M4 } from './m4Dimensions.ts'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

type Pair = [number, number]
type Point = [number, number, number]
type Mapping = (u: number, v: number) => Point

// BMW's 2022 customer brochure, p. 5. Stations inferred from the three views.
// X runs from nose to tail, Y is vertical, and the front axle is the origin.
const FRONT = -0.86
const REAR = 3.94
const AXLE = M4.wheelbase
// x, half-width, bonnet/deck height, outer shoulder height
const coachwork = [
  [FRONT, 0.852, 0.555, 0.548],
  [-0.72, 0.925, 0.597, 0.604],
  [-0.48, 0.96, 0.655, 0.692],
  [-0.24, 0.99, 0.71, 0.751],
  [0, 1.007, 0.751, 0.769],
  [0.23, 0.994, 0.788, 0.761],
  [0.47, 0.936, 0.81, 0.752],
  [0.73, 0.896, 0.829, 0.765],
  [1.1, 0.879, 0.834, 0.783],
  [1.65, 0.878, 0.848, 0.812],
  [2.05, 0.897, 0.865, 0.831],
  [2.39, 0.951, 0.887, 0.866],
  [2.73, 0.999, 0.89, 0.885],
  [AXLE, 1.009, 0.884, 0.877],
  [3.17, 0.999, 0.898, 0.857],
  [3.46, 0.971, 0.9, 0.823],
  [3.7, 0.952, 0.908, 0.802],
  [3.85, 0.928, 0.899, 0.793],
  [REAR, 0.872, 0.782, 0.73],
]
// x, roof centre, half-width at the base of the greenhouse
const greenhouse = [
  [0.54, 0.807, 0.718],
  [0.67, 0.837, 0.763],
  [0.83, 0.874, 0.791],
  [1.07, 1.012, 0.798],
  [1.34, 1.168, 0.799],
  [1.53, 1.25, 0.802],
  [1.77, 1.296, 0.803],
  [1.98, M4.height, 0.805],
  [2.22, 1.298, 0.805],
  [2.45, 1.265, 0.801],
  [2.69, 1.201, 0.797],
  [2.95, 1.111, 0.786],
  [3.2, 1.004, 0.771],
  [3.4, 0.906, 0.754],
  [3.53, 0.85, 0.724],
]

// Monotone cubic interpolation preserves the measured envelope between stations.
function sample(rows: number[][], x: number, col: number) {
  let i = 0
  while (i < rows.length - 2 && x > rows[i + 1]![0]!) i++
  const a = rows[i]!,
    b = rows[i + 1]!,
    h = b[0]! - a[0]!
  const slope = (l: number[], r: number[]) => (r[col]! - l[col]!) / (r[0]! - l[0]!)
  const avg = (p: number, q: number) => (p * q <= 0 ? 0 : (2 * p * q) / (p + q))
  const d = slope(a, b),
    p = i ? avg(slope(rows[i - 1]!, a), d) : d
  const q = i + 2 < rows.length ? avg(d, slope(b, rows[i + 2]!)) : d
  const t = T.MathUtils.clamp((x - a[0]!) / h, 0, 1),
    s = 1 - t
  return s * s * (1 + 2 * t) * a[col]! + t * t * (3 - 2 * t) * b[col]! + h * t * s * (s * p - t * q)
}

const width = (x: number) => sample(coachwork, x, 1)
const shoulder = (x: number) => sample(coachwork, x, 3)
const lerp = T.MathUtils.lerp
function sweptX(x: number, z: number, y: number) {
  const shoulderSweep = Math.abs(z) ** 2.5
  const nose =
    0.145 * shoulderSweep +
    0.08 * T.MathUtils.smoothstep(y, 0.38, 0.61) -
    0.018 * Math.exp(-(((y - 0.3) / 0.12) ** 2))
  const tail = 0.11 * shoulderSweep + 0.036 * T.MathUtils.smoothstep(0.65 - y, 0, 0.3)
  return x + Math.exp(-(((x - FRONT) / 0.32) ** 2)) * nose - Math.exp(-(((x - REAR) / 0.25) ** 2)) * tail
}
function deck(x: number, s: number): Point {
  const f = Math.abs(s),
    z = s * width(x)
  const crown = lerp(sample(coachwork, x, 2), shoulder(x), T.MathUtils.smoothstep(f, 0.41, 0.92))
  const edgeDrop = 0.026 * T.MathUtils.smoothstep(f, 0.9, 1)
  const hoodRidge =
    0.014 * Math.exp(-(((f - 0.55) / 0.105) ** 2)) * Math.exp(-(((x + 0.06) / 0.61) ** 2))
  const y = crown - edgeDrop + hoodRidge
  return [sweptX(x, z, y), y, z]
}
const sillHeight = (x: number) => 0.078 + 0.231 * T.MathUtils.smoothstep(x, 3.18, 3.51)
function tyreOpening(x: number, axle: number, radius: number, hub: number) {
  const d = Math.abs(x - axle),
    side = sillHeight(x)
  if (d >= radius + 0.028) return side
  if (d >= radius) return lerp(hub, side, (d - radius) / 0.028)
  return hub + radius * Math.sqrt(1 - (d / radius) ** 2)
}
function arch(x: number) {
  return Math.max(tyreOpening(x, 0, 0.372, M4.frontRadius), tyreOpening(x, AXLE, 0.386, M4.rearRadius))
}
const sideBelt = (x: number) => Math.max(shoulder(x) - 0.062, arch(x) + 0.015)
function sideWall(x: number, y: number, sign: number): Point {
  const bottom = arch(x),
    top = sideBelt(x),
    t = T.MathUtils.clamp((y - bottom) / (top - bottom), 0, 1)
  const doorWaist = Math.exp(-(((x - 1.38) / 0.86) ** 4))
  const tuck = 0.1 * T.MathUtils.smoothstep(x, 3.24, 3.85)
  // The abrupt return behind the front arch is the GT3 fender extraction slot.
  const fenderExit = 0.041 * Math.exp(-(((x - 0.594 - 0.045 * t) / 0.07) ** 4)) * Math.sin(t * Math.PI)
  const sideIntake = 0.027 * Math.exp(-(((x - 2.285 - 0.05 * t) / 0.065) ** 4)) * Math.sin(t * Math.PI)
  const z =
    sign *
    (width(x) -
      (0.013 + tuck) * (1 - t) -
      0.038 * doorWaist * Math.sin(t * Math.PI) -
      fenderExit -
      sideIntake)
  return [sweptX(x, z, y), y, z]
}
function bodySection(x: number): Point[] {
  const pos: Point[] = [0, 0.22, 0.41, 0.52, 0.6, 0.73, 0.85, 0.92, 0.97, 0.993].map((s) => deck(x, s))
  const bottom = arch(x),
    top = sideBelt(x)
  for (const t of [1, 0.74, 0.44, 0.17, 0]) pos.push(sideWall(x, lerp(bottom, top, t), 1))
  const lowerWidth = sideWall(x, bottom, 1)[2]
  // The recessed underside gives both axles genuine hollow arches, including inner walls.
  const sill = sillHeight(x)
  const well = Math.max(0, bottom - sill)
  const floor = 0.068 + 0.34 * T.MathUtils.smoothstep(x, 2.9, 3.92)
  const halfFloor = 0.638
  for (const [z, y] of [
    [lowerWidth - 0.02, bottom - 0.006],
    [halfFloor + 0.014, bottom - 0.006],
    [halfFloor, floor + 0.003 + 0.08 * well],
    [0.48, floor],
    [0, floor],
  ] as Pair[])
    pos.push([sweptX(x, z, y), y, z])
  return [
    ...pos,
    ...pos
      .slice(1, -1)
      .reverse()
      .map(([a, b, c]): Point => [a, b, -c]),
  ]
}
export const m4BodySurface = {
  front: (z: number, y: number): Point => [sweptX(FRONT, z, y), y, z],
  rear: (z: number, y: number): Point => [sweptX(REAR, z, y), y, z],
  deck,
  flank: sideWall,
}

function makeSolid(stations: number[], section: (x: number) => Point[], sculptCaps = false) {
  const verts: number[] = [],
    indices: number[] = [],
    carbonFaces: boolean[] = []
  const sections = stations.map(section),
    ringSize = sections[0]!.length
  for (const ring of sections) for (const point of ring) verts.push(...point)
  function face(a: number, b: number, c: number, carbon = false) {
    indices.push(a, b, c)
    if (sculptCaps) carbonFaces.push(carbon)
  }
  // Refine the planar constrained triangulation first, then bend its vertices onto the
  // fascia. A centre fan folds over the concave recess above the rear diffuser.
  const subdivisions = 12
  const endVertices = [new Map<string, number>(), new Map<string, number>()]
  function endVertex(end: number, y: number, z: number) {
    const key = String(Math.round(y * 1e8)) + ',' + Math.round(z * 1e8),
      lookup = endVertices[end]!
    const existing = lookup.get(key)
    if (existing !== undefined) return existing
    const idx = verts.length / 3
    const x = end === 0 ? stations[0]! : stations.at(-1)!
    verts.push(sweptX(x, z, y), y, z)
    lookup.set(key, idx)
    return idx
  }
  function border(end: number, j: number, k: number) {
    const station = end === 0 ? 0 : stations.length - 1,
      ring = sections[station]!
    const a = ring[j]!,
      next = (j + 1) % ringSize,
      b = ring[next]!
    if (k === 0) return station * ringSize + j
    if (k === subdivisions) return station * ringSize + next
    return endVertex(end, lerp(a[1], b[1], k / subdivisions), lerp(a[2], b[2], k / subdivisions))
  }
  for (let i = 0; i < stations.length - 1; i++)
    for (let j = 0; j < ringSize; j++) {
      const a = i * ringSize + j,
        b = i * ringSize + ((j + 1) % ringSize)
      // The first strip beneath the fender lip starts at vertex 15 on each side.
      const carbon = sculptCaps && j >= 15 && j < ringSize - 15
      if (sculptCaps && i === 0) {
        for (let k = 0; k < subdivisions; k++)
          face(border(0, j, k), border(0, j, k + 1), b + ringSize, carbon)
      } else face(a, b, b + ringSize, carbon)
      if (sculptCaps && i === stations.length - 2) {
        for (let k = 0; k < subdivisions; k++) face(a, border(1, j, k + 1), border(1, j, k), carbon)
      } else face(a, b + ringSize, a + ringSize, carbon)
    }
  for (const end of [0, 1]) {
    const station = end === 0 ? 0 : stations.length - 1,
      ring = sections[station]!,
      base = station * ringSize
    const tris = T.ShapeUtils.triangulateShape(
      ring.map(([, y, z]) => new T.Vector2(y, z)),
      [],
    )
    for (const tri of tris) {
      const [a, b, c] = tri as [number, number, number]
      const cap = (i: number, j: number, k: number) => (end === 0 ? face(i, k, j) : face(i, j, k))
      if (!sculptCaps) {
        cap(base + a, base + b, base + c)
        continue
      }
      const corners = [a, b, c]
      const vertex = (i: number, j: number) => {
        const w = [subdivisions - i - j, i, j]
        for (let k = 0; k < 3; k++) if (w[k] === subdivisions) return base + corners[k]!
        const y = corners.reduce((sum, id, k) => sum + (ring[id]![1] * w[k]!) / subdivisions, 0)
        const z = corners.reduce((sum, id, k) => sum + (ring[id]![2] * w[k]!) / subdivisions, 0)
        return endVertex(end, y, z)
      }
      for (let i = 0; i < subdivisions; i++)
        for (let j = 0; j < subdivisions - i; j++) {
          cap(vertex(i, j), vertex(i + 1, j), vertex(i, j + 1))
          if (i + j < subdivisions - 1) cap(vertex(i + 1, j), vertex(i + 1, j + 1), vertex(i, j + 1))
        }
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(verts, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  if (!sculptCaps) return g
  // A separate colour on each face gives the painted fender lip a clean carbon edge.
  const finished = g.toNonIndexed()
  g.dispose()
  const color: number[] = [],
    uv: number[] = []
  const pos = finished.getAttribute('position'),
    liner = new T.Color('#1e252b')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i)
    color.push(...(carbonFaces[Math.floor(i / 3)] ? liner.toArray() : [1, 1, 1]))
    uv.push((x - FRONT) / (REAR - FRONT), y)
  }
  finished.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  finished.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  return finished
}
function stationList(lo: number, hi: number, step: number, anchors: number[]) {
  const n = Math.ceil((hi - lo) / step)
  const xs = [...Array.from({ length: n + 1 }, (_, i) => lerp(lo, hi, i / n)), ...anchors]
  return Array.from(new Set(xs.map((v) => Number(v.toFixed(6))))).sort((a, b) => a - b)
}

const glassWidth = (x: number) => sample(greenhouse, x, 2)
function canopy(x: number, s: number): Point {
  const f = Math.abs(s),
    z = s * glassWidth(x),
    roof = sample(greenhouse, x, 1)
  const foot = deck(x, z / width(x))[1] - 0.018
  // A relatively flat crown breaks sharply into the side glass at the cant rail.
  const shape = f < 0.67 ? 0.038 * (f / 0.67) ** 2 : 0.038 + 0.962 * ((f - 0.67) / 0.33) ** 1.2
  return [x, lerp(roof, foot, shape), z]
}
// The pillars, roof and glazing share one watertight surface and UV chart. Painting
// them in that chart avoids overlapping skins at the A-pillar and rear quarter.
function greenhouseFinish(geometry: T.BufferGeometry) {
  const [lo, hi] = [0.54, 3.53]
  const uv: number[] = []
  const positions = geometry.getAttribute('position')
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i),
      z = positions.getZ(i)
    uv.push((x - lo) / (hi - lo), 0.5 + (0.5 * z) / glassWidth(x))
  }
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  // Half of each window outline in longitudinal station and normalised lateral position.
  const panes: Pair[][] = [
    [
      [0.675, -0.02],
      [0.685, 0.4],
      [0.733, 0.73],
      [0.788, 0.91],
      [0.828, 0.959],
      [0.9, 0.948],
      [1.14, 0.853],
      [1.4, 0.75],
      [1.539, 0.69],
      [1.556, 0.657],
      [1.509, 0.4],
      [1.482, -0.02],
    ],
    [
      [0.943, 0.971],
      [1.124, 0.898],
      [1.41, 0.788],
      [1.631, 0.724],
      [1.83, 0.714],
      [2.205, 0.716],
      [2.39, 0.737],
      [2.562, 0.79],
      [2.722, 0.881],
      [2.802, 0.944],
      [2.81, 0.958],
      [2.77, 0.969],
      [2.51, 0.979],
      [1.71, 0.989],
      [1.08, 0.991],
      [0.947, 0.986],
    ],
    [
      [2.535, -0.02],
      [2.518, 0.38],
      [2.476, 0.615],
      [2.498, 0.67],
      [2.692, 0.706],
      [3.086, 0.767],
      [3.315, 0.801],
      [3.375, 0.784],
      [3.389, 0.63],
      [3.399, 0.25],
      [3.399, -0.02],
    ],
  ]
  const width = 1024,
    height = 512,
    pixels = new Uint8Array(width * height * 4)
  const paint = [237, 242, 244],
    glazing = [39, 57, 67],
    seam = [18, 23, 28]
  for (let row = 0; row < height; row++) {
    const f = Math.abs((2 * (row + 0.5)) / height - 1)
    const segments = panes.map((pane) => {
      const intersections: number[] = []
      for (let i = 0; i < pane.length; i++) {
        const a = pane[i]!,
          b = pane[(i + 1) % pane.length]!
        if (a[1] > f !== b[1] > f) intersections.push(lerp(a[0], b[0], (f - a[1]) / (b[1] - a[1])))
      }
      return intersections.sort((a, b) => a - b)
    })
    for (let col = 0; col < width; col++) {
      const x = lo + ((hi - lo) * (col + 0.5)) / width
      let tint = paint
      for (let j = 0; j < segments.length; j++) {
        const [start, end] = segments[j]!
        if (start === undefined || end === undefined || x < start || x > end) continue
        const divider = j === 1 && Math.abs(x - (1.98 + 0.12 * (f - 0.72))) < 0.02
        tint = divider || x - start < 0.009 || end - x < 0.009 ? seam : glazing
      }
      const index = (row * width + col) * 4
      pixels[index] = tint[0]!
      pixels[index + 1] = tint[1]!
      pixels[index + 2] = tint[2]!
      pixels[index + 3] = tint === glazing ? 143 : 255
    }
  }
  const map = new T.DataTexture(pixels, width, height, T.RGBAFormat)
  map.colorSpace = T.SRGBColorSpace
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 4
  map.needsUpdate = true
  const finish = new T.MeshPhysicalMaterial({
    map,
    transparent: true,
    metalness: 0.19,
    roughness: 0.25,
    clearcoat: 1,
    clearcoatRoughness: 0.1,
  })
  finish.addEventListener('dispose', () => map.dispose())
  return finish
}
// Fender exits and rear brake ducts are painted on the recessed body itself. This
// keeps their edges attached at all viewing angles, even across the deep creases.
function ductTexture() {
  const width = 1536,
    height = 384
  const data = new Uint8Array(width * height * 4).fill(255)
  function fill(outline: Pair[], hex: number) {
    const low = Math.max(0, Math.floor(Math.min(...outline.map((p) => p[1])) * height))
    const high = Math.min(height, Math.ceil(Math.max(...outline.map((p) => p[1])) * height))
    for (let row = low; row < high; row++) {
      const y = (row + 0.5) / height,
        cross: number[] = []
      for (let j = 0; j < outline.length; j++) {
        const a = outline[j]!,
          b = outline[(j + 1) % outline.length]!
        if (a[1] > y !== b[1] > y) cross.push(lerp(a[0], b[0], (y - a[1]) / (b[1] - a[1])))
      }
      cross.sort((a, b) => a - b)
      for (let i = 0; i + 1 < cross.length; i += 2) {
        const from = Math.ceil(((cross[i]! - FRONT) / (REAR - FRONT)) * width - 0.5)
        const to = Math.ceil(((cross[i + 1]! - FRONT) / (REAR - FRONT)) * width - 0.5)
        for (let col = from; col < to; col++) {
          const k = (row * width + col) * 4
          data[k] = hex >> 16
          data[k + 1] = (hex >> 8) & 255
          data[k + 2] = hex & 255
        }
      }
    }
  }
  fill(
    [
      [2.255, 0.354],
      [2.293, 0.385],
      [2.38, 0.626],
      [2.345, 0.633],
      [2.253, 0.61],
    ],
    0x627079,
  )
  fill(
    [
      [2.292, 0.384],
      [2.317, 0.411],
      [2.378, 0.616],
      [2.355, 0.614],
    ],
    0x242c34,
  )
  fill(
    [
      [0.558, 0.197],
      [0.577, 0.37],
      [0.542, 0.597],
      [0.548, 0.674],
      [0.61, 0.702],
      [0.672, 0.716],
      [0.653, 0.226],
      [0.624, 0.162],
    ],
    0x202831,
  )
  fill(
    [
      [0.585, 0.301],
      [0.584, 0.57],
      [0.57, 0.658],
      [0.588, 0.679],
      [0.615, 0.671],
      [0.609, 0.37],
    ],
    0x505e69,
  )
  for (const [k, tint] of [0x3e99d7, 0x284586, 0xdb3543].entries()) {
    fill(
      [
        [0.59 + k * 0.1, 0.164],
        [0.688 + k * 0.1, 0.164],
        [1.17 + k * 0.1, 0.409],
        [1.106 + k * 0.1, 0.427],
      ],
      tint,
    )
  }
  const texture = new T.DataTexture(data, width, height, T.RGBAFormat)
  texture.colorSpace = T.SRGBColorSpace
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.magFilter = T.LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}
function raised(map: Mapping, y: number, z = 0): Mapping {
  return (u, v) => {
    const p = map(u, v)
    return [p[0], p[1] + y, p[2] + Math.sign(p[2]) * z]
  }
}
function softMat(color: string, roughness = 0.38, metalness = 0.26) {
  return new T.MeshStandardMaterial({ color, roughness, metalness })
}
function patch(outline: Pair[], map: Mapping, steps = 4) {
  const vertices: number[] = []
  const tris = T.ShapeUtils.triangulateShape(
    outline.map((p) => new T.Vector2(...p)),
    [],
  )
  for (const tri of tris) {
    const [a, b, c] = tri.map((k) => outline[k]!) as [Pair, Pair, Pair]
    const vertex = (i: number, j: number) =>
      map(
        a[0] + ((b[0] - a[0]) * i + (c[0] - a[0]) * j) / steps,
        a[1] + ((b[1] - a[1]) * i + (c[1] - a[1]) * j) / steps,
      )
    for (let i = 0; i < steps; i++)
      for (let j = 0; j < steps - i; j++) {
        vertices.push(...vertex(i, j), ...vertex(i + 1, j), ...vertex(i, j + 1))
        if (i + j < steps - 1)
          vertices.push(...vertex(i + 1, j), ...vertex(i + 1, j + 1), ...vertex(i, j + 1))
      }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  g.computeVertexNormals()
  return g
}

/** Closed body and glazing. Surface graphics remain optional for the STL exporter. */
export function buildM4Body(): T.Group {
  const group = new T.Group()
  group.name = 'BMW M4 GT3 · coachwork'
  const white = new T.MeshPhysicalMaterial({
    color: '#edf2f4',
    metalness: 0.29,
    roughness: 0.29,
    clearcoat: 1,
    clearcoatRoughness: 0.16,
  })
  const carbon = softMat('#1a2129', 0.5, 0.18),
    rubber = softMat('#11171e', 0.66, 0.08),
    gunmetal = softMat('#45525e', 0.4, 0.59)
  const optic = new T.MeshPhysicalMaterial({
    color: '#283947',
    roughness: 0.12,
    metalness: 0.56,
    clearcoat: 1,
  })
  const add = (name: string, geo: T.BufferGeometry, mat: T.Material) => {
    const mesh = new T.Mesh(geo, mat)
    mesh.name = name
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
    return mesh
  }
  const details = new Map<T.Material, T.BufferGeometry[]>()
  function detail(mat: T.Material, g: T.BufferGeometry) {
    const bucket = details.get(mat) ?? []
    // Overlay surfaces are thin and include both sides of the car.
    mat.side = T.DoubleSide
    const source = g.index ? g.toNonIndexed() : g
    if (source !== g) g.dispose()
    for (const key of Object.keys(source.attributes))
      if (key !== 'position' && key !== 'normal') source.deleteAttribute(key)
    bucket.push(source)
    details.set(mat, bucket)
  }
  function stroke(mat: T.Material, points: Point[], r: number) {
    const curve = new T.CatmullRomCurve3(
      points.map((p) => new T.Vector3(...p)),
      false,
      'centripetal',
    )
    detail(mat, new T.TubeGeometry(curve, Math.max(8, points.length * 3), r, 6, false))
  }
  const wheelStations: number[] = []
  for (const [cx, r] of [
    [0, 0.372],
    [AXLE, 0.386],
  ] as Pair[]) {
    for (let k = 0; k <= 36; k++) wheelStations.push(cx + r * Math.cos((Math.PI * k) / 36))
    wheelStations.push(cx - r - 0.028, cx + r + 0.028)
  }
  const xbody = stationList(FRONT, REAR, 0.072, [
    ...coachwork.map((r) => r[0]!),
    ...wheelStations,
    0.51,
    0.544,
    0.566,
    0.59,
    0.616,
    0.64,
    0.666,
    0.69,
    0.714,
    2.21,
    2.24,
    2.27,
    2.3,
    2.33,
    2.36,
    2.39,
  ])
  const coachFinish = white.clone()
  coachFinish.vertexColors = true
  const ductMap = ductTexture()
  coachFinish.map = ductMap
  coachFinish.addEventListener('dispose', () => ductMap.dispose())
  add('Closed coachwork with recessed wheel housings', makeSolid(xbody, bodySection, true), coachFinish)
  const xglass = stationList(
    0.54,
    3.53,
    0.06,
    greenhouse.map((r) => r[0]!),
  )
  const canopyGeometry = makeSolid(xglass, (x) => {
    const face: Point[] = [0, 0.25, 0.48, 0.6, 0.67, 0.72, 0.78, 0.84, 0.9, 0.95, 1].map((s) =>
      canopy(x, s),
    )
    // The bottom is buried in the coachwork, closing the cockpit for surface export.
    face.push([x, 0.662, glassWidth(x) * 0.96], [x, 0.662, 0])
    return [
      ...face,
      ...face
        .slice(1, -1)
        .reverse()
        .map(([a, b, c]): Point => [a, b, -c]),
    ]
  })
  const windowShell = add('Makrolon greenhouse', canopyGeometry, greenhouseFinish(canopyGeometry))
  windowShell.userData.glazing = true
  for (const sign of [-1, 1]) {
    const s = (f: number) => f * sign
    const panel = (mat: T.Material, points: Pair[], map: Mapping, n = 5) =>
      detail(mat, patch(points, map, n))
    const flank: Mapping = (x, y) => {
      const p = sideWall(x, y, sign)
      return [p[0], y, p[2] + sign * 0.003]
    }
    // Etched door cut, flush paddle handle, lower rear brake duct, and fender exit gills.
    stroke(
      gunmetal,
      [
        [0.67, 0.752],
        [0.685, 0.64],
        [0.708, 0.33],
        [0.79, 0.195],
        [1.08, 0.173],
        [1.86, 0.175],
        [2.04, 0.23],
        [2.135, 0.47],
        [2.185, 0.66],
        [2.23, 0.813],
      ].map(([x, y]) => flank(x!, y!)),
      0.0037,
    )
    panel(
      carbon,
      [
        [1.94, 0.704],
        [2.079, 0.71],
        [2.09, 0.732],
        [1.964, 0.738],
      ],
      flank,
    )
    const hood: Mapping = (x, f) => {
      const p = deck(x, s(f))
      return [p[0], p[1] + 0.003, p[2]]
    }
    panel(
      carbon,
      [
        [-0.09, 0.355],
        [0.35, 0.366],
        [0.465, 0.544],
        [0.04, 0.562],
      ],
      hood,
      10,
    )
    for (let k = 0; k < 5; k++)
      panel(
        gunmetal,
        [
          [-0.046 + k * 0.073, 0.374],
          [-0.034 + k * 0.073, 0.374],
          [0.045 + k * 0.073, 0.544],
          [0.028 + k * 0.073, 0.544],
        ],
        raised(hood, 0.002),
        3,
      )
    stroke(
      gunmetal,
      [
        [-0.66, 0.5],
        [-0.36, 0.602],
        [0.14, 0.618],
        [0.494, 0.654],
        [0.647, 0.713],
      ].map(([x, f]) => hood(x!, f!)),
      0.0027,
    )
    // Compact GT mirrors on separate aero stalks, ending at the specified 2.040 m envelope.
    const start = new T.Vector3(0.853, 0.846, s(0.775)),
      end = new T.Vector3(0.921, 0.912, s(0.935))
    const dir = end.clone().sub(start)
    const stalk = new T.CylinderGeometry(0.018, 0.024, dir.length(), 12)
    stalk.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize()))
    stalk.translate(...start.lerp(end, 0.5).toArray())
    add('Mirror stalk', stalk, carbon)
    const housing = new T.SphereGeometry(1, 24, 14).scale(0.118, 0.047, 0.081)
    housing.translate(0.93, 0.931, s(M4.width / 2 - 0.081))
    add('GT mirror housing', housing, white)
    const mirror = new T.SphereGeometry(1, 16, 8).scale(0.009, 0.032, 0.058)
    mirror.translate(1.035, 0.933, s(0.942))
    detail(optic, mirror)
  }
  // Merge graphics by material to keep wheel arch and glazing detail inexpensive to render.
  for (const [mat, parts] of details) {
    const geo = mergeGeometries(parts)!
    const mesh = add('Surface trim and lighting', geo, mat)
    mesh.userData.decal = true
    mesh.castShadow = false
    for (const g of parts) g.dispose()
  }
  return group
}
