import type { AeroResult, TunnelSetup } from '../engine'
import type { SolvedField } from '../cfd/types'
import { FLOW_GRADIENT, PRESSURE_GRADIENT } from './flowPalette'

export function FieldLegend({
  solved,
  result,
  setup,
  streams,
}: {
  solved: SolvedField | null
  result: AeroResult
  setup: TunnelSetup
  streams: boolean
}) {
  const hasPressure = solved !== null || result.air.speedMS > 0
  return (
    <div className="field-legend" aria-label={solved ? 'OpenFOAM 壁面压力系数色标' : '经验压力系数色标'}>
      <strong>
        {solved ? '壁面' : '表面'} <span>Cp</span>
      </strong>
      {hasPressure ? (
        <>
          <div className="field-scale">
            <div style={{ background: PRESSURE_GRADIENT }} />
            <span>−2</span>
            <span>−1</span>
            <span>0</span>
            <span>+1</span>
          </div>
          <span className="field-extent">
            {solved ? (
              <>
                场范围 <b>{solved.cpRange.map((v) => v.toFixed(2)).join(' ～ ')}</b>
              </>
            ) : (
              setup.installed.floor && (
                <>
                  车底平均 <b>{result.floor.meanCp.toFixed(3)}</b>
                </>
              )
            )}
          </span>
          {solved && streams && (
            <span className="field-velocity">
              |U| <i style={{ background: FLOW_GRADIENT }} />0 ～{' '}
              {((solved.setup.boundary.windKmh / 3.6) * 1.5).toFixed(1)} m/s
            </span>
          )}
        </>
      ) : (
        <span>零风速 · Cp 未定义</span>
      )}
    </div>
  )
}
