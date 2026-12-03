import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as T from 'three'
import { resolveAir, type TunnelSetup } from '../engine'
import { followValue, motionFraction } from './displayMotion'
import { makeCutaway } from './facility/cutaway'
import { belt, buildFacility } from './facility/architecture'

function rollingRoad() {
  const uniforms = {
    beltTravel: { value: 0 },
    openShutterM: { value: 0 },
    showRulerGrid: { value: 1 },
  }
  const rubber = new T.MeshStandardMaterial({ color: '#454e50', roughness: 0.82, metalness: 0.12 })
  // Keep Three's environment, shadow and colour-management chunks; only modulate the rubber finish.
  rubber.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 beltXZ;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nbeltXZ=(modelMatrix*vec4(transformed,1.)).xz;',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 beltXZ;
        uniform float beltTravel,openShutterM,showRulerGrid;
        float etchedLine(vec2 p) {
          vec2 w=max(fwidth(p),vec2(.0005));
          vec2 pixel=abs(fract(p+.5)-.5)/w;
          return (1.-smoothstep(.22,1.15,min(pixel.x,pixel.y)))*(1.-smoothstep(.25,.80,max(w.x,w.y)));
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float x=beltXZ.x-beltTravel;
        // Motion blur attenuation is the box-filter response for the moving marking's period.
        float motion=1.-smoothstep(.08,.32,openShutterM);
        float weave=.013*sin(6.28318*(x*19.0+beltXZ.y*23.0))*motion;
        float mark=abs(fract((x+beltXZ.y*.022)*.25)-.5)*4.;
        float blur=max(.012,openShutterM*.55);
        float splice=(1.-smoothstep(.004,blur+.009,mark))*.18*min(1.,.025/blur);
        float fine=etchedLine(beltXZ*4.)*.10;
        float metre=etchedLine(beltXZ)*.20;
        diffuseColor.rgb*=1.+weave-splice;
        diffuseColor.rgb+=showRulerGrid*(fine+metre)*vec3(.105,.15,.16);
      `,
      )
  }
  const geometry = new T.PlaneGeometry(belt.end - belt.start, belt.width).rotateX(-Math.PI / 2)
  const mesh = new T.Mesh(geometry, rubber)
  mesh.name = 'rolling-road'
  mesh.position.set((belt.start + belt.end) / 2, belt.level, 0)
  mesh.receiveShadow = true
  return {
    mesh,
    uniforms,
    dispose: () => {
      geometry.dispose()
      rubber.dispose()
    },
  }
}

/** Full-size display test section. Laboratory architecture stays outside the submitted CFD surfaces. */
export function Facility({
  setup,
  animate,
  grid,
  surfacePoints,
  inspectAxonometric = false,
  visible = true,
}: {
  setup: TunnelSetup
  animate: boolean
  grid: boolean
  visible?: boolean
  inspectAxonometric?: boolean
  surfacePoints?: number[] | undefined
}) {
  const { lab, rolling, cutaway } = useMemo(() => {
    const lab = buildFacility(),
      rolling = rollingRoad()
    return { lab, rolling, cutaway: makeCutaway(lab, rolling.mesh) }
  }, [])
  useLayoutEffect(() => {
    cutaway.setVehicle(setup.vehicle, surfacePoints)
  }, [cutaway, setup.vehicle, surfacePoints])
  const opacity = useRef(Number(visible))
  const inspection = useRef(Number(inspectAxonometric))
  const air = useMemo(() => resolveAir(setup), [setup])
  const invalidate = useThree((state) => state.invalidate)
  useLayoutEffect(() => {
    lab.setSpeed(setup.boundary.windKmh)
    if (!animate || !air.beltSpeedMS) rolling.uniforms.openShutterM.value = 0
    invalidate()
  }, [lab, rolling, setup.boundary.windKmh, animate, air.beltSpeedMS, invalidate])
  useLayoutEffect(() => {
    invalidate()
  }, [visible, grid, inspectAxonometric, invalidate])
  useFrame(({ camera }, delta) => {
    const alpha = Number(visible),
      markings = Number(grid),
      k = motionFraction(delta)
    const gridOpacity = rolling.uniforms.showRulerGrid
    opacity.current = followValue(opacity.current, alpha, k)
    gridOpacity.value = followValue(gridOpacity.value, markings, k)
    // Below one display code step the remaining change is imperceptible.
    if (Math.abs(opacity.current - alpha) < 1 / 255) opacity.current = alpha
    if (Math.abs(gridOpacity.value - markings) < 1 / 255) gridOpacity.value = markings
    const target = Number(inspectAxonometric)
    inspection.current = followValue(inspection.current, target, k)
    if (Math.abs(inspection.current - target) < 1 / 255) inspection.current = target
    cutaway.update(camera, setup.vehicle.wheelbaseM, opacity.current, inspection.current)
    if (opacity.current !== alpha || gridOpacity.value !== markings || inspection.current !== target)
      invalidate()
    const { beltTravel, openShutterM } = rolling.uniforms
    if (animate && air.beltSpeedMS > 0) {
      const elapsed = Math.min(delta, 0.1)
      beltTravel.value = (beltTravel.value + air.beltSpeedMS * elapsed) % 8
      openShutterM.value = air.beltSpeedMS * elapsed * 0.48
    }
  })
  useEffect(
    () => () => {
      lab.dispose()
      rolling.dispose()
    },
    [lab, rolling],
  )
  return (
    <>
      <primitive object={lab.root} dispose={null} />
      <primitive object={rolling.mesh} dispose={null} />
    </>
  )
}
