import * as T from 'three'
import { buildHall } from './hall'
import { Assembly, ductSkin, grille, stencil, type DuctStation } from './construction'
import { makeFacilityMaterials, type FacilityMaterials } from './materials'

const halfPi = Math.PI / 2
const floorFacing: [number, number, number] = [-halfPi, 0, 0]
const upstream = -4.65,
  downstream = 9.85,
  zWall = 4.98
export const belt = { start: -2.14, end: 8.15, width: 3.62, level: -0.004 }
const halfBelt = belt.width / 2

function duct(m: FacilityMaterials, inlet: boolean, faceLabel: T.Material) {
  const group = new T.Group(),
    b = new Assembly(group)
  const x = inlet ? upstream : downstream,
    sign = inlet ? -1 : 1
  const width = inlet ? 5.4 : 5.9,
    height = inlet ? 3.12 : 3.46
  const station = (offset: number, extraW: number, extraH: number, bottom = 0.045): DuctStation => [
    x + offset * sign,
    width + extraW,
    height + extraH,
    bottom,
    0.38 + extraH * 0.13,
  ]
  // Bellmouth: outer fairing, radiused return into the inner lip, contracting shell and backing grille.
  b.add(
    ductSkin([
      station(2.58, 2.06, 1.19),
      station(1.88, 1.91, 1.04),
      station(1.2, 1.48, 0.82),
      station(0.63, 0.73, 0.38),
      station(0.27, 0.3, 0.17),
      station(0.05, 0.25, 0.12),
    ]),
    m.structure,
  )
  b.add(
    ductSkin([
      station(0.03, 0.24, 0.15),
      station(-0.035, 0.21, 0.135),
      station(-0.085, 0.09, 0.065, 0.072),
      station(-0.086, -0.015, -0.015, 0.115),
      station(-0.047, -0.12, -0.093, 0.16),
      station(0.085, -0.14, -0.1, 0.16),
    ]),
    m.silver,
  )
  b.add(
    ductSkin([
      station(0.078, -0.14, -0.1, 0.16),
      station(0.27, -0.085, -0.055, 0.14),
      station(0.67, 0.22, 0.17, 0.12),
      station(1.15, 0.76, 0.4, 0.095),
      station(1.98, 1.47, 0.77, 0.08),
    ]),
    m.lining,
  )
  for (const [off, w, h] of [
    [0.35, -0.035, -0.015],
    [0.91, 0.45, 0.28],
    [1.7, 1.25, 0.66],
  ]) {
    b.add(ductSkin([station(off, w, h, 0.13), station(off + 0.032, w, h, 0.13)]), m.black)
  }
  b.add(ductSkin([station(2.54, 2.06, 1.19), station(inlet ? 3.98 : 3.64, 2.06, 1.19)]), m.lining)
  const stop = station(1.985, 1.47, 0.77, 0.08)
  b.add(grille(stop), m.honey)
  for (const [offset, w, h] of [
    [0.4, 0.48, 0.24],
    [1.29, 1.55, 0.87],
    [2.36, 2.05, 1.17],
  ]) {
    b.add(
      ductSkin([
        station(offset - 0.055, w + 0.06, h + 0.05),
        station(offset - 0.035, w + 0.1, h + 0.075),
        station(offset + 0.035, w + 0.1, h + 0.075),
        station(offset + 0.055, w + 0.06, h + 0.05),
      ]),
      m.steel,
    )
  }
  for (const side of [-1, 1]) {
    const pz = side * (width / 2 + 0.33)
    b.panel([x + sign * 0.55, 0.37, pz], [0.94, 0.83, 0.5], m.plinth, 0.06)
    b.panel([x + sign * 0.55, 0.09, pz], [1.2, 0.15, 0.72], m.titanium, 0.035)
    b.panel([x + sign * 0.04, 1.38, pz], [0.18, 2.54, 0.41], m.structure, 0.05)
    b.panel([x - sign * 0.07, 1.17, pz], [0.022, 0.92, 0.12], m.black)
    for (let i = 0; i < 9; i++)
      b.panel(
        [x - sign * 0.086, 0.78 + 0.097 * i, pz],
        [0.018, 0.041, 0.073],
        i % 3 === 0 ? m.accent : m.steel,
        0.005,
      )
    b.panel([x - sign * 0.09, 2.46, pz], [0.04, 0.27, 0.054], m.amber)
  }
  b.panel([x + sign * 0.19, height + 0.43, 0], [0.6, 0.36, 2.52], m.plinth, 0.07)
  // Horizontal plaque at the top lip, viewed from the test section.
  b.face([x - sign * 0.122, height + 0.43, 0], 1.98, 0.17, faceLabel, [0, inlet ? halfPi : -halfPi, 0])
  if (inlet) {
    b.panel([x - 0.03, 1.93, -3.075], [0.15, 0.46, 0.78], m.black, 0.035)
    b.panel([x + 0.051, 2.2, -3.075], [0.028, 0.031, 0.58], m.nozzleStatus)
  }
  b.finish()
  return group
}

