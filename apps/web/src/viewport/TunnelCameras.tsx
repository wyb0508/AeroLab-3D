import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei/core/OrbitControls'
import * as T from 'three'
import { useAxes } from './useAxes'
import { M4 } from './m4Dimensions'

export type CameraView = 'studio' | 'facility' | 'intake' | 'iso' | 'front' | 'rear' | 'side' | 'top' | 'bottom'
export type CameraRequest = { view: CameraView; seq: number }
const offsets: Record<CameraView, [number, number, number]> = {
  studio: [-0.73, 0.25, 0.98],
  facility: [0.18, 0.215, 1],
  intake: [0.92, 0.31, 0.82],
  iso: [-5.6, 3.15, 8.25],
  front: [-10, 0, 0],
  rear: [10, 0, 0],
  side: [0, 0, 10],
  top: [0, 10, 0.001],
  bottom: [0, -10, 0.001],
}

/** Fit all eight corners against the perspective frustum, including the near-side tyre and wing tips. */
function cameraDistance(
  target: T.Vector3,
  back: T.Vector3,
  aspect: number,
  fov: number,
  min: number[],
  max: number[],
) {
  const right = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), back).normalize()
  const up = new T.Vector3().crossVectors(back, right)
  const tan = Math.tan(T.MathUtils.degToRad(fov / 2))
  let distance = 0
  for (const x of [min[0], max[0]])
    for (const y of [min[1], max[1]])
      for (const z of [min[2], max[2]]) {
        const delta = new T.Vector3(x, y, z).sub(target)
        distance = Math.max(
          distance,
          back.dot(delta) +
            Math.max(Math.abs(right.dot(delta)) / (tan * aspect), Math.abs(up.dot(delta)) / tan),
        )
      }
  return distance
}

type Pose = {
  target: T.Vector3
  orbit: T.Spherical
  height: number // world-space frame height at the orbit target
  lens: number // 0 = parallel, 1 = perspective
}
type Flight = { from: Pose; to: Pose; elapsed: number; duration: number; lensOnly: boolean }
const TAU = 2 * Math.PI
const ease = (t: number) => t * t * (3 - 2 * t)
const logLerp = (a: number, b: number, t: number) =>
  Math.exp(T.MathUtils.lerp(Math.log(a), Math.log(b), t))

function preset(view: CameraView, L: number, aspect: number, isM4 = false): Pose {
  const overview = view === 'facility',
    intake = view === 'intake'
  const cinematic = overview || intake || view === 'studio'
  const target = new T.Vector3(
    overview ? 2.55 : L * (intake ? 0.35 : cinematic ? 0.37 : 0.42),
    overview ? 1.95 : intake ? 1.5 : cinematic ? 0.57 : 0.38,
    0,
  )
  if (isM4 && !overview && !intake) {
    target.set((M4.splitterTipX + M4.rearTipX) / 2, M4.height / 2, 0)
  }
  const back = new T.Vector3(...offsets[view]).normalize()
  const fov = overview ? 47 : intake ? 44 : 35
  const distance = !cinematic
    ? 14
    : overview
      ? cameraDistance(target, back, aspect, fov, [-6.5, -0.35, -2.6], [11.7, 5.05, 2.6])
      : intake
        ? Math.max(10.7, 15.9 / (2 * Math.tan(T.MathUtils.degToRad(22)) * aspect))
        : isM4
          ? cameraDistance(target, back, aspect, fov,
              [M4.splitterTipX - 0.12, -0.12, -M4.width / 2], [M4.rearTipX + 0.12, 1.48, M4.width / 2])
          : cameraDistance(target, back, aspect, fov, [-1.24, -0.22, -1.2], [L + 0.79, 1.11, 1.2]) * 0.93
  back.multiplyScalar(distance)
  if (overview || intake) back.y = Math.min(back.y, 4.28 - target.y)
  const height = cinematic
    ? 2 * back.length() * Math.tan(T.MathUtils.degToRad(fov / 2))
    : view === 'front' || view === 'rear'
      ? Math.max(3.6 / aspect, 2.2)
      : Math.max((L + 2.4) / aspect, view === 'top' || view === 'bottom' ? 3.55 : 3)
  return { target, orbit: new T.Spherical().setFromVector3(back), height, lens: cinematic ? 1 : 0 }
}

