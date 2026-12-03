import * as T from 'three'
import type { TunnelSetup } from '../../engine'
import type { buildFacility } from './architecture'
import { M4 } from '../m4Dimensions'

/** Test every foreground fragment against the vehicle. This also protects an oblique or panned
 * orthographic view, for which a ray from the camera centre would be incorrect. */
export function makeCutaway(lab: ReturnType<typeof buildFacility>, belt: T.Mesh) {
  const groups = [
    lab.inlet,
    lab.outlet,
    lab.near,
    lab.far,
    lab.overhead,
    lab.floor,
    lab.hall.near,
    lab.hall.far,
    lab.hall.upstream,
    lab.hall.downstream,
    lab.hall.ceiling,
  ]
  const groupIndex = new Map(groups.map((group, i) => [group, i]))
  const alpha = new Float32Array(groups.length).fill(1)
  const low = new T.Vector3(),
    high = new T.Vector3()
  const ray = new T.Vector4()
  const forward = new T.Vector3()
  const opacity = { value: 1 }
  // These are physical assemblies. Cutting the entire foreground assembly gives the
  // beauty, depth and postprocessing passes the same unobstructed inspection window.
  const sections = [
    [lab.inlet, -1, 0, 0],
    [lab.outlet, 1, 0, 0],
    [lab.near, 0, 0, 1],
    [lab.far, 0, 0, -1],
    [lab.overhead, 0, 1, 0],
    [lab.hall.near, 0, 0, 1],
    [lab.hall.far, 0, 0, -1],
    [lab.hall.upstream, -1, 0, 0],
    [lab.hall.downstream, 1, 0, 0],
    [lab.hall.ceiling, 0, 1, 0],
  ] as const
  const candidates = sections.map(([group, x, y, z]) => ({
    group,
    outward: new T.Vector3(x, y, z),
    bounds: new T.Box3().setFromObject(group),
  }))
  const inspectionFrustum = new T.Frustum(),
    viewProjection = new T.Matrix4(),
    corner = new T.Vector3()
  function clearForeground(camera: T.Camera, amount: number) {
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    inspectionFrustum.setFromProjectionMatrix(viewProjection, camera.coordinateSystem)
    // Restrict the frustum to the space between the lens and the nearest face of the
    // car envelope. Pad the sides so incoming metal disappears before crossing the bezel.
    corner.set(forward.x > 0 ? low.x : high.x, forward.y > 0 ? low.y : high.y, forward.z > 0 ? low.z : high.z)
    const far = inspectionFrustum.planes[4]
    far.normal.copy(forward).negate()
    far.constant = forward.dot(corner) + 0.35
    for (let i = 0; i < 4; i++) inspectionFrustum.planes[i].constant += 0.5
    for (const { group, outward, bounds } of candidates) {
      if (group.visible && outward.dot(forward) < -0.005 && inspectionFrustum.intersectsBox(bounds)) {
        fade(group, alpha[groupIndex.get(group)!] * (1 - amount))
      }
    }
  }
  const finishes = new Set<T.Material>()
  function setupMesh(obj: T.Object3D, index: number) {
    if (!(obj instanceof T.Mesh)) return
    const ids = new Uint8Array(obj.geometry.getAttribute('position').count).fill(index)
    obj.geometry.setAttribute('cellSection', new T.BufferAttribute(ids, 1))
    for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) finishes.add(mat)
  }
  groups.forEach((g, i) => g.traverse((obj) => setupMesh(obj, i)))
  setupMesh(belt, groups.indexOf(lab.floor))
  for (const mat of finishes) {
    const compile = mat.onBeforeCompile
    const previousKey = mat.customProgramCacheKey()
    mat.customProgramCacheKey = () => 'inspection-cutaway:' + previousKey
    mat.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer)
      Object.assign(shader.uniforms, {
        uVehicleLow: { value: low },
        uVehicleHigh: { value: high },
        uInspectionRay: { value: ray },
        uSectionOpacity: { value: alpha },
        uFacilityOpacity: opacity,
      })
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float cellSection;
          uniform float uFacilityOpacity;
          uniform float uSectionOpacity[${groups.length}];
          varying float vSectionOpacity;
          varying vec3 vSectionPosition;`,
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          vSectionPosition = (modelMatrix * vec4(transformed, 1.)).xyz;
          vSectionOpacity = uSectionOpacity[int(cellSection)] * uFacilityOpacity;`,
        )
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform vec3 uVehicleLow, uVehicleHigh;
          uniform vec4 uInspectionRay;
          varying float vSectionOpacity;
          varying vec3 vSectionPosition;`,
        )
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>
          // Counterpart of the active projection, including the brief perspective/orthographic blend.
          vec3 sight = normalize((vSectionPosition - cameraPosition) * uInspectionRay.w + uInspectionRay.xyz);
          vec3 invSight = mix(vec3(-1.),vec3(1.),step(vec3(0.),sight)) / max(abs(sight),vec3(1e-6));
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
          if (vSectionOpacity <= grain) discard;
          // Feather only outside the protected envelope. Keep the bottom on the tyre contact plane
          // so the road and contact shadows stay intact when viewed from above.
          float margin = .045 + .17 * grain;
          vec3 t0 = (uVehicleLow - vec3(margin,0.,margin) - vSectionPosition) * invSight;
          vec3 t1 = (uVehicleHigh + margin - vSectionPosition) * invSight;
          vec3 entry = min(t0,t1), leave = max(t0,t1);
          if (min(min(leave.x,leave.y),leave.z) > max(0.,max(max(entry.x,entry.y),entry.z))) discard;`,
        )
    }
  }
  function fade(group: T.Group, opacity: number) {
    alpha[groupIndex.get(group)!] = opacity
    group.visible = opacity > 0.001
  }
  const ramp = T.MathUtils.smoothstep
  function update(camera: T.Camera, wheelbase: number, visibility: number, inspection: number) {
    opacity.value = visibility
    lab.root.visible = visibility > 0
    if (!lab.root.visible) {
      belt.visible = false
      return
    }
    const { x, y, z } = camera.position
    const proj = camera.projectionMatrix.elements
    camera.getWorldDirection(forward)
    ray.set(forward.x * proj[15], forward.y * proj[15], forward.z * proj[15], -proj[11])
    const axial =
      ramp(Math.abs(x - wheelbase * 0.45) * 0.68 - Math.abs(z), -0.45, 0.45) * (1 - ramp(y, 4.1, 4.65))
    fade(lab.inlet, 1 - axial * (1 - ramp(x, -4.65, -4.15)))
    fade(lab.outlet, 1 - axial * ramp(x, 9.35, 9.9))
    fade(lab.near, 1 - ramp(z, 3.86, 4.6))
    fade(lab.far, ramp(z, -4.6, -3.86))
    fade(lab.overhead, 1 - ramp(y, 4.27, 4.83))
    fade(lab.floor, ramp(y, 0.014, 0.19))
    fade(lab.hall.near, 1 - ramp(z, 10.25, 10.75))
    fade(lab.hall.far, ramp(z, -10.75, -10.25))
    fade(lab.hall.upstream, ramp(x, -8.37, -7.87))
    fade(lab.hall.downstream, 1 - ramp(x, 12.76, 13.26))
    fade(lab.hall.ceiling, 1 - ramp(y, 5.55, 5.96))
    // A manual orbit or an interrupted flight can leave the camera oblique even after
    // the selector has changed. Follow the actual lens until it has reached its new pose.
    const obliqueness = Math.min(Math.abs(forward.x), Math.abs(forward.y), Math.abs(forward.z))
    const obliqueParallel = ramp(proj[15], 0, 0.5) * ramp(obliqueness, 0.015, 0.12)
    const windowCut = Math.max(inspection, obliqueParallel)
    if (windowCut > 0) clearForeground(camera, windowCut)
    belt.visible = lab.floor.visible
  }
  function setVehicle(v: TunnelSetup['vehicle'], points?: number[]) {
    if (points?.length) {
      low.set(Infinity, Infinity, Infinity)
      high.set(-Infinity, -Infinity, -Infinity)
      const point = new T.Vector3()
      for (let i = 0; i < points.length; i += 3) {
        point.fromArray(points, i)
        low.min(point)
        high.max(point)
      }
    } else if (v.model === 'bmw-m4-gt3') {
      const heave = (v.rideHeightMm - M4.referenceClearanceMm) / 1000
      low.set(M4.splitterTipX - 0.03, 0, -M4.width / 2)
      high.set(M4.rearTipX + 0.03, M4.height + heave + 0.06, M4.width / 2)
    } else {
      const scale = Math.sqrt(v.frontalAreaM2 / 1.5)
      const halfWidth = Math.max(
        0.85 * scale + 0.22,
        v.frontWing.spanM * 0.5 + 0.045,
        v.rearWing.spanM * 0.5 + 0.045,
        0.8 * scale * Math.sqrt(v.floorAreaM2 / 4.1),
      )
      low.set(
        -Math.max(1.2, (0.83 * v.wheelbaseM) / 3.55, 0.7 + (0.8 * v.frontWing.areaM2) / v.frontWing.spanM),
        0,
        -halfWidth,
      )
      high.set(
        v.wheelbaseM + Math.max(0.78, 0.52 + (0.6 * v.rearWing.areaM2) / v.rearWing.spanM),
        Math.max(2 * v.wheelRadiusM, v.rideHeightMm / 1000 + 1.03),
        halfWidth,
      )
    }
  }
  return { update, setVehicle }
}
