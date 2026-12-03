import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as T from 'three'
import { motionFraction, followValue } from './displayMotion'
import { paletteGLSL, speedStops } from './flowPalette'

/** Packed world x, y, z (metres) and local speed (m/s), ordered downstream. */
export type StreamPath = ArrayLike<number>

function ribbonGeometry(paths: readonly StreamPath[], freestream: number) {
  let vertices = 0
  let segments = 0
  for (const path of paths) {
    const count = path.length / 4
    if (count < 2) continue
    vertices += count * 2
    segments += count - 1
  }
  const positions = new Float32Array(vertices * 3)
  const tangents = new Float32Array(vertices * 3)
  const profile = new Float32Array(vertices * 4) // transverse side, speed ratio, flight distance, end fade
  const seeds = new Float32Array(vertices)
  const indices = vertices > 65535 ? new Uint32Array(segments * 6) : new Uint16Array(segments * 6)
  let base = 0,
    index = 0
  paths.forEach((path, line) => {
    const count = path.length / 4
    if (count < 2) return
    let arrival = 0,
      arclength = 0
    const metres = new Float32Array(count)
    for (let j = 1; j < count; ++j) {
      const a = j * 4,
        b = a - 4
      arclength += Math.hypot(path[a] - path[b], path[a + 1] - path[b + 1], path[a + 2] - path[b + 2])
      metres[j] = arclength
    }
    for (let j = 0; j < count; ++j) {
      const here = j * 4,
        prev = Math.max(0, j - 1) * 4,
        next = Math.min(count - 1, j + 1) * 4
      const speedRatio = path[here + 3] / Math.max(1e-6, freestream)
      if (j) {
        const meanRatio = (speedRatio + path[prev + 3] / Math.max(1e-6, freestream)) * 0.5
        arrival += (metres[j] - metres[j - 1]) / Math.max(0.025, meanRatio)
      }
      const endFade = Math.min(1, metres[j] / 0.3, (arclength - metres[j]) / 0.55)
      for (let side = 0; side < 2; ++side) {
        const v = base + 2 * j + side
        for (let axis = 0; axis < 3; ++axis) {
          positions[3 * v + axis] = path[here + axis]
          tangents[3 * v + axis] = path[next + axis] - path[prev + axis]
        }
        profile[4 * v] = 2 * side - 1
        profile[4 * v + 1] = speedRatio
        profile[4 * v + 2] = arrival
        profile[4 * v + 3] = endFade
        seeds[v] = (line * 0.61803398875) % 1
      }
      if (j + 1 < count) {
        const v = base + j * 2
        indices.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], index)
        index += 6
      }
    }
    base += count * 2
  })
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(positions, 3))
  geometry.setAttribute('pathTangent', new T.BufferAttribute(tangents, 3))
  geometry.setAttribute('profile', new T.BufferAttribute(profile, 4))
  geometry.setAttribute('seed', new T.BufferAttribute(seeds, 1))
  geometry.setIndex(new T.BufferAttribute(indices, 1))
  geometry.computeBoundingSphere()
  return geometry
}

const vertexShader = `
  attribute vec3 pathTangent;
  #ifdef MORPH_STREAM
    attribute vec3 lastPosition;
    attribute vec3 lastTangent;
    attribute vec4 lastProfile;
    uniform float shapeMix;
  #endif
  attribute vec4 profile;
  attribute float seed;
  uniform vec2 viewportPx;
  varying vec4 trail;
  varying float band;
  void main(){
    vec3 centre=position, tangent=pathTangent;
    vec4 sampleProfile=profile;
    #ifdef MORPH_STREAM
      centre=mix(lastPosition,centre,shapeMix);
      tangent=mix(lastTangent,tangent,shapeMix);
      sampleProfile=mix(lastProfile,profile,shapeMix);
    #endif
    vec4 eye=modelViewMatrix*vec4(centre,1.);
    vec4 clip=projectionMatrix*eye;
    vec4 ahead=projectionMatrix*(eye+modelViewMatrix*vec4(tangent,0.));
    vec2 direction=(ahead.xy/max(.0001,ahead.w) - clip.xy/max(.0001,clip.w))*viewportPx;
    direction=length(direction)>.00001 ? normalize(direction) : vec2(1.,0.);
    vec2 across=vec2(-direction.y,direction.x);
    float speed=sampleProfile.y;
    // Expand in screen space. Slow paths broaden and fade without changing their centreline.
    float halfMetres=mix(.014,.0065,smoothstep(.12,1.12,speed));
    float halfPx=clamp(halfMetres*projectionMatrix[1][1]*viewportPx.y*0.5/max(.0001,clip.w),.9,3.6);
    clip.xy+=across*profile.x*halfPx*2.*clip.w/viewportPx;
    gl_Position=clip;
    trail=vec4(speed,sampleProfile.z,sampleProfile.w,seed);
    band=profile.x;
  }`
