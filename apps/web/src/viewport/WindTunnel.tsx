import { Component, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { TunnelCameras, type CameraRequest } from './TunnelCameras'
import { Facility } from './Facility'
import { StudioLighting, Finishing, ShadowUpdate } from './StudioLighting'
export type { CameraRequest, CameraView } from './TunnelCameras'
import * as T from 'three'
import type { AeroResult, PartId, TunnelSetup } from '../engine'
import { ParametricCar, type ViewMode, type Visibility } from './ParametricCar'
import { SolvedMesh } from '../cfd/SolvedMesh'
import type { SolvedField } from '../cfd/types'
import { FlowLines } from './FlowLines'

export type SceneProps = {
  active?: boolean
  showFacility?: boolean
  solved: SolvedField | null
  setup: TunnelSetup
  result: AeroResult
  mode: ViewMode
  visibility: Visibility
  animate: boolean
  axesRef: React.RefObject<SVGSVGElement | null>
  streams: boolean
  grid: boolean
  cameraRequest: CameraRequest
  onOrbit: () => void
  onPick: (id: PartId) => void
}
class CanvasGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <div className="webgl-error">此浏览器未能启动 WebGL 2。请启用硬件加速并刷新页面。</div>
    ) : (
      this.props.children
    )
  }
}
function ResumeCanvas({ active }: { active: boolean }) {
  const invalidate = useThree((state) => state.invalidate)
  useLayoutEffect(() => {
    if (active) invalidate()
  }, [active, invalidate])
  return null
}
export default function WindTunnel(p: SceneProps) {
  const active = p.active !== false
  const hasInspectedCar = useRef(false)
  useLayoutEffect(() => {
    if (!p.solved) hasInspectedCar.current = true
  }, [p.solved])
  const viewSetup = p.solved?.setup ?? p.setup
  const shadowRevision = useMemo(() => [p.solved, p.showFacility, viewSetup.vehicle.model],
    [p.solved, p.showFacility, viewSetup.vehicle.model])
  const wind = viewSetup.boundary.windKmh
  return (
    <CanvasGuard>
      <Canvas
        shadows="percentage"
        frameloop={!active ? 'never' : p.animate && wind > 0 ? 'always' : 'demand'}
        dpr={[1, 1.5]}
        camera={{ near: 0.08, far: 110, position: [-3, 2.1, 5.2], fov: 35 }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          alpha: false,
          toneMapping: T.ACESFilmicToneMapping,
        }}
        fallback={<div className="webgl-error">需要支持 WebGL 2 的浏览器。</div>}
      >
        <color attach="background" args={['#243037']} />
        <fogExp2 attach="fog" args={['#354249', 0.032]} />
        <StudioLighting />
        <ResumeCanvas active={active} />
        <ShadowUpdate revision={shadowRevision} />
        <Facility
          visible={p.showFacility !== false}
          inspectAxonometric={p.cameraRequest.view === 'iso'}
          surfacePoints={p.solved?.points}
          setup={viewSetup}
          grid={p.grid}
          animate={p.animate && active}
        />
        <TunnelCameras
          axesRef={p.axesRef}
          request={p.cameraRequest}
          L={viewSetup.vehicle.wheelbaseM}
          isM4={viewSetup.vehicle.model === 'bmw-m4-gt3'}
          onOrbit={p.onOrbit}
        />
        {p.solved && <SolvedMesh field={p.solved} streams={p.streams} animate={p.animate} />}
        {(!p.solved || hasInspectedCar.current) && (
          <group visible={!p.solved}>
            <ParametricCar
              key={p.setup.vehicle.model ?? 'al01'}
              setup={p.setup}
              result={p.result}
              mode={p.mode}
              visibility={p.visibility}
              animate={p.animate}
              active={!p.solved}
              onPick={p.onPick}
            />
            <FlowLines setup={p.setup} animate={p.animate} active={!p.solved} enabled={p.streams} />
          </group>
        )}
        <Finishing />
      </Canvas>
    </CanvasGuard>
  )
}
