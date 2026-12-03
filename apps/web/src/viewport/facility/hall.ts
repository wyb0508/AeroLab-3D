import * as T from 'three'
import { Assembly } from './construction'
import type { FacilityMaterials } from './materials'

/** Outer service hall continues behind the acoustic test cell. +Z faces inward locally. */
function bulkhead(m: FacilityMaterials, doorLabel: T.Material) {
  const group = new T.Group(),
    b = new Assembly(group)
  b.panel([0, 3.04, -0.31], [22.3, 6.34, 0.5], m.plinth)
  for (let i = -3; i <= 3; i++) {
    const x = i * 3.1
    b.panel([x, 1.49, -0.016], [3.03, 2.98, 0.16], Math.abs(i) === 2 ? m.structure : m.lining, 0.024)
    b.panel([x, 3.52, -0.022], [3.03, 0.95, 0.15], m.perforated)
    b.panel([x, 5.0, -0.026], [3.03, 1.93, 0.15], m.enamel, 0.026)
    b.panel([x - 1.53, 3.1, 0.08], [0.1, 6.15, 0.35], m.steel)
    b.panel([x, 3.02, 0.11], [3.04, 0.062, 0.16], m.silver)
    b.panel([x, 5.9, 0.17], [2.67, 0.12, 0.29], m.structure)
    b.panel([x, 5.831, 0.24], [2.48, 0.033, 0.21], m.light)
  }
  for (const side of [-1, 1]) {
    const x = side * 5.96
    // Personnel access and protected dock threshold supply a recognisable human scale.
    b.panel([x, 1.25, 0.11], [1.36, 2.64, 0.22], m.black, 0.06)
    b.panel([x, 1.21, 0.235], [1.19, 2.41, 0.1], m.steel, 0.038)
    b.panel([x, 1.67, 0.303], [0.62, 0.68, 0.066], m.plinth, 0.055)
    b.panel([x, 1.67, 0.346], [0.51, 0.56, 0.023], m.windowRear, 0.044)
    b.panel([x + 0.4, 0.99, 0.34], [0.055, 0.32, 0.085], m.titanium, 0.015)
    b.panel([x + 0.34, 1.02, 0.398], [0.17, 0.041, 0.035], m.silver)
    b.panel([x, 2.78, 0.139], [1.46, 0.25, 0.092], m.black)
    b.face([x, 2.78, 0.195], 1.31, 0.15, doorLabel)
    b.panel([x + 0.78, 1.21, 0.151], [0.16, 0.32, 0.12], m.black)
    b.panel([x + 0.78, 1.31, 0.225], [0.084, 0.045, 0.034], m.green)
    for (const q of [-0.91, 0.91]) {
      b.spindle([x + q, 0.39, 0.64], 0.82, 0.066, m.accent, [Math.PI / 2, 0, 0])
      b.spindle([x + q, 0.66, 0.64], 0.092, 0.067, m.black, [Math.PI / 2, 0, 0])
    }
    for (const y of [3.88, 4.14]) {
      b.tube(
        [
          [x - 1.9, y, 0.2],
          [x + 1.9, y, 0.2],
        ],
        0.044,
        m.titanium,
        2,
      )
      for (const dx of [-1.52, 0, 1.52])
        b.spindle([x + dx, y, 0.2], 0.055, 0.062, m.copper, [0, Math.PI / 2, 0])
    }
  }
  b.finish()
  return group
}
function corridor(m: FacilityMaterials) {
  const group = new T.Group(),
    b = new Assembly(group)
  b.panel([2.3, 2.98, -0.21], [22.18, 6.27, 0.38], m.plinth)
  for (let i = 0; i < 7; i++) {
    const x = -7.3 + i * 3.2
    b.panel([x, 1.22, 0.035], [3.12, 2.48, 0.14], m.structure)
    b.panel([x, 3.1, 0.047], [3.12, 1.13, 0.16], m.perforated)
    b.panel([x, 4.86, 0.02], [3.12, 2.24, 0.13], m.shell)
    b.panel([x - 1.6, 3.12, 0.2], [0.11, 6.23, 0.27], m.steel)
    b.panel([x, 2.55, 0.136], [3.12, 0.036, 0.045], m.accent)
    b.panel([x, 5.85, 0.234], [2.56, 0.054, 0.17], m.light)
  }
  b.finish()
  return group
}
function roof(m: FacilityMaterials) {
  const group = new T.Group(),
    b = new Assembly(group)
  // Insulated ceiling panels, service spine and recessed acoustic baffles above the traverse.
  b.panel([2.4, 6.3, 0], [22.16, 0.23, 22.2], m.plinth)
  for (let i = 0; i < 7; i++) {
    const x = -7.16 + i * 3.16
    for (const s of [-1, 1]) {
      b.panel([x, 6.14, 5.27 * s], [3.07, 0.19, 10.47], m.enamel, 0.035)
      b.panel([x, 5.999, s * 2.1], [2.65, 0.09, 1.12], m.perforated, 0.018)
      b.panel([x, 5.99, s * 5.23], [3.06, 0.11, 0.17], m.steel)
      b.panel([x, 5.91, s * 6.35], [2.56, 0.14, 0.23], m.structure)
      b.panel([x, 5.82, s * 6.35], [2.43, 0.042, 0.145], m.light)
    }
    b.panel([x - 1.57, 5.99, 0], [0.135, 0.21, 21.7], m.titanium)
  }
  b.finish()
  return group
}
export function buildHall(m: FacilityMaterials, doorLabel: T.Material) {
  const upstream = bulkhead(m, doorLabel),
    downstream = bulkhead(m, doorLabel)
  upstream.position.x = -8.56
  upstream.rotation.y = Math.PI / 2
  downstream.position.x = 13.45
  downstream.rotation.y = -Math.PI / 2
  const far = corridor(m),
    near = corridor(m)
  far.position.z = -10.96
  near.position.set(4.6, 0, 10.96)
  near.rotation.y = Math.PI
  const ceiling = roof(m)
  return { upstream, downstream, far, near, ceiling }
}