function wall(m: FacilityMaterials, plate: T.Material) {
  const group = new T.Group(),
    b = new Assembly(group)
  // The local +Z face looks into the test section. Observation rooms have a recessed rear wall.
  b.panel([0, 2.35, -1.64], [20.5, 5.02, 0.19], m.windowRear)
  for (let bay = 0; bay < 6; bay++) {
    const x = (bay - 2.5) * 3.32
    b.panel([x, 0.37, -0.1], [3.3, 0.91, 0.24], m.plinth)
    b.panel([x, 0.93, -0.015], [3.27, 0.18, 0.31], m.steel)
    b.panel([x, 3.24, -0.1], [3.3, 0.58, 0.24], m.perforated)
    b.panel([x, 4.1, -0.16], [3.28, 1.12, 0.24], m.shell)
    b.panel([x, 3.53, 0.004], [3.24, 0.035, 0.11], m.silver)
    if (bay === 1 || bay === 2 || bay === 3) {
      b.panel([x, 1.1, -0.73], [3.23, 0.16, 1.64], m.plinth)
      b.panel([x, 2.89, -0.73], [3.24, 0.11, 1.62], m.plinth)
      b.panel([x - 1.61, 1.98, -0.73], [0.085, 1.82, 1.62], m.structure)
      b.panel([x + 0.12, 2.53, -1.48], [2.52, 0.045, 0.08], m.light)
      if (bay === 2) {
        b.panel([x, 2.12, -1.43], [1.98, 0.89, 0.12], m.black, 0.035)
        b.face([x, 2.12, -1.356], 1.87, 0.77, m.screenSection)
        b.panel([x, 1.28, -0.72], [2.67, 0.098, 0.62], m.steel)
        for (const dx of [-0.82, 0.52]) {
          b.panel([x + dx, 1.4, -0.64], [0.58, 0.17, 0.21], m.black, 0.028, [-0.2, 0, 0])
          b.face([x + dx, 1.42, -0.514], 0.51, 0.13, m.screenArray, [-0.2, 0, 0])
        }
      } else if (bay === 1) {
        for (const dx of [-0.77, 0.2]) {
          b.panel([x + dx, 1.78, -1.28], [0.81, 1.62, 0.33], m.plinth, 0.043)
          for (let j = 0; j < 9; j++) {
            b.panel([x + dx, 2.44 - j * 0.155, -1.073], [0.69, 0.105, 0.057], m.instrument, 0.012)
            b.panel(
              [x + dx - 0.235, 2.45 - j * 0.155, -1.037],
              [0.044, 0.025, 0.014],
              j % 3 === 0 ? m.amber : m.green,
              0.003,
            )
          }
        }
      } else {
        b.panel([x, 1.3, -0.86], [2.75, 0.095, 0.7], m.steel)
        for (const [dx, dy, s] of [
          [-0.71, 1.66, 0.75],
          [0.33, 1.78, 0.95],
        ]) {
          b.panel([x + dx, dy, -0.94], [s, 0.5, 0.092], m.black, 0.032)
          b.face([x + dx, dy, -0.886], s - 0.058, 0.44, m.screenArray)
          b.panel([x + dx, 1.435, -0.96], [0.08, 0.22, 0.095], m.titanium)
        }
      }
      b.panel([x, 1.98, 0.012], [3.1, 1.57, 0.035], m.glass, 0.016)
      for (const sx of [-1.55, 0, 1.55]) b.panel([x + sx, 1.98, 0.046], [0.065, 1.68, 0.085], m.steel)
      for (const y of [1.14, 2.82]) b.panel([x, y, 0.038], [3.21, 0.091, 0.12], m.silver)
      b.panel([x, 1.07, 0.09], [3.24, 0.16, 0.27], m.enamel, 0.022, [-0.12, 0, 0])
    } else {
      b.panel([x, 1.97, -0.045], [3.16, 1.76, 0.22], m.perforated)
      for (const dx of [-0.78, 0, 0.78])
        b.panel([x + dx, 1.97, 0.075], [0.028, 1.7, 0.018], m.structure, 0.004)
    }
    b.panel([x, 4.61, 0.01], [2.91, 0.045, 0.11], m.light)
  }
  for (let i = 0; i <= 6; i++) {
    const x = (i - 3) * 3.32
    b.panel([x, 2.23, 0.14], [0.15, 4.65, 0.39], m.structure)
    b.panel([x, 2.24, 0.361], [0.078, 4.41, 0.055], m.titanium)
    b.panel([x, 0.26, 0.24], [0.41, 0.43, 0.48], m.steel, 0.028)
    b.beam([x, 3.59, 0.24], [x, 4.79, 1.03], 0.15, 0.22, m.steel)
  }
  // Stainless cooling circuits, expansion bends, clamped flanges and hose drops.
  for (let i = 0; i < 2; i++) {
    const y = 0.48 + i * 0.22
    b.tube(
      [
        [-9.65, y, 0.44],
        [-8.98, y, 0.44],
        [-8.65, y + 0.22, 0.44],
        [-8.05, y + 0.22, 0.44],
        [-7.74, y, 0.44],
        [4.8, y, 0.44],
        [5.15, y + 0.08, 0.44],
        [6.12, y + 0.08, 0.44],
        [6.46, y, 0.44],
        [9.58, y, 0.44],
      ],
      0.055,
      i ? m.silver : m.titanium,
      96,
    )
    for (const x of [-9.0, -7.6, -5.4, -2.3, 0.8, 3.8, 6.8, 9.1])
      b.spindle([x, y, 0.44], 0.058, 0.071, i ? m.structure : m.copper, [0, halfPi, 0])
  }
  b.face([-3.29, 3.96, -0.027], 2.18, 0.28, plate)
  for (const x of [6.32, 7.15]) {
    b.panel([x, 1.04, 0.38], [0.76, 2.03, 0.62], m.structure, 0.055)
    b.panel([x, 1.04, 0.711], [0.69, 1.9, 0.047], m.plinth, 0.026)
    for (let j = 0; j < 8; j++) {
      b.panel([x, 1.82 - 0.112 * j, 0.746], [0.52, 0.074, 0.025], m.instrument, 0.009)
      b.panel(
        [x - 0.18, 1.82 - 0.112 * j, 0.763],
        [0.038, 0.022, 0.013],
        j % 3 === 0 ? m.amber : m.green,
        0.005,
      )
    }
    b.panel([x, 0.51, 0.748], [0.52, 0.43, 0.034], m.perforated)
    b.panel([x + 0.255, 0.82, 0.78], [0.035, 0.14, 0.05], m.silver)
  }
  b.finish()
  return group
}

