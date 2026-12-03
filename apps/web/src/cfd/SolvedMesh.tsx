import { useEffect, useMemo } from 'react'
import * as T from 'three'
import type { SolvedField } from './types'
import { FlowRibbons } from '../viewport/FlowRibbons'
import { solvedPressureFragment, solvedPressureVertex } from '../viewport/shaders/pressureShaders'

export function SolvedMesh({
  field,
  streams,
  animate,
}: {
  field: SolvedField
  streams: boolean
  animate: boolean
}) {
  const geometry = useMemo(() => {
    const indexed = new T.BufferGeometry()
    indexed.setAttribute('position', new T.Float32BufferAttribute(field.points, 3))
    indexed.setIndex(field.triangles)
    // Smooth only the lighting normals. The scientific quantity remains the wall-cell value.
    indexed.computeVertexNormals()
    const surface = indexed.toNonIndexed()
    indexed.dispose()
    const values = new Float32Array(field.triangles.length)
    field.cp.forEach((cp, face) => values.fill(cp, face * 3, face * 3 + 3))
    surface.setAttribute('cellCp', new T.BufferAttribute(values, 1))
    return surface
  }, [field])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <group>
      <mesh geometry={geometry} castShadow>
        <shaderMaterial
          vertexShader={solvedPressureVertex}
          fragmentShader={solvedPressureFragment}
          side={T.DoubleSide}
        />
      </mesh>
      <FlowRibbons
        enabled={streams}
        paths={field.lines}
        freestream={field.setup.boundary.windKmh / 3.6}
        animate={animate}
      />
    </group>
  )
}
