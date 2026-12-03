import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { foil, radians, turned } from './geometry'
import { M4 } from './m4Dimensions'

type XY = [number, number]

function metal(color: number, roughness: number, metalness: number) {
  return new T.MeshStandardMaterial({ color, roughness, metalness })
}

function mount(group: T.Group, name: string, geometry: T.BufferGeometry, material: T.Material) {
  // The viewport's wire overlay assigns barycentric coordinates by vertex ID.
  const triangles = geometry.index ? geometry.toNonIndexed() : geometry
  if (triangles !== geometry) geometry.dispose()
  const mesh = new T.Mesh(triangles, material)
  mesh.name = name
  mesh.castShadow = mesh.receiveShadow = true
  group.add(mesh)
  return mesh
}

function plate(shape: T.Shape, thickness: number) {
  return new T.ExtrudeGeometry(shape, {
    depth: thickness, bevelEnabled: false, curveSegments: 10,
  }).translate(0, 0, -thickness / 2)
}

function polygon(points: XY[]) {
  return new T.Shape(points.map(([x, y]) => new T.Vector2(x, y)))
}

/** The half outline runs from the nose towards the tail. Bottom face is at y=0. */
function undertray(halfOutline: XY[], thickness: number) {
  const outline = [...halfOutline, ...halfOutline.slice().reverse().map(([x, z]): XY => [x, -z])]
  return plate(polygon(outline), thickness).rotateX(Math.PI / 2).translate(0, thickness / 2, 0)
}

function annulus(profile: XY[], segments = 64) {
  // Counter-clockwise radial/axial profile, closed around the hollow bore.
  return turned([...profile, profile[0]], segments).rotateX(Math.PI / 2)
}

function splitSpokes(faceZ: number) {
  const outline = new T.Shape()
  outline.moveTo(0.039, -0.020)
  outline.quadraticCurveTo(0.100, -0.025, 0.212, -0.060)
  outline.lineTo(0.218, -0.045)
  outline.quadraticCurveTo(0.160, -0.026, 0.127, -0.002)
  outline.quadraticCurveTo(0.161, 0.012, 0.219, 0.032)
  outline.lineTo(0.213, 0.048)
  outline.quadraticCurveTo(0.102, 0.023, 0.039, 0.023)
  outline.closePath()
  const spoke = plate(outline, 0.013)
  const positions = spoke.getAttribute('position')
  for (let i = 0; i < positions.count; i++) {
    const r = Math.hypot(positions.getX(i), positions.getY(i))
    positions.setZ(i, positions.getZ(i) + faceZ - 0.039 * (0.224 - r) / 0.185)
  }
  spoke.computeVertexNormals()
  const branches = Array.from({ length: 5 }, (_, i) => spoke.clone().rotateZ(i * Math.PI * 2 / 5))
  const all = mergeGeometries(branches)!
  spoke.dispose()
  for (const g of branches) g.dispose()
  return all
}

