import { useMemo, useState } from 'react'
import { ChartNoAxesCombined, Table2, Gauge, Scale, CornerUpRight, Wind } from 'lucide-react'
import { availableKits, installationDeltas, type TunnelSetup, type AeroResult } from '../engine'
import { Telemetry } from '../Telemetry'
import { partNames } from '../parts'
import { numeric, signed, type Quantity } from './model'
import { WaterfallChart } from './Charts'
import SolverMonitor from './SolverMonitor'

function ContribTable({ s, r }: { s: TunnelSetup; r: AeroResult }) {
  const [mode, setMode] = useState<'surface' | 'delta'>('surface')
  const deltas = useMemo(() => installationDeltas(s), [s])
  const surface = mode === 'surface'
  const kits = availableKits(s.vehicle.model)
  const names = partNames(s.vehicle.model)
  return (
    <section className="analysis-card">
      <div className="analysis-head">
        <h2>
          <Table2 />
          套件贡献表
        </h2>
        <div className="segmented">
          <button aria-pressed={surface} onClick={() => setMode('surface')}>
            分组载荷
          </button>
          <button aria-pressed={!surface} onClick={() => setMode('delta')}>
            装拆增量
          </button>
        </div>
      </div>
      <div className="table-scroll">
        <table className="data-table">
          <caption className="sr-only">
            各套件{surface ? '表面载荷、效率与贡献率' : '单独装拆对整车的影响'}
          </caption>
          <thead>
            <tr>
              <th scope="col">部件</th>
              <th>装配状态</th>
              <th>{surface ? '下压力' : 'Δ 下压力'} (N)</th>
              <th>{surface ? '阻力' : 'Δ 阻力'} (N)</th>
              <th>{surface ? '独立 L/D' : 'ΔF↓ / ΔD'}</th>
              {surface && <th>净下压力占比</th>}
            </tr>
          </thead>
          <tbody>
            {r.parts
              .filter((p) => p.id === 'bodyWheels' ? surface : kits.includes(p.id))
              .map((p) => {
                const d = deltas.find((d) => d.id === p.id)
                const efficiency = surface
                  ? p.dragN !== 0
                    ? p.efficiency
                    : null
                  : (d?.marginalLiftDragRatio ?? null)
                return (
                  <tr key={p.id}>
                    <th scope="row">{names[p.id]}</th>
                    <td className={'kit-status ' + (!p.installed ? 'off' : '')}>
                      {p.id === 'bodyWheels' ? '固定' : p.installed ? '已装配' : '已拆除'}
                    </td>
                    <td>{surface ? numeric(p.downforceN, 1) : signed(d!.deltaDownforceN)}</td>
                    <td>{surface ? numeric(p.dragN, 1) : signed(d!.deltaDragN)}</td>
                    <td>{numeric(efficiency, 2)}</td>
                    {surface && (
                      <td>
                        <span className="load-share">
                          {p.sharePercent !== null && (
                            <i aria-hidden="true" data-negative={p.sharePercent < 0}>
                              <span style={{ width: Math.min(100, Math.abs(p.sharePercent)) + '%' }} />
                            </i>
                          )}
                          {p.sharePercent === null ? '—' : numeric(p.sharePercent, 1) + '%'}
                        </span>
                      </td>
                    )}
                  </tr>
                )
              })}
          </tbody>
          {surface && (
            <tfoot>
              <tr>
                <th scope="row">整车合计</th>
                <td />
                <td>{numeric(r.downforceN, 1)}</td>
                <td>{numeric(r.dragN, 1)}</td>
                <td>{numeric(r.liftDragRatio)}</td>
                <td>{Math.abs(r.downforceN) > 1e-9 ? '100.0%' : '—'}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="panel-note">
        {surface
          ? '下压力向下为正。负贡献表示该分组产生向上升力。'
          : '每行固定其余套件，计算装上该件与拆除该件的整车差值。各行可包含相同的气动干扰，不能相加。'}
      </p>
    </section>
  )
}
export default function LiveAnalysis({ s, r }: { s: TunnelSetup; r: AeroResult }) {
  const [field, setField] = useState<Quantity>('downforceN')
  const balance = r.frontPercent !== null && r.frontPercent >= 0 && r.frontPercent <= 100
  return (
    <div className="analysis-content">
      <Telemetry s={s} r={r} full />
      <div className="performance-strip">
        <div className="performance-balance">
          <h3>
            <Scale />
            前后轴载荷
          </h3>
          <div className="balance-values">
            <span>
              前 <b>{numeric(r.frontAxleN, 0)} N</b>
            </span>
            <span>
              后 <b>{numeric(r.rearAxleN, 0)} N</b>
            </span>
          </div>
          {balance ? (
            <div
              className="balance-track"
              role="img"
              aria-label={`前轴 ${numeric(r.frontPercent, 1)}%，后轴 ${numeric(r.rearPercent, 1)}%`}
            >
              <i style={{ width: r.frontPercent + '%' }} />
            </div>
          ) : (
            <small>当前轴荷不适用百分比分配条</small>
          )}
        </div>
        <div>
          <h3>
            <Gauge />
            极速估算
          </h3>
          <strong>
            {r.topSpeed.rangeLimited ? '≥' : ''}
            {numeric(r.topSpeed.speedKmh, 1)} <em>km/h</em>
          </strong>
          <small>轮上功率 {numeric(s.vehicle.wheelPowerKw, 0)} kW</small>
        </div>
        <div>
          <h3>
            <CornerUpRight />
            弯道侧向极限
          </h3>
          <strong>
            {numeric(r.maxLateralG)} <em>g</em>
          </strong>
          <small>整车质量 {numeric(s.vehicle.massKg, 0)} kg</small>
        </div>
      </div>
      <div className="load-analysis">
        <section className="analysis-card">
          <div className="analysis-head">
            <h2>
              <ChartNoAxesCombined />
              载荷瀑布图
            </h2>
            <div className="segmented">
              <button aria-pressed={field === 'downforceN'} onClick={() => setField('downforceN')}>
                下压力
              </button>
              <button aria-pressed={field === 'dragN'} onClick={() => setField('dragN')}>
                阻力
              </button>
            </div>
          </div>
          <div className="chart-caption">
            <span>分组累计 · N</span>
            <span className="plot-legend">
              <i className="swatch lime" />
              增加
              <i className="swatch coral" />
              减少
              <i className="swatch cyan" />
              整车
            </span>
          </div>
          <WaterfallChart r={r} field={field} model={s.vehicle.model} />
        </section>
        <ContribTable s={s} r={r} />
      </div>
      <SolverMonitor />
      <div className="air-strip">
        <Wind size={16} />
        <span>
          动压 <b>{numeric(r.air.dynamicPressurePa, 1)} Pa</b>
        </span>
        <span>
          空气密度 <b>{numeric(r.air.densityKgM3, 3)} kg/m³</b>
        </span>
        <span>
          Re <b>{r.air.reynoldsWheelbase.toExponential(2)}</b>
        </span>
        <span>
          Ma <b>{numeric(r.air.mach, 3)}</b>
        </span>
      </div>
    </div>
  )
}
