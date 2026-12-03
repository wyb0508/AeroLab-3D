import { useMemo, useEffect } from 'react'
import { useThree, useFrame } from '@react-three/fiber'
import * as T from 'three'

/** Screen-space triad oriented by the actual orbit camera, including underbody views. */
export function useAxes(ref: React.RefObject<SVGSVGElement | null>) {
  const camera = useThree((s) => s.camera)
  const axes = useMemo(
    () => [new T.Vector3(1, 0, 0), new T.Vector3(0, 1, 0), new T.Vector3(0, 0, 1)],
    [],
  )
  const state = useMemo(
    () => ({
      previous: new T.Quaternion(0, 0, 0, 0),
      inverse: new T.Quaternion(),
      tmp: new T.Vector3(),
    }),
    [],
  )
  useEffect(() => {
    state.previous.set(0, 0, 0, 0)
  }, [camera, state])
  useFrame(() => {
    if (!ref.current || state.previous.equals(camera.quaternion)) return
    state.previous.copy(camera.quaternion)
    state.inverse.copy(camera.quaternion).invert()
    axes.forEach((axis, i) => {
      const g = ref.current!.children[i],
        p = state.tmp.copy(axis).applyQuaternion(state.inverse)
      const line = g.children[0],
        label = g.children[1]
      line.setAttribute('x2', String(31 + p.x * 19))
      line.setAttribute('y2', String(29 - p.y * 19))
      label.setAttribute('x', String(31 + p.x * 25))
      label.setAttribute('y', String(32 - p.y * 25))
    })
  })
}
