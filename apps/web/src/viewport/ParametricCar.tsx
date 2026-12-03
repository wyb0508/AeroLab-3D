import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import * as T from 'three'
import { vehiclePose } from './car'
import { createVehicleModel } from './vehicleModel'
import { M4 } from './m4Dimensions'
import { followRecord, motionFraction } from './displayMotion'
import { KIT_IDS, type AeroResult, type PartId, type TunnelSetup } from '../engine'
import { estimateSurface } from './shaders/pressureShaders'

export type ViewMode = 'material' | 'cp' | 'mesh'
export type Visibility = Record<PartId, boolean>
const skipPicking = () => false
const ids: PartId[] = ['bodyWheels', ...KIT_IDS]

function finishPart(index: number) {
  return {
    uInlet: { value: new T.Vector3(1, 0, 0) },
    uZeroWind: { value: 0 },
    uPart: { value: index },
    uFloorCp: { value: 0 },
    uFloorHalfWidth: { value: 0.78 },
    uLoad: { value: 0 },
    uWingX: { value: 0 },
    uChord: { value: 1 },
    uWheelbase: { value: 3.55 },
    uCpMix: { value: 0 },
    uMeshMix: { value: 0 },
    uVisible: { value: 1 },
  }
}

/** Shade material, pressure and triangle inspection in one program so changing modes needs no shader compile. */
function inspectionMaterial(source: T.MeshStandardMaterial, part: ReturnType<typeof finishPart>) {
  const mat = source.clone()
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, part, {
      uDetailMap: { value: source.normalMap },
      uUseDetailMap: { value: Boolean(source.normalMap) },
      uDetailRepeat: { value: source.normalMap?.repeat ?? new T.Vector2(1, 1) },
      uDetailScale: { value: source.normalScale },
    })
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
      varying vec3 vInspectionPosition;
      varying vec3 vInspectionNormal;
      varying vec2 vSurfaceUv;
      varying vec3 vTriangle;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
      vInspectionPosition=(modelMatrix*vec4(transformed,1.)).xyz;
      vInspectionNormal=normalize((vec4(transformedNormal,0.)*viewMatrix).xyz);
      vSurfaceUv=uv;
      int corner=gl_VertexID%3;
      vTriangle=vec3(corner==0,corner==1,corner==2);`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
      uniform float uCpMix, uMeshMix, uVisible;
      varying vec3 vTriangle;
      ${estimateSurface}`,
      )
      .replace(
        '#include <alphatest_fragment>',
        `#include <alphatest_fragment>
      // Ordered screen-door coverage keeps hidden-surface and depth testing valid during assembly edits.
      if (uVisible < 1.) {
        vec2 p = mod(floor(gl_FragCoord.xy),4.);
        float d = 4.*(2.*mod(p.x,2.)+mod(p.x+p.y,2.)) + 2.*floor(p.x/2.) + mod(floor(p.x/2.)+floor(p.y/2.),2.);
        if (uVisible < (d+0.5)/16.) discard;
      }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `
      if(uCpMix>0.) outgoingLight=mix(outgoingLight,estimatedPressure(),uCpMix);
      // In inspection modes the laminated windows are a physical wall, including pixels
      // whose base-colour texture is translucent in the material view.
      diffuseColor.a=mix(diffuseColor.a,1.,clamp(uCpMix+uMeshMix,0.,1.));
      if(uMeshMix>0.) {
        vec3 widths=max(fwidth(vTriangle),vec3(0.00001));
        vec3 edge=smoothstep(0.2*widths,1.15*widths,vTriangle);
        float wire=1.-min(edge.x,min(edge.y,edge.z));
        outgoingLight=mix(outgoingLight,mix(vec3(.023,.035,.032),vec3(.43,.66,.28),.80*wire),uMeshMix);
      }
      #include <opaque_fragment>`,
      )
  }
  return mat
}

function partInputs(setup: TunnelSetup, result: AeroResult, visibility: Visibility) {
  const v = setup.vehicle
  const areas: Record<PartId, number> = {
    bodyWheels: v.frontalAreaM2,
    frontWing: v.frontWing.areaM2,
    rearWing: v.rearWing.areaM2,
    floor: v.floorAreaM2,
    splitter: 0.3,
    diffuser: 0.85,
    sidepods: 1.1,
  }
  return ids.map((id) => {
    const part = result.parts.find((p) => p.id === id)!
    return {
      load: (part.clDown * v.frontalAreaM2) / areas[id],
      visible: part.installed && visibility[id] ? 1 : 0,
    }
  })
}

