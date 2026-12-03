import {
  KIT_IDS,
  availableKits,
  solveAeroLoads,
  installationDeltas,
  validateSetup,
  type InstallationDelta,
  type AeroResult,
  type PartId,
  type TunnelSetup,
  type VehicleModel,
} from '../engine.ts'
import { modelName } from '../parts.ts'
import type { SnapshotPayload, TunnelSnapshot } from '../../../../packages/contracts/src/cfd.ts'

export type Quantity = 'downforceN' | 'dragN'
export type Coefficient = 'clDown' | 'cd' | 'liftDragRatio'
export type SweepAxis = 'height' | 'speed'
export interface SweepPoint {
  x: number
  clDown: number | null
  cd: number | null
  liftDragRatio: number | null
}
export interface RunData {
  setup: TunnelSetup
  result: AeroResult
  installationDeltas?: InstallationDelta[]
  sweeps: Record<SweepAxis, SweepPoint[]>
}
export type SavedRun = Omit<TunnelSnapshot, 'payload'> & {
  payload: Extract<SnapshotPayload, { source: 'local-estimate' }>
  installationDeltas?: InstallationDelta[]
  sweeps: RunData['sweeps']
}
export const SNAPSHOT_PREFIX = 'aerolab:snapshot:v1:'
export const partIds: PartId[] = ['bodyWheels', ...KIT_IDS]
export const numeric = (value: number | null, decimals = 2) =>
  value === null
    ? '—'
    : value.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
export function signed(value: number | null, decimals = 1) {
  if (value === null) return '—'
  const rounded = Number(value.toFixed(decimals))
  if (rounded === 0) return numeric(0, decimals)
  return (rounded > 0 ? '+' : '') + numeric(rounded, decimals)
}
export function coefficient(r: Pick<AeroResult, Coefficient | 'air'>, key: Coefficient) {
  return r.air.speedMS > 0 ? r[key] : null
}
export function difference(a: number | null, b: number | null) {
  return a === null || b === null ? null : b - a
}
export function waterfall(result: AeroResult, field: Quantity, model?: VehicleModel) {
  let running = 0
  const kits = availableKits(model)
  const steps = result.parts.filter((p) => p.id === 'bodyWheels' || kits.includes(p.id)).map((p) => {
    const start = running
    running += p[field]
    return { id: p.id as PartId | 'total', start, end: running, value: p[field] }
  })
  return [...steps, { id: 'total' as const, start: 0, end: result[field], value: result[field] }]
}
export function sweep(s: TunnelSetup, axis: SweepAxis): SweepPoint[] {
  const coordinates =
    axis === 'height'
      ? Array.from({ length: 116 }, (_, i) => 5 + i)
      : Array.from({ length: 41 }, (_, i) => i * 10)
  // Store the actual operating point even when it falls between the standard samples.
  coordinates.push(axis === 'height' ? s.vehicle.rideHeightMm : s.boundary.windKmh)
  return [...new Set(coordinates)]
    .sort((a, b) => a - b)
    .map((x) => {
      const input =
        axis === 'height'
          ? { ...s, vehicle: { ...s.vehicle, rideHeightMm: x } }
          : { ...s, boundary: { ...s.boundary, windKmh: x } }
      const r = solveAeroLoads(input)
      return {
        x,
        clDown: coefficient(r, 'clDown'),
        cd: coefficient(r, 'cd'),
        liftDragRatio: coefficient(r, 'liftDragRatio'),
      }
    })
}
export function captureRun(setup: TunnelSetup, result: AeroResult): RunData {
  return {
    setup: structuredClone(setup),
    result: structuredClone(result),
    installationDeltas: installationDeltas(setup),
    sweeps: { height: sweep(setup, 'height'), speed: sweep(setup, 'speed') },
  }
}
export function makeSnapshot(name: string, run: RunData): SavedRun {
  const clean = name.trim()
  if (!clean || clean.length > 80) throw new Error('请输入 1–80 个字符的快照名称。')
  const frozen = structuredClone(run)
  return {
    id: crypto.randomUUID(),
    name: clean,
    createdAt: new Date().toISOString(),
    schema: 1,
    payload: {
      source: 'local-estimate',
      geometry: { kind: 'parametric', modelId: modelName(frozen.setup.vehicle.model), generatorVersion: frozen.setup.vehicle.model === 'bmw-m4-gt3' ? '1' : '3' },
      setup: frozen.setup,
      result: frozen.result,
    },
    ...(frozen.installationDeltas ? { installationDeltas: frozen.installationDeltas } : {}),
    sweeps: frozen.sweeps,
  }
}
function validNullable(value: unknown) {
  return value === null || Number.isFinite(value)
}
function readRecord(raw: string, id: string): SavedRun {
  const record = JSON.parse(raw) as SavedRun
  if (
    record.schema !== 1 ||
    record.id !== id ||
    typeof record.name !== 'string' ||
    !record.name.trim() ||
    !Number.isFinite(Date.parse(record.createdAt)) ||
    record.payload.source !== 'local-estimate'
  )
    throw new Error('Invalid snapshot')
  validateSetup(record.payload.setup)
  const r = record.payload.result
  if (
    r.source !== 'local-estimate' ||
    typeof r.modelVersion !== 'string' ||
    ![
      r.air.speedMS,
      r.downforceN,
      r.dragN,
      r.clDown,
      r.cd,
      r.downforceKgf,
      r.topSpeed.speedKmh,
      r.maxLateralG,
    ].every(Number.isFinite) ||
    ![r.frontPercent, r.rearPercent, r.liftDragRatio].every(validNullable) ||
    r.parts.length !== partIds.length ||
    !partIds.every((id) =>
      r.parts.some(
        (p) =>
          p.id === id &&
          typeof p.installed === 'boolean' &&
          Number.isFinite(p.downforceN) &&
          Number.isFinite(p.dragN) &&
          validNullable(p.efficiency) &&
          validNullable(p.sharePercent),
      ),
    )
  )
    throw new Error('Invalid saved results')
  for (const axis of ['height', 'speed'] as const) {
    const samples = record.sweeps[axis]
    if (
      !Array.isArray(samples) ||
      !samples.length ||
      !samples.every(
        (p) => Number.isFinite(p.x) && [p.cd, p.clDown, p.liftDragRatio].every(validNullable),
      )
    )
      throw new Error('Invalid sweep')
  }
  if (
    record.installationDeltas !== undefined &&
    (!Array.isArray(record.installationDeltas) ||
      !availableKits(record.payload.setup.vehicle.model).every((id) =>
        record.installationDeltas!.some(
          (p) =>
            p.id === id &&
            Number.isFinite(p.deltaDownforceN) &&
            Number.isFinite(p.deltaDragN) &&
            validNullable(p.marginalLiftDragRatio),
        ),
      ))
  )
    throw new Error('Invalid installation deltas')
  return record
}
export function loadArchive(storage: Storage): { records: SavedRun[]; skipped: number } {
  const records: SavedRun[] = []
  let skipped = 0
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (!key?.startsWith(SNAPSHOT_PREFIX)) continue
    const raw = storage.getItem(key)
    if (raw === null) continue
    try {
      records.push(readRecord(raw, key.slice(SNAPSHOT_PREFIX.length)))
    } catch {
      skipped++
    }
  }
  records.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
  return { records, skipped }
}