export function buildM4RunningGear() {
  const carbon = metal(0x24292c, 0.50, 0.25)
  const rubber = metal(0x262627, 0.89, 0)
  const wheelMetal = metal(0x34383b, 0.35, 0.78)
  const steel = metal(0x898b8b, 0.43, 0.78)
  const hubMetal = metal(0x777470, 0.33, 0.85)
  const uprightMetal = metal(0x202528, 0.39, 0.56)
  const wheels: T.Group[] = []
  const brakes = new T.Group()
  brakes.name = 'Upright-mounted brake calipers'

  for (const front of [true, false]) {
    const x = front ? 0 : M4.wheelbase
    const track = front ? M4.frontTrack : M4.rearTrack
    const radius = front ? M4.frontRadius : M4.rearRadius
    const tread = (front ? M4.frontTyreWidth : M4.rearTyreWidth) / 2
    const bead = (front ? 12.5 : 13) * 0.0254 / 2
    const rim = M4.rimDiameter / 2
    const shoulder = Math.min(bead + 0.008, (M4.width - track) / 2)
    for (const side of [-1, 1]) {
      const wheel = new T.Group()
      wheel.name = (front ? 'Front' : 'Rear') + (side < 0 ? ' right wheel' : ' left wheel')
      wheel.position.set(x, radius, side * track / 2)
      wheel.userData.radiusM = radius
      wheels.push(wheel)
      const face = new T.Group()
      if (side < 0) face.rotation.y = Math.PI
      wheel.add(face)

      mount(face, 'Racing slick', annulus([
        [rim - 0.003, -bead], [rim + 0.010, -bead - 0.002],
        [radius * 0.86, -shoulder], [radius - 0.017, -tread], [radius - 0.004, -tread + 0.010],
        [radius, -tread + 0.022], [radius, tread - 0.022], [radius - 0.004, tread - 0.010],
        [radius - 0.017, tread], [radius * 0.86, shoulder], [rim + 0.010, bead + 0.002],
        [rim - 0.003, bead],
      ]), rubber)
      mount(face, '18-inch alloy rim', annulus([
        [rim - 0.020, -bead], [rim + 0.003, -bead], [rim + 0.003, -bead + 0.008],
        [rim - 0.005, -bead + 0.015], [rim - 0.005, bead - 0.015],
        [rim + 0.003, bead - 0.008], [rim + 0.003, bead], [rim - 0.015, bead],
        [rim - 0.021, bead - 0.017], [rim - 0.022, -bead + 0.018],
      ]), wheelMetal)

      const brakeZ = bead - 0.076
      const disc = 0.195
      for (const offset of [-0.012, 0.012]) {
        mount(face, 'Vented brake disc face', annulus([
          [0.106, brakeZ + offset - 0.006], [disc, brakeZ + offset - 0.006],
          [disc, brakeZ + offset + 0.006], [0.106, brakeZ + offset + 0.006],
        ]), steel)
      }
      mount(face, 'Brake disc bell', annulus([
        [0.035, brakeZ - 0.022], [0.122, brakeZ - 0.022], [0.122, brakeZ + 0.002],
        [0.096, brakeZ + 0.006], [0.079, brakeZ + 0.025], [0.035, brakeZ + 0.025],
      ]), hubMetal)
      mount(face, 'Five pairs of BBS spokes', splitSpokes(bead - 0.018), wheelMetal)
      const lock = new T.CylinderGeometry(0.043, 0.046, 0.041, 6).rotateX(Math.PI / 2)
      mount(face, 'Centre-lock nut', lock, hubMetal).position.z = bead - 0.044
      const end = new T.CylinderGeometry(0.026, 0.026, 0.009, 32).rotateX(Math.PI / 2)
      mount(face, 'Axle cap', end, uprightMetal).position.z = bead - 0.021

      const caliper = new T.Shape()
      caliper.moveTo(0.157, -0.079)
      caliper.quadraticCurveTo(0.182, -0.082, 0.197, -0.045)
      caliper.quadraticCurveTo(0.212, 0.006, 0.197, 0.047)
      caliper.quadraticCurveTo(0.181, 0.082, 0.152, 0.079)
      caliper.lineTo(0.141, 0.052)
      caliper.quadraticCurveTo(0.159, 0.001, 0.143, -0.052)
      caliper.closePath()
      const caliperMesh = mount(brakes, 'Fixed brake caliper', plate(caliper, 0.059), hubMetal)
      caliperMesh.position.set(x, radius, side * (track / 2 + brakeZ))
      if (!front) caliperMesh.rotation.z = Math.PI
    }
  }

  const splitter = new T.Group()
  mount(splitter, 'Front splitter', undertray([
    [M4.splitterTipX, 0.47], [-0.925, 0.68], [-0.888, 0.84], [-0.806, 0.939],
    [-0.684, 0.991], [-0.548, 1.003], [-0.397, 0.996], [-0.351, 0.962],
    [-0.357, 0.770], [-0.281, 0.697], [-0.204, 0.645],
  ], 0.022), carbon)

  const floor = new T.Group()
  mount(floor, 'Flat underfloor with wheel cut-outs', undertray([
    [-0.43, 0.64], [-0.32, 0.666], [0.29, 0.672], [0.382, 0.747], [0.425, 0.92],
    [0.524, 0.965], [2.421, 0.965], [2.504, 0.934], [2.562, 0.704],
    [2.667, 0.665], [2.967, 0.665],
  ], 0.023), carbon)

  const diffuser = new T.Group()
  const rampLength = 0.944
  mount(diffuser, 'Diffuser ramp', undertray([
    [0, 0.667], [0.27, 0.670], [0.49, 0.705], [0.65, 0.739], [rampLength, 0.740],
  ], 0.015), carbon)
  const strakes = new T.Group()
  diffuser.add(strakes)
  const baselineSlope = Math.tan(radians(9))
  for (const z of [-0.71, -0.276, 0.276, 0.71]) {
    const outer = Math.abs(z) > 0.5
    const start = outer ? 0.47 : 0.17
    const shape = polygon([
      [start, 0], [start + 0.09, -0.018], [rampLength - 0.04, -0.119],
      [rampLength, -0.114], [rampLength, 0.003], [start, 0.003],
    ])
    mount(strakes, 'Diffuser strake', plate(shape, 0.008), carbon).position.z = z
  }

  const rearWing = new T.Group()
  const pivotX = M4.rearTipX - 0.250
  const pivotY = 1.201
  // A single main plane hangs from the upper surface on two swan-neck mounts.
  for (const side of [-1, 1]) {
    const stay = new T.Shape()
    stay.moveTo(3.436, 0.858)
    stay.lineTo(3.528, 1.188)
    stay.quadraticCurveTo(3.555, 1.303, 3.625, 1.303)
    stay.lineTo(3.786, 1.303)
    stay.quadraticCurveTo(3.842, 1.294, 3.854, 1.258)
    stay.lineTo(3.869, 1.208)
    stay.lineTo(3.820, 1.203)
    stay.lineTo(3.807, 1.241)
    stay.quadraticCurveTo(3.798, 1.259, 3.764, 1.261)
    stay.lineTo(3.679, 1.261)
    stay.quadraticCurveTo(3.647, 1.260, 3.645, 1.195)
    stay.lineTo(3.649, 0.989)
    stay.quadraticCurveTo(3.647, 0.922, 3.694, 0.892)
    stay.lineTo(3.678, 0.857)
    stay.closePath()
    mount(rearWing, 'Swan-neck wing mount', plate(stay, 0.016), uprightMetal).position.z = side * 0.387
  }
  const wingSection = new T.Group()
  wingSection.position.set(pivotX, pivotY, 0)
  rearWing.add(wingSection)
  const wing = mount(wingSection, 'Single inverted rear aerofoil', foil(1.812, 0.412, 0.008, 0.002), carbon)
  wing.rotation.z = radians(5)
  for (const side of [-1, 1]) {
    const tip = new T.Shape()
    tip.moveTo(-0.154, 0.041)
    tip.quadraticCurveTo(-0.171, 0.042, -0.171, 0.025)
    tip.lineTo(-0.171, -0.143)
    tip.quadraticCurveTo(-0.169, -0.173, -0.135, -0.174)
    tip.lineTo(0.034, -0.174)
    tip.quadraticCurveTo(0.074, -0.174, 0.113, -0.150)
    tip.lineTo(0.238, -0.070)
    tip.quadraticCurveTo(0.250, -0.063, 0.250, -0.046)
    tip.lineTo(0.250, 0.028)
    tip.quadraticCurveTo(0.250, 0.041, 0.236, 0.041)
    tip.closePath()
    mount(wingSection, 'Rear wing endplate', plate(tip, 0.009), carbon).position.z = side * 0.9055
  }

  function pose(clearanceMm: number, wingAngleDeg: number, diffuserAngleDeg: number) {
    const ride = clearanceMm / 1000
    floor.position.y = ride
    splitter.position.y = ride + 0.006
    diffuser.position.set(2.949, ride + 0.003, 0)
    diffuser.rotation.z = radians(diffuserAngleDeg)
    strakes.scale.y = (0.018 + Math.tan(diffuser.rotation.z)) / (0.018 + baselineSlope)
    rearWing.position.y = ride - M4.referenceClearanceMm / 1000
    wingSection.rotation.z = radians(wingAngleDeg - 5)
  }
  pose(M4.referenceClearanceMm, 5, 9)
  return { wheels, brakes, splitter, rearWing, floor, diffuser, pose }
}