export function ParametricCar({
  setup,
  result,
  mode,
  visibility,
  animate,
  active,
  onPick,
}: {
  setup: TunnelSetup
  result: AeroResult
  mode: ViewMode
  visibility: Visibility
  animate: boolean
  active: boolean
  onPick: (id: PartId) => void
}) {
  const invalidate = useThree((s) => s.invalidate)
  const initial = useRef(setup)
  const model = useMemo(() => {
    const car = createVehicleModel(initial.current.vehicle, initial.current.drsOpen)
    // The inspection shader derives barycentrics from vertex IDs, so each face
    // needs its own vertices. Preserve sharing between repeated rims and trim.
    const expanded = new Map<T.BufferGeometry, T.BufferGeometry>()
    const finishes = ids.map((id, index) => {
      const uniforms = finishPart(index)
      const materials = new Map<T.Material, T.Material>()
      const trim = new Map<T.Material, T.Material>()
      const glazing: T.Material[] = []
      car.parts[id].traverse((object) => {
        if (!(object instanceof T.Mesh)) return
        const source = object.material as T.MeshStandardMaterial
        const decoration = object.userData.decal || (source.transparent && !object.userData.glazing)
        const copies = decoration ? trim : materials
        if (object.geometry.index && !decoration) {
          const indexed = object.geometry
          if (!expanded.has(indexed)) expanded.set(indexed, indexed.toNonIndexed())
          object.geometry = expanded.get(indexed)!
        }
        let copy = copies.get(source)
        if (!copy) {
          copy = decoration ? source.clone() : inspectionMaterial(source, uniforms)
          copies.set(source, copy)
          if (object.userData.glazing) {
            copy.userData.glassOpacity = source.opacity
            glazing.push(copy)
          }
        }
        object.material = copy
      })
      return { uniforms, materials, trim, glazing }
    })
    for (const g of expanded.keys()) g.dispose()
    return { car, finishes }
  }, [])
  const { car, finishes } = model
  const target = useMemo(
    () => ({
      pose: vehiclePose(setup.vehicle, setup.drsOpen),
      field: {
        yaw: T.MathUtils.degToRad(setup.boundary.yawDeg),
        floorCp: result.floor.meanCp,
        cp: mode === 'cp' ? 1 : 0,
        wire: mode === 'mesh' ? 1 : 0,
        wheelSpeed: result.air.wheelSpeedRadS,
      },
      parts: partInputs(setup, result, visibility),
    }),
    [setup, result, visibility, mode],
  )
  const display = useRef<typeof target | null>(null)
  if (!display.current) display.current = structuredClone(target)
  useLayoutEffect(() => {
    invalidate()
  }, [target, active, invalidate])
  useFrame(({ gl }, dt) => {
    if (!active) return
    const shown = display.current!,
      fraction = motionFraction(dt)
    const poseChanged = followRecord(shown.pose, target.pose, fraction)
    if (poseChanged) car.pose(shown.pose)
    let moving = followRecord(shown.field, target.field, fraction) || poseChanged
    const pose = shown.pose,
      field = shown.field
    let visibilityChanged = false
    ids.forEach((id, i) => {
      const current = shown.parts[i],
        before = current.visible
      if (followRecord(current, target.parts[i], fraction)) moving = true
      visibilityChanged ||= before !== current.visible
      car.parts[id].visible = current.visible > 0
      const { uniforms: u, trim, glazing } = finishes[i]
      u.uInlet.value.set(Math.cos(field.yaw), 0, Math.sin(field.yaw))
      u.uFloorHalfWidth.value = 0.78 * pose.bodyWidth * pose.floorWidth
      u.uFloorCp.value = field.floorCp
      u.uLoad.value = current.load
      u.uWheelbase.value = pose.wheelbase
      u.uZeroWind.value = result.air.speedMS === 0 ? 1 : 0
      u.uChord.value = id === 'frontWing' ? pose.frontChord : pose.rearChord
      const rearLeadingEdge = setup.vehicle.model === 'bmw-m4-gt3'
        ? M4.rearTipX - pose.rearChord
        : pose.wheelbase - 0.02
      u.uWingX.value = id === 'frontWing' ? -0.96 : rearLeadingEdge
      u.uCpMix.value = field.cp
      u.uMeshMix.value = field.wire
      u.uVisible.value = current.visible
      const surfaceView = Math.min(1, field.cp + field.wire)
      for (const [source, detail] of trim) {
        const opacity = (1 - surfaceView) * current.visible
        detail.visible = opacity > (source.transparent ? 0.001 : 0.5)
        if (source.transparent) detail.opacity = source.opacity * opacity
      }
      for (const glass of glazing) {
        glass.opacity = T.MathUtils.lerp(glass.userData.glassOpacity, 1, surfaceView)
        glass.depthWrite = surfaceView > 0.5
      }
    })
    if (poseChanged || visibilityChanged) gl.shadowMap.needsUpdate = true
    if (moving) invalidate()
    if (animate && result.air.speedMS > 0 && field.wheelSpeed > 0)
      for (const wheel of car.wheels) {
        const ratio = wheel.userData.radiusM ? setup.vehicle.wheelRadiusM / wheel.userData.radiusM : 1
        wheel.rotation.z += field.wheelSpeed * ratio * Math.min(dt, 0.08)
      }
  })
  useEffect(
    () => () => {
      car.dispose()
      for (const { materials, trim } of finishes) {
        for (const material of materials.values()) material.dispose()
        for (const material of trim.values()) material.dispose()
      }
    },
    [car, finishes],
  )
  return (
    <primitive
      object={car.root}
      dispose={null}
      raycast={active ? T.Object3D.prototype.raycast : skipPicking}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        if (!active || e.delta > 4 || e.button !== 0) return
        let obj: T.Object3D | null = e.object
        while (obj && !ids.includes(obj.name as PartId)) obj = obj.parent
        if (obj && obj.visible && target.parts[ids.indexOf(obj.name as PartId)].visible) {
          e.stopPropagation()
          onPick(obj.name as PartId)
        }
      }}
    />
  )
}
