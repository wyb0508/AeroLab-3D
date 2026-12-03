import { useMemo } from 'react'
import { Activity, ArrowUpRight } from 'lucide-react'
import { solveAeroLoads, type AeroResult, type TunnelSetup } from './engine'

function Trace({ values, current }: { values: number[]; current: number }) {
  const lo = Math.min(...values)
  const span = Math.max(1e-8, Math.max(...values) - lo)
  const points = values.map((val, i) => [(i * 88) / (values.length - 1), 24 - ((val - lo) / span) * 19])
  const line = points.map((p) => p.join(',')).join(' ')
  const t = Math.max(0, Math.min(points.length - 1, (current - 8) / 4))
  const i = Math.floor(t)
  const y = points[i][1] + (points[Math.min(points.length - 1, i + 1)][1] - points[i][1]) * (t - i)
  return (
    <svg viewBox="-2 0 93 29" className="trace" aria-hidden="true">
      <path d="M0 25h88" stroke="currentColor" strokeOpacity=".2" strokeDasharray="1 3" />
      <polyline fill="none" stroke="currentColor" strokeWidth="1.25" points={line} />
      {current >= 8 && current <= 96 && (
        <circle cx={(t * 88) / (values.length - 1)} cy={y} r="2.2" fill="currentColor" />
      )}
    </svg>
  )
}

export function Telemetry({
  s,
  r,
  full = false,
  onOpen,
}: {
  s: TunnelSetup
  r: AeroResult
  full?: boolean
  onOpen?: () => void
}) {
  const scan = useMemo(
    () =>
      Array.from({ length: 23 }, (_, i) =>
        solveAeroLoads({ ...s, vehicle: { ...s.vehicle, rideHeightMm: 8 + i * 4 } }),
      ),
    [s],
  )
  const metrics = [
    {
      key: 'downforceN',
      label: '总下压力',
      value: Math.round(r.downforceN).toLocaleString('en-US'),
      unit: 'N',
      sub: 'CL↓',
      more: r.air.speedMS ? r.clDown.toFixed(3) : '—',
      formula: 'F↓ = ½ρV²S CL↓',
    },
    {
      key: 'dragN',
      label: '空气阻力',
      value: Math.round(r.dragN).toLocaleString('en-US'),
      unit: 'N',
      sub: 'CD',
      more: r.air.speedMS ? r.cd.toFixed(3) : '—',
      formula: 'D = ½ρV²S CD',
    },
    {
      key: 'liftDragRatio',
      label: '升阻比',
      value: r.liftDragRatio?.toFixed(2) ?? '—',
      unit: 'L/D',
      sub: '侧向极限',
      more: r.maxLateralG.toFixed(2) + ' g',
      formula: 'L/D = CL↓ / CD',
    },
    {
      key: 'frontPercent',
      label: '前轴气动平衡',
      value: r.frontPercent?.toFixed(1) ?? '—',
      unit: '%',
      sub: '后轴',
      more: r.rearPercent === null ? '—' : r.rearPercent.toFixed(1) + '%',
      formula: 'F前 / F↓ × 100%',
    },
  ] as const
  return (
    <section
      className={'telemetry instrument-bank ' + (full ? 'tele-full' : '')}
      aria-label="气动遥测 · 本地估算"
    >
      <div className="tele-head">
        <h2>
          <Activity size={15} />
          气动遥测
        </h2>
        <small className="tele-source">本地估算</small>
        <div className="tele-meta">
          <span className="scan-caption">
            离地扫描 <b>8–96 mm</b>
          </span>
          {onOpen && (
            <button className="open-analysis" onClick={onOpen}>
              完整遥测 <ArrowUpRight size={13} />
            </button>
          )}
        </div>
      </div>
      <div className="tele-grid">
        {metrics.map((m) => (
          <div className="metric" key={m.key}>
            <div className="metric-label">{m.label}</div>
            <div className="reading" data-testid={m.key}>
              {m.value}
              <span>{m.unit}</span>
            </div>
            <div className="metric-detail">
              <span>
                {m.sub} <b>{m.more}</b>
              </span>
              {scan.some((p) => p[m.key] !== null) && (
                <Trace values={scan.map((p) => p[m.key] ?? 0)} current={s.vehicle.rideHeightMm} />
              )}
            </div>
            {full && (
              <div className="metric-formula">
                <span>{m.formula}</span>
                {m.key === 'downforceN' && (
                  <span>{r.downforceKgf.toLocaleString('en-US', { maximumFractionDigits: 1 })} kgf</span>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