function gantry(m: FacilityMaterials) {
  const group = new T.Group(),
    b = new Assembly(group)
  for (const z of [-3.65, 3.65]) {
    b.panel([2.75, 4.71, z], [20.3, 0.23, 0.2], m.structure)
    b.panel([2.75, 4.56, z], [20.3, 0.07, 0.31], m.steel)
    for (const x of [-5.44, -2.12, 1.2, 4.52, 7.84, 11.16]) {
      b.panel([x, 4.36, z], [2.54, 0.12, 0.26], m.structure)
      b.panel([x, 4.284, z], [2.38, 0.045, 0.176], m.light)
    }
  }
  for (const x of [-5.4, -2.1, 1.2, 4.55, 7.85, 11.15]) {
    b.panel([x, 4.86, 0], [0.13, 0.19, 9.65], m.structure)
    b.panel([x, 5.2, 0], [0.14, 0.12, 9.68], m.steel)
    for (let j = 0; j < 8; j++) {
      const z = -4.8 + 1.2 * j
      b.beam([x, j % 2 ? 5.2 : 4.86, z], [x, j % 2 ? 4.86 : 5.2, z + 1.2], 0.059, 0.052, m.structure)
    }
  }
  // Parked traversing pitot / optical head over the outer edge of the belt.
  const x = 3.68
  b.panel([x, 4.46, 0], [0.32, 0.33, 7.65], m.steel)
  b.panel([x, 4.257, 0], [0.22, 0.093, 7.4], m.black)
  b.panel([x, 4.16, -1.64], [0.49, 0.19, 0.52], m.accent)
  b.tube(
    [
      [x, 4.1, -1.64],
      [x, 2.86, -1.64],
    ],
    0.044,
    m.titanium,
    2,
  )
  b.panel([x, 2.78, -1.64], [0.27, 0.2, 0.21], m.plinth, 0.035)
  b.spindle([x - 0.18, 2.78, -1.64], 0.19, 0.056, m.silver, [0, halfPi, 0])
  b.spindle([x - 0.285, 2.78, -1.64], 0.025, 0.034, m.green, [0, halfPi, 0])
  b.spindle([x, 2.656, -1.64], 0.044, 0.047, m.silver, [halfPi, 0, 0])
  b.spindle([x, 2.628, -1.64], 0.012, 0.03, m.laser, [halfPi, 0, 0])
  b.finish()
  return group
}

