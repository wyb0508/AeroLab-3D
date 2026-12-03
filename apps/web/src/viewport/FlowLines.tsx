import { useMemo } from 'react'
import { FlowRibbons } from './FlowRibbons'
import * as T from 'three'
import type { TunnelSetup } from '../engine'
import { M4 } from './m4Dimensions'

/** Schematic stream paths around a parametric envelope. No CFD volume field is implied. */
export function FlowLines({
  setup,
  animate,
  enabled,
  active,
}: {
  setup: TunnelSetup
  animate: boolean
  enabled: boolean
  active: boolean
}) {
  const v = setup.vehicle,
    yaw = setup.boundary.yawDeg
  const freestream = setup.boundary.windKmh / 3.6
  const paths = useMemo(() => {
    const traces: number[][] = []
    const L = v.wheelbaseM,
      h = v.rideHeightMm / 1000,
      sweep = Math.tan(T.MathUtils.degToRad(yaw))
    const isM4 = v.model === 'bmw-m4-gt3'
    const span = isM4 ? M4.width / 2 : Math.max(
      1.03 * Math.sqrt(v.frontalAreaM2 / 1.5),
      setup.installed.frontWing ? v.frontWing.spanM / 2 : 0,
    )
    const smooth = (a: number, b: number, x: number) => T.MathUtils.smoothstep(x, a, b)
    for (let line = 0; line < 27; line++) {
      const overhead = line >= 16,
        side = line % 2 === 0 ? -1 : 1
      const row = Math.floor(line / 2)
      const baseZ = overhead ? (line - 21) * 0.196 : side * (0.4 + 0.105 * row)
      const baseY = overhead ? 0.43 + 0.032 * ((line - 16) % 4) : 0.13 + (row % 4) * 0.095
      const trace: number[] = []
      for (let j = 0; j <= 140; j++) {
        const x = -5.2 + ((L + 11.2) * j) / 140
        const encounter = smooth(-2.85, -0.85, x) * (1 - smooth(L + 0.47, L + 3.8, x))
        let z = baseZ + sweep * (x - L * 0.42) * (1 - encounter * 0.85)
        let y = baseY
        if (overhead && isM4) {
          const nose = smooth(-2.0, -0.84, x)
          const roof = smooth(0.25, 1.18, x) * (1 - smooth(2.42, 3.18, x))
          const wing = setup.installed.rearWing ? smooth(2.75, 3.55, x) : 0
          const wake = 1 - smooth(M4.rearTipX, M4.rearTipX + 2.3, x)
          y += nose * wake * (0.48 + h + 0.51 * roof + 0.47 * wing)
        } else if (overhead) {
          // Streamlines above wheel tracks clear the tyre crown at both axles.
          const wheelTrack = Math.abs(baseZ) > 0.48
          const arch = 0.24 + 0.43 * Math.exp(-(((x - L * 0.49) / (L * 0.32)) ** 2))
          const wheelCrown = wheelTrack
            ? 0.4 * (Math.exp(-((x / 0.66) ** 2)) + Math.exp(-(((x - L) / 0.65) ** 2)))
            : 0
          y += encounter * (arch + h + wheelCrown + 0.32 * Math.exp(-(((x - L - 0.2) / 0.65) ** 2)))
          z += side * 0.07 * encounter
        } else {
          z += side * (span + 0.07 + 0.053 * row - Math.abs(baseZ)) * encounter
          y += encounter * 0.033 * Math.sin((x + 1) * 1.9 + row * 0.39)
        }
        if (x > L + 0.6) {
          const wake = smooth(L + 0.6, L + 1.7, x) * Math.exp(-0.35 * (x - L))
          y += 0.075 * wake * Math.sin(x * 3.4 + line * 0.71)
          z += 0.068 * wake * Math.cos(x * 3.4 + line * 0.71)
        }

        // Illustrative local speed envelope. OpenFOAM streamlines use the stored RK4/U samples.
        const wake = smooth(L + 0.25, L + 1.2, x) * Math.exp(-Math.max(0, x - L - 1.2) / 3.5)
        const speedRatio = 1 + encounter * (overhead ? 0.11 : 0.06) - wake * Math.exp(-1.9 * z * z) * 0.48
        trace.push(x, y, z, speedRatio)
      }
      traces.push(trace)
    }
    return traces
  }, [v.model, v.wheelbaseM, v.rideHeightMm, v.frontalAreaM2, v.frontWing.spanM, yaw, setup.installed.frontWing, setup.installed.rearWing])
  return (
    <FlowRibbons
      paths={paths}
      smoothPaths
      referenceSpeed={1}
      freestream={freestream}
      animate={animate}
      enabled={enabled}
      active={active}
    />
  )
}