const fragmentShader = `
  uniform float travel;
  uniform float density;
  varying vec4 trail;
  varying float band;
  ${paletteGLSL('speedRamp', speedStops)}
  void main(){
    float speed=trail.x, distance=trail.y, seed=trail.w;
    float period=2.55+1.7*seed;
    // Flight distance integrates ds/|U|. The time factor slows optical playback equally on all paths.
    float gap=fract((travel-distance)/period+seed);
    float headDistance=min(gap,1.-gap);
    float head=exp(-3000.*headDistance*headDistance);
    float tail=exp(-9.0*gap)*smoothstep(0.0,.012,gap);
    float centre=exp(-3.4*band*band);
    float edge=1.-smoothstep(.50,1.,abs(band));
    float moving=smoothstep(.025,.88,speed);
    float wisps=.72+.28*sin(distance*9.+seed*17.-travel*.85);
    float opacity=(.085+.23*tail+.49*head)*mix(.30*wisps,1.,moving);
    opacity*=edge*centre*trail.z*density;
    vec3 tint=speedRamp(speed/1.5);
    float energy=.65+.53*moving+tail*.8+3.1*head*moving;
    vec3 radiance=tint*energy + vec3(.16,.26,.27)*head*moving;
    gl_FragColor=vec4(radiance,opacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`

const morphDefines = { MORPH_STREAM: 1 }
const nativeDefines = {}
export function FlowRibbons({
  paths,
  freestream,
  animate,
  enabled = true,
  active = true,
  referenceSpeed = freestream,
  smoothPaths = false,
}: {
  paths: readonly StreamPath[]
  freestream: number
  animate: boolean
  enabled?: boolean
  active?: boolean
  smoothPaths?: boolean
  referenceSpeed?: number
}) {
  const size = useThree((s) => s.size)
  const invalidate = useThree((s) => s.invalidate)
  const geometry = useMemo(() => ribbonGeometry(paths, referenceSpeed), [paths, referenceSpeed])
  const shown = useRef({ speed: freestream, opacity: enabled && freestream > 0 ? 1 : 0 })
  const mesh = useRef<T.Mesh>(null)

  const previousGeometry = useRef<T.BufferGeometry | null>(null)
  const uniforms = useMemo(
    () => ({
      viewportPx: { value: new T.Vector2(1, 1) },
      travel: { value: 0 },
      shapeMix: { value: 1 },
      density: { value: 1 },
    }),
    [],
  )
  useLayoutEffect(() => {
    if (!smoothPaths) return
    const previous = previousGeometry.current
    if (previous === geometry) return
    const compatible = previous?.attributes.position.count === geometry.attributes.position.count
    for (const [name, history] of [
      ['position', 'lastPosition'],
      ['pathTangent', 'lastTangent'],
      ['profile', 'lastProfile'],
    ]) {
      const destination = geometry.attributes[name] as T.BufferAttribute
      const source = compatible && previous ? (previous.attributes[name] as T.BufferAttribute) : destination
      // Capture the currently displayed curve, even when a pointer drag interrupts an unfinished morph.
      const from = compatible && previous ? (previous.attributes[history] as T.BufferAttribute) : source
      const a = from.array,
        b = source.array,
        weight = uniforms.shapeMix.value
      const buffer = new Float32Array(a.length)
      for (let i = 0; i < a.length; i++) buffer[i] = a[i] + (b[i] - a[i]) * weight
      geometry.setAttribute(history, new T.BufferAttribute(buffer, destination.itemSize))
    }
    previousGeometry.current = geometry
    uniforms.shapeMix.value = compatible ? 0 : 1
    invalidate()
  }, [geometry, smoothPaths, uniforms, invalidate])
  useLayoutEffect(() => {
    uniforms.viewportPx.value.set(Math.max(1, size.width), Math.max(1, size.height))
    invalidate()
  }, [uniforms, size.width, size.height, paths.length, enabled, freestream, invalidate])
  useFrame((_, dt) => {
    if (!active) return
    const target = enabled && freestream > 0 ? 1 : 0
    const state = shown.current
    const k = motionFraction(dt)
    state.opacity = freestream === 0 ? 0 : followValue(state.opacity, target, k)
    uniforms.shapeMix.value = followValue(uniforms.shapeMix.value, 1, k)
    state.speed = followValue(state.speed, freestream, k)
    uniforms.density.value = Math.min(1, Math.sqrt(40 / Math.max(1, paths.length))) * state.opacity
    if (mesh.current) mesh.current.visible = state.opacity > 0
    if (state.opacity !== target || state.speed !== freestream || uniforms.shapeMix.value !== 1)
      invalidate()
    if (animate && freestream > 0) uniforms.travel.value += Math.min(dt, 0.1) * state.speed * 0.062
  })
  useEffect(() => () => geometry.dispose(), [geometry])
  if (!paths.length) return null
  return (
    <mesh ref={mesh} geometry={geometry} renderOrder={3} raycast={() => {}}>
      <shaderMaterial
        defines={smoothPaths ? morphDefines : nativeDefines}
        side={T.DoubleSide}
        forceSinglePass
        depthWrite={false}
        transparent
        uniforms={uniforms}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
      />
    </mesh>
  )
}
