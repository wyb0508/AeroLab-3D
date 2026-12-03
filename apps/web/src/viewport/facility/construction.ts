import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export type Point = [number, number, number]
const origin: Point = [0, 0, 0]

/** Bake fixed engineering assemblies by finish. Each finish takes a single draw call per cutaway group. */
export class Assembly {
  private buckets = new Map<T.Material, T.BufferGeometry[]>()
  constructor(private target: T.Group) {}
  add(shape: T.BufferGeometry, material: T.Material, pos: Point = origin, angles: Point = origin) {
    const g = shape.index ? shape.toNonIndexed() : shape
    if (g !== shape) shape.dispose()
    for (const attr of Object.keys(g.attributes))
      if (!['position', 'normal', 'uv'].includes(attr)) g.deleteAttribute(attr)
    if (!g.attributes.normal) g.computeVertexNormals()
    if (!g.attributes.uv)
      g.setAttribute('uv', new T.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2))
    g.clearGroups()
    if (angles.some(Boolean))
      g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...angles)))
    g.translate(...pos)
    const batch = this.buckets.get(material)
    if (batch) batch.push(g)
    else this.buckets.set(material, [g])
  }
  panel(pos: Point, size: Point, material: T.Material, r = 0.018, angles: Point = origin) {
    const radius = Math.min(r, ...size.map((x) => x * 0.42))
    this.add(new RoundedBoxGeometry(...size, 1, radius), material, pos, angles)
  }
  face(pos: Point, w: number, h: number, mat: T.Material, angles: Point = origin) {
    this.add(new T.PlaneGeometry(w, h), mat, pos, angles)
  }
  beam(start: Point, end: Point, width: number, depth: number, mat: T.Material) {
    const a = new T.Vector3(...start),
      b = new T.Vector3(...end),
      delta = b.clone().sub(a)
    const g = new RoundedBoxGeometry(
      width,
      delta.length(),
      depth,
      1,
      Math.min(0.015, width * 0.3, depth * 0.3),
    )
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), delta.normalize()))
    this.add(g, mat, a.lerp(b, 0.5).toArray())
  }
  tube(points: Point[], radius: number, mat: T.Material, segments = 20) {
    const path = new T.CatmullRomCurve3(
      points.map((p) => new T.Vector3(...p)),
      false,
      'centripetal',
    )
    this.add(new T.TubeGeometry(path, segments, radius, 10, false), mat)
  }
  /** Turn a machined roller or pipe collar around its local Z spindle. */
  spindle(pos: Point, length: number, radius: number, mat: T.Material, angles: Point = origin) {
    const h = length * 0.5,
      ch = Math.min(0.014, h * 0.36, radius * 0.22)
    const profile = [
      [0, -h],
      [radius - ch, -h],
      [radius, -h + ch],
      [radius, h - ch],
      [radius - ch, h],
      [0, h],
    ]
    const g = new T.LatheGeometry(
      profile.map(([r, y]) => new T.Vector2(r, y)),
      24,
    ).rotateX(Math.PI / 2)
    this.add(g, mat, pos, angles)
  }
  finish() {
    for (const [mat, parts] of this.buckets) {
      const geometry = mergeGeometries(parts)!
      const mesh = new T.Mesh(geometry, mat)
      mesh.receiveShadow = true
      // The facility encloses the key light. Only the vehicle casts into the test section.
      mesh.castShadow = false
      this.target.add(mesh)
      for (const piece of parts) piece.dispose()
    }
    this.buckets.clear()
  }
}

export type DuctStation = [x: number, width: number, height: number, bottom: number, radius: number]
/** Clockwise perimeter around the travel axis in (z, y). */
function opening(station: DuctStation) {
  const [, w, h, b, r] = station
  const rounded = Math.min(r, w * 0.48, h * 0.48)
  const pts: T.Vector2[] = []
  const cy = b + h / 2
  for (const [cz, dy, first] of [
    [w / 2 - rounded, h / 2 - rounded, 0],
    [-w / 2 + rounded, h / 2 - rounded, 90],
    [-w / 2 + rounded, -h / 2 + rounded, 180],
    [w / 2 - rounded, -h / 2 + rounded, 270],
  ]) {
    for (let k = 0; k <= 8; k++) {
      const a = T.MathUtils.degToRad(first + (k * 90) / 8)
      pts.push(new T.Vector2(cz + rounded * Math.cos(a), cy + dy + rounded * Math.sin(a)))
    }
  }
  return pts
}
export function ductSkin(stations: DuctStation[]) {
  const vertices: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  const rings = stations.map(opening),
    n = rings[0].length
  stations.forEach(([x], i) => {
    for (let j = 0; j <= n; j++) {
      const p = rings[i][j % n]
      vertices.push(x, p.y, p.x)
      uv.push(j / n, i / (stations.length - 1))
      if (i > 0 && j > 0) {
        const b = i * (n + 1) + j,
          a = b - (n + 1)
        indices.push(a - 1, b - 1, b, a - 1, b, a)
      }
    }
  })
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}
export function grille(station: DuctStation) {
  const [x, w, h, b] = station,
    pts = opening(station)
  const shape = new T.ShapeGeometry(new T.Shape(pts))
  const uv = shape.getAttribute('uv'),
    pos = shape.getAttribute('position')
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / w + 0.5, (pos.getY(i) - b) / h)
  return shape.rotateY(-Math.PI * 0.5).translate(x, 0, 0)
}

export function stencil(text: string, width = 512) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = 96
  const c = canvas.getContext('2d')!
  c.fillStyle = '#c7d6d7'
  c.font = '600 64px "Arial Narrow", Arial, sans-serif'
  c.textBaseline = 'middle'
  c.fillText(text, 4, 49, width - 8)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return new T.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    opacity: 0.88,
    side: T.DoubleSide,
    toneMapped: false,
  })
}