type Orbit = React.ComponentRef<typeof OrbitControls>
function cameraRig() {
  const near = 0.055,
    far = 150
  const perspective = Object.assign(new T.PerspectiveCamera(35, 1, near, far), { manual: true })
  const ortho = Object.assign(new T.OrthographicCamera(-1, 1, 1, -1, near, far), { manual: true })
  type Camera = typeof perspective | typeof ortho
  const rig = {
    perspective,
    active: perspective as Camera,
    lens: 1,
    flight: null as Flight | null,
    read,
    write,
  }
  const offset = new T.Vector3()
  function read(orbit: Orbit): Pose {
    const cam = rig.active
    const spherical = new T.Spherical().setFromVector3(offset.subVectors(cam.position, orbit.target))
    const height =
      cam instanceof T.PerspectiveCamera
        ? 2 * spherical.radius * Math.tan(T.MathUtils.degToRad(cam.getEffectiveFOV() / 2))
        : (cam.top - cam.bottom) / cam.zoom
    return { target: orbit.target.clone(), orbit: spherical, height, lens: rig.lens }
  }
  function write(
    orbit: Orbit,
    pose: Pose,
    width: number,
    height: number,
    activate: (camera: Camera) => void,
  ) {
    const k = pose.lens,
      radius = pose.orbit.radius
    // At either endpoint we use a native camera, including its normal picking and dolly behaviour.
    const camera = k === 0 ? ortho : k === 1 ? perspective : rig.active
    perspective.aspect = width / Math.max(1, height)
    perspective.fov = 2 * T.MathUtils.radToDeg(Math.atan(pose.height / (2 * radius)))
    perspective.zoom = 1
    perspective.updateProjectionMatrix()
    ortho.left = -width / 2
    ortho.right = width / 2
    ortho.top = height / 2
    ortho.bottom = -height / 2
    ortho.zoom = height / pose.height
    ortho.updateProjectionMatrix()
    if (k > 0 && k < 1) {
      // Normalise clip W to 1 at the subject before blending. Its framing stays continuous while the
      // vanishing point moves to infinity; both near/far planes also map to the same NDC interval.
      const a = ortho.projectionMatrix.elements,
        b = perspective.projectionMatrix.elements
      const m = camera.projectionMatrix.elements
      for (let i = 0; i < 16; i++) m[i] = (1 - k) * a[i] + (k * b[i]) / radius
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    }
    camera.position.copy(pose.target).add(offset.setFromSpherical(pose.orbit))
    camera.lookAt(pose.target)
    camera.updateMatrixWorld()
    orbit.target.copy(pose.target)
    if (rig.active !== camera) {
      rig.active = camera
      orbit.object = camera
      activate(camera)
    }
    rig.lens = k
  }
  return rig
}

export function TunnelCameras({
  request,
  L,
  isM4,
  onOrbit,
  axesRef,
}: {
  request: CameraRequest
  L: number
  isM4: boolean
  onOrbit: () => void
  axesRef: React.RefObject<SVGSVGElement | null>
}) {
  useAxes(axesRef)
  const size = useThree((s) => s.size),
    set = useThree((s) => s.set),
    invalidate = useThree((s) => s.invalidate)
  const controls = useRef<Orbit>(null)
  const rig = useMemo(cameraRig, [])
  const motion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  const previous = useRef<{ request: CameraRequest; fit: Pose } | null>(null)
  const frame = useMemo(() => preset('studio', 3.55, 1), [])
  useLayoutEffect(() => {
    const orbit = controls.current
    if (!orbit || !size.width || !size.height) return
    const fit = preset(request.view, L, size.width / size.height, isM4)
    const prior = previous.current
    previous.current = { request, fit }
    const current = rig.read(orbit)
    // Flush any old user inertia before starting a new flight, then restore the captured pose.
    orbit.enableDamping = false
    orbit.update()
    orbit.enableDamping = true
    let goal = fit
    const reframe = prior?.request === request
    if (reframe) {
      const anchor = rig.flight?.to ?? current
      const spherical = anchor.orbit.clone()
      spherical.radius *= fit.orbit.radius / prior.fit.orbit.radius
      goal = {
        target: anchor.target.clone().add(fit.target).sub(prior.fit.target),
        orbit: spherical,
        height: (anchor.height * fit.height) / prior.fit.height,
        lens: anchor.lens,
      }
    }
    if (!prior || motion.matches) {
      rig.flight = null
      rig.write(orbit, goal, size.width, size.height, (camera) => set({ camera }))
      set({ camera: rig.active })
    } else {
      rig.write(orbit, current, size.width, size.height, (camera) => set({ camera }))
      rig.flight = {
        from: current,
        to: goal,
        elapsed: 0,
        duration: reframe ? 0.21 : 0.58,
        lensOnly: false,
      }
    }
    invalidate()
  }, [rig, motion, request, size.width, size.height, L, isM4, set, invalidate])

  useFrame((state, delta) => {
    const flight = rig.flight,
      orbit = controls.current
    if (!flight || !orbit) return
    flight.elapsed += Math.min(delta, 0.085)
    const fraction = motion.matches ? 1 : Math.min(1, flight.elapsed / flight.duration),
      t = ease(fraction)
    const { from, to } = flight
    if (flight.lensOnly) {
      // Drag/zoom can take over immediately; finish only the optical transition at the new pose.
      Object.assign(frame, rig.read(orbit))
    } else {
      frame.target.lerpVectors(from.target, to.target, t)
      frame.orbit.radius = logLerp(from.orbit.radius, to.orbit.radius, t)
      frame.orbit.phi = T.MathUtils.lerp(from.orbit.phi, to.orbit.phi, t)
      const dt = T.MathUtils.euclideanModulo(to.orbit.theta - from.orbit.theta + Math.PI, TAU) - Math.PI
      frame.orbit.theta = from.orbit.theta + dt * t
      frame.height = logLerp(from.height, to.height, t)
    }
    frame.lens = fraction === 1 ? to.lens : T.MathUtils.lerp(from.lens, to.lens, t)
    rig.write(orbit, frame, state.size.width, state.size.height, (camera) => state.set({ camera }))
    if (fraction === 1) rig.flight = null
    state.invalidate()
  }, -0.5)

  return (
    <OrbitControls
      ref={controls}
      camera={rig.perspective}
      makeDefault
      enableDamping
      dampingFactor={0.12}
      minZoom={8}
      maxZoom={1100}
      minDistance={0.48}
      maxDistance={110}
      onStart={() => {
        const orbit = controls.current
        if (orbit && rig.flight) {
          const current = rig.read(orbit)
          const nativeLens = rig.active === rig.perspective ? 1 : 0
          rig.flight =
            current.lens === nativeLens
              ? null
              : {
                  from: current,
                  to: { ...current, lens: nativeLens },
                  elapsed: 0,
                  duration: 0.15,
                  lensOnly: true,
                }
          invalidate()
        }
        onOrbit()
      }}
    />
  )
}
