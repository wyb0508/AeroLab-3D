import { memo, useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Environment } from '@react-three/drei/core/Environment'
import { Lightformer } from '@react-three/drei/core/Lightformer'
import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping } from '@react-three/postprocessing'
import { SMAAPreset, ToneMappingMode } from 'postprocessing'
import { HalfFloatType, MathUtils, type DirectionalLight } from 'three'

/** Reflector cards live in a separate environment scene, so they never obstruct an inspection camera. */
export const StudioLighting = memo(function StudioLighting() {
  return (
    <>
      <Environment resolution={256} frames={1} environmentIntensity={0.74}>
        <color attach="background" args={['#40494f']} />
        <Lightformer
          position={[0, 4.5, 0.85]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[9.0, 0.61, 1]}
          intensity={4.0}
          color="#e9f4ff"
        />
        <Lightformer
          position={[0, 4.1, -1.1]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[8.8, 0.32, 1]}
          intensity={3}
          color="#d1e6ef"
        />
        <Lightformer position={[-1.2, 2.3, 4]} scale={[6.5, 1.18, 1]} intensity={2.5} color="#e3edfa" />
        <Lightformer
          position={[3.8, 2.1, -3.8]}
          scale={[5.0, 0.42, 1]}
          intensity={1.8}
          color="#ffe0bb"
        />
        <Lightformer position={[-5.5, 1.2, -0.8]} scale={[3, 2, 1]} intensity={1.85} color="#dbe5e9" />
      </Environment>
      <hemisphereLight args={['#e3edf0', '#848886', 0.66]} />
      <directionalLight
        position={[-3.6, 6.1, 3.4]}
        color="#e0efff"
        intensity={1.85}
        castShadow
        shadow-mapSize-width={1536}
        shadow-mapSize-height={1536}
        shadow-camera-near={0.25}
        shadow-camera-far={20}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={6}
        shadow-camera-bottom={-6}
        shadow-bias={-0.00022}
        shadow-normalBias={0.009}
      />
      <directionalLight position={[3.2, 3.2, -4.5]} color="#ffdfbd" intensity={0.82} />
      <directionalLight position={[1.8, 3, 5]} color="#c7dfe8" intensity={0.4} />
      <UndertrayLight />
    </>
  )
})

/** An inspection lamp reveals the floor strakes when looking upward through the road cutaway. */
function UndertrayLight() {
  const ref = useRef<DirectionalLight>(null)
  useFrame(({ camera }) => {
    if (ref.current)
      ref.current.intensity = 1.6 * (1 - MathUtils.smoothstep(camera.position.y, -0.55, 0.08))
  })
  return <directionalLight ref={ref} position={[1, -4, 1.7]} color="#e1edf5" intensity={0} />
}

export function ShadowUpdate({ revision }: { revision: unknown }) {
  const gl = useThree((s) => s.gl)
  const invalidate = useThree((s) => s.invalidate)
  useLayoutEffect(() => {
    // Rigid wheel rotation and flow animation have constant envelopes; update on assembly and visibility edits.
    gl.shadowMap.autoUpdate = false
    gl.shadowMap.needsUpdate = true
    invalidate()
  }, [gl, invalidate, revision])
  return null
}

export function Finishing() {
  const gl = useThree((s) => s.gl)
  if (!gl.extensions.has('EXT_color_buffer_float')) return null
  return (
    <EffectComposer multisampling={0} frameBufferType={HalfFloatType}>
      <N8AO
        halfRes
        quality="medium"
        aoRadius={0.26}
        distanceFalloff={0.65}
        intensity={1.38}
        color="black"
      />
      <Bloom
        luminanceThreshold={1.1}
        luminanceSmoothing={0.18}
        mipmapBlur
        levels={4}
        radius={0.57}
        intensity={0.19}
      />
      <SMAA preset={SMAAPreset.HIGH} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  )
}