function groundworks(m: FacilityMaterials) {
  const group = new T.Group(),
    b = new Assembly(group),
    cx = (belt.start + belt.end) * 0.5
  b.face([2.5, -0.099, 0], 48, 38.4, m.deck, floorFacing)
  b.panel([cx, -0.12, 0], [belt.end - belt.start + 0.58, 0.2, belt.width + 0.58], m.black, 0.05)
  for (const side of [-1, 1]) {
    const z = side * (halfBelt + 0.13)
    b.panel([cx, -0.039, z], [belt.end - belt.start + 0.42, 0.07, 0.24], m.titanium)
    b.face([3.5, -0.0013, z], 11, 0.115, side < 0 ? m.rulerLeft : m.rulerRight, floorFacing)
    b.panel(
      [cx, -0.02, side * (halfBelt + 0.27)],
      [belt.end - belt.start + 0.74, 0.065, 0.04],
      m.structure,
    )
    b.face([2.5, -0.096, side * 2.86], 21, 0.23, m.grate, floorFacing)
    b.face([2.65, -0.095, side * 3.08], 19.8, 0.032, m.accent, floorFacing)
    for (const x of [-2.4, 7.75]) b.face([x, -0.094, side * 2.27], 1.05, 0.15, m.hazard, floorFacing)
    for (let x = -2.25; x < 8.55; x += 0.75) {
      b.spindle([x, -0.003, side * (halfBelt + 0.225)], 0.012, 0.018, m.black, [halfPi, 0, 0])
    }
  }
  // Laser line projector parked at the outside rail of the rolling road.
  b.face([3.68, -0.0018, -1.64], 0.22, 0.007, m.laser, floorFacing)
  b.face([3.68, -0.0017, -1.64], 0.007, 0.22, m.laser, floorFacing)
  for (const x of [belt.start - 0.14, belt.end + 0.14]) {
    b.spindle([x, -0.169, 0], belt.width + 0.06, 0.162, m.steel)
    for (const side of [-1, 1]) {
      b.spindle([x, -0.169, side * (halfBelt + 0.045)], 0.087, 0.174, m.plinth)
      b.spindle([x, -0.169, side * (halfBelt + 0.108)], 0.045, 0.109, m.silver)
    }
    b.panel([x + (x < 0 ? -0.15 : 0.15), -0.051, 0], [0.072, 0.06, belt.width + 0.55], m.structure)
  }
  b.finish()
  return group
}

