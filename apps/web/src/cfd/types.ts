import type { Job, MeshQuality } from '../../../../packages/contracts/src/cfd'
import type { TunnelSetup } from '../engine'

export interface WallPatch {
  name: string
  wheelCenter?: [number, number, number]
  wheelRadiusM?: number
}
export interface LocalJob extends Job {
  detail: string
  quality: MeshQuality
  maxIterations: number
  triangleCount: number
  cells?: number
  iteration?: number
  converged?: boolean
  geometrySha256: string
}
export interface SolvedField {
  jobId: string
  geometrySha256: string
  iteration: number
  setup: TunnelSetup
  points: number[]
  triangles: number[]
  cp: number[] // One value per triangle, copied from its wall face
  cpRange: [number, number]
  lines: number[][] // Packed x, y, z, |U| in canonical world coordinates
}