export function buildFacility() {
  const m = makeFacilityMaterials()
  for (const mat of [m.honey, m.silver, m.steel, m.black, m.structure, m.lining]) mat.side = T.DoubleSide
  const tags = [
    stencil('CONTRACTION'),
    stencil('COLLECTOR'),
    stencil('CONTROL ROOM'),
    stencil('TEST SECTION'),
    stencil('SERVICE ACCESS'),
  ]
  const inlet = duct(m, true, tags[0]),
    outlet = duct(m, false, tags[1])
  const far = wall(m, tags[2]),
    near = wall(m, tags[3])
  far.position.set(2.75, 0, -zWall)
  near.position.set(2.75, 0, zWall)
  near.rotation.y = Math.PI
  const overhead = gantry(m),
    floor = groundworks(m)
  const root = new T.Group()
  const hall = buildHall(m, tags[4])
  root.add(inlet, outlet, far, near, overhead, floor, ...Object.values(hall))
  const screen = document.createElement('canvas')
  screen.width = 384
  screen.height = 192
  const speedTexture = new T.CanvasTexture(screen)
  speedTexture.colorSpace = T.SRGBColorSpace
  speedTexture.anisotropy = 4
  const screenMat = new T.MeshBasicMaterial({ map: speedTexture, toneMapped: false })
  const digital = new T.Mesh(new T.PlaneGeometry(0.68, 0.366), screenMat)
  digital.position.set(upstream + 0.051, 1.94, -3.075)
  digital.rotation.y = halfPi
  inlet.add(digital)
  function setSpeed(wind: number) {
    m.nozzleStatus.emissive.set(wind > 0 ? '#99cb86' : '#bc925d')
    m.nozzleStatus.emissiveIntensity = wind > 0 ? 1.4 : 0.32
    const c = screen.getContext('2d')!
    c.fillStyle = '#111f26'
    c.fillRect(0, 0, 384, 192)
    c.fillStyle = '#a6b9b8'
    c.font = '600 27px monospace'
    c.fillText('NOZZLE   /   U∞', 18, 36)
    c.fillStyle = wind > 0 ? '#c3eacb' : '#bdc7bc'
    c.font = '600 93px monospace'
    c.fillText((wind / 3.6).toFixed(1), 12, 141)
    c.fillStyle = '#acc3c1'
    c.font = '25px monospace'
    c.fillText('m/s', 278, 138)
    c.fillStyle = '#508583'
    c.fillRect(18, 163, 350 * Math.min(1, wind / 400), 7)
    speedTexture.needsUpdate = true
  }
  function dispose() {
    root.traverse((obj) => {
      if (obj instanceof T.Mesh) obj.geometry.dispose()
    })
    const all = [...Object.values(m), ...tags, screenMat]
    const maps = new Set(all.map((material) => material.map))
    for (const map of maps) map?.dispose()
    for (const mat of all) mat.dispose()
  }
  return { root, inlet, outlet, far, near, overhead, floor, hall, setSpeed, dispose }
}
