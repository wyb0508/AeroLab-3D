import { useMemo, useState } from 'react'
import {
  ArrowLeftRight,
  Camera,
  ChartNoAxesCombined,
  ChevronDown,
  GitCompareArrows,
  Layers3,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { availableKits, baselineSetup, solveAero, type TunnelSetup } from '../engine'
import { modelName, partNames, shortNames } from '../parts'
import {
  captureRun,
  coefficient,
  difference,
  numeric,
  partIds,
  signed,
  type Coefficient,
  type RunData,
  type SavedRun,
  type SweepAxis,
} from './model'
import { CoefficientChart, coeffNames, EfficiencyRadar } from './Charts'

const metrics: Coefficient[] = ['clDown', 'cd', 'liftDragRatio']
const pairKey = 'aerolab:comparison:v1'
type Pair = { a: string; b: string }
function readPair(): Pair {
  try {
    const pair = JSON.parse(localStorage.getItem(pairKey) ?? 'null')
    if (typeof pair?.a === 'string' && typeof pair?.b === 'string') return { a: pair.a, b: pair.b }
  } catch {}
  return { a: '', b: '' }
}
function stamp(iso: string) {
  return new Date(iso).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}
function conditions(s: TunnelSetup): [string, string][] {
  const b = s.boundary,
    v = s.vehicle,
    on = (v: boolean) => (v ? '开启' : '关闭')
  const gt3 = v.model === 'bmw-m4-gt3'
  return [
    ['车型', modelName(v.model)],
    ['来流风速', b.windKmh + ' km/h'],
    ['侧偏角', b.yawDeg + '°'],
    ['海拔', b.altitudeM + ' m'],
    ['温度', b.temperatureC + ' °C'],
    ['空气密度输入', b.densityOverrideKgM3 === null ? '随环境计算' : b.densityOverrideKgM3 + ' kg/m³'],
    ['移动地面', on(b.movingGround)],
    ['旋转车轮', on(b.rotatingWheels)],
    ['离地间隙', v.rideHeightMm + ' mm'],
    ['前翼攻角', gt3 ? '不适用' : v.frontWing.angleDeg + '°'],
    ['尾翼攻角', v.rearWing.angleDeg + '°'],
    ['扩散器倾角', v.diffuserAngleDeg + '°'],
    ['前翼面积', gt3 ? '不适用' : v.frontWing.areaM2 + ' m²'],
    ['尾翼面积', v.rearWing.areaM2 + ' m²'],
    ['前翼翼展', gt3 ? '不适用' : v.frontWing.spanM + ' m'],
    ['尾翼翼展', v.rearWing.spanM + ' m'],
    ['DRS 指令', gt3 ? '不适用' : on(s.drsOpen)],
    ['参考迎风面积', v.frontalAreaM2 + ' m²'],
    ['底板面积', v.floorAreaM2 + ' m²'],
    ['轴距', v.wheelbaseM + ' m'],
    ['车轮半径', v.wheelRadiusM + ' m'],
    ['整车质量', v.massKg + ' kg'],
    ['静态前轴比例', numeric(v.staticFrontFraction * 100, 2) + '%'],
    ['轮上功率', v.wheelPowerKw + ' kW'],
    ['滚阻系数', String(v.rollingResistance)],
    ['轮胎摩擦系数', String(v.tireFriction)],
    ...Object.entries(s.installed).map(([id, on]): [string, string] => [
      shortNames[id as keyof typeof s.installed],
      !availableKits(v.model).includes(id as keyof typeof s.installed) ? '不适用' : on ? '已装配' : '已拆除',
    ]),
  ]
}
interface Choice {
  id: string
  name: string
  time: string
  run: RunData
  record?: SavedRun
}
function SourceCard({
  side,
  choice,
  all,
  onSelect,
  onLoad,
}: {
  side: 'A' | 'B'
  choice: Choice
  all: Choice[]
  onSelect: (v: string) => void
  onLoad: (s: SavedRun) => void
}) {
  const { setup: s, result: r } = choice.run
  return (
    <section className={'source-card side-' + side}>
      <div className="source-heading">
        <i className="side-line" aria-hidden="true" />
        <div>
          <h2>方案 {side}</h2>
          <small>{modelName(s.vehicle.model)} · {choice.time}</small>
        </div>
        {choice.record && (
          <button
            className="small-action"
            title={'将方案 ' + side + ' 载入工作台'}
            onClick={() => onLoad(choice.record!)}
          >
            <RotateCcw size={13} />
            载入工况
          </button>
        )}
      </div>
      <div className="source-select">
        <select
          aria-label={'方案 ' + side + ' 来源'}
          value={choice.id}
          onChange={(e) => onSelect(e.target.value)}
        >
          {all.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.record && all.some((other) => other.id !== c.id && other.name === c.name)
                ? ' · ' + stamp(c.record.createdAt)
                : ''}
            </option>
          ))}
        </select>
        <ChevronDown size={15} />
      </div>
      <div className="condition-tags">
        <span>
          来流 <b>{s.boundary.windKmh} km/h</b>
        </span>
        <span>
          离地 <b>{s.vehicle.rideHeightMm} mm</b>
        </span>
        <span>
          尾翼 <b>{s.vehicle.rearWing.angleDeg}°</b>
        </span>
        {!s.installed.rearWing ? <span>尾翼已拆除</span> : s.vehicle.model !== 'bmw-m4-gt3' && <span>{s.drsOpen ? 'DRS 开' : 'DRS 关'}</span>}
      </div>
      <div className="source-metrics">
        {metrics.map((m) => (
          <div key={m}>
            <span>{coeffNames[m]}</span>
            <strong data-testid={'compare-' + side + '-' + m}>{numeric(coefficient(r, m), 3)}</strong>
          </div>
        ))}
      </div>
      <div className="source-note">
        本地估算 <span>{r.modelVersion}</span>
      </div>
    </section>
  )
}
export default function Compare({
  s,
  r,
  records,
  notice,
  onLoad,
  onRemove,
  onSave,
}: {
  s: TunnelSetup
  r: RunData['result']
  records: SavedRun[]
  notice: string
  onLoad: (record: SavedRun) => void
  onRemove: (id: string) => void
  onSave: () => void
}) {
  const [basis, setBasis] = useState<'surface' | 'delta'>('surface')
  const [pair, setPair] = useState(readPair),
    [axis, setAxis] = useState<SweepAxis>('height'),
    [confirm, setConfirm] = useState(''),
    [error, setError] = useState('')
  const baseline = useMemo(() => {
    const setup = baselineSetup(s.vehicle.model)
    return captureRun(setup, solveAero(setup))
  }, [s.vehicle.model])
  const live = useMemo(() => captureRun(s, r), [s, r])
  const sources = useMemo<Choice[]>(
    () => [
      { id: 'baseline', name: modelName(baseline.setup.vehicle.model) + ' 基准工况', time: '模型默认配置', run: baseline },
      { id: 'live', name: '当前工作台工况', time: '随工作台参数更新', run: live },
      ...records.map((record) => ({
        id: record.id,
        name: record.name,
        time: stamp(record.createdAt),
        record,
        run: {
          setup: record.payload.setup,
          result: record.payload.result,
          ...(record.installationDeltas ? { installationDeltas: record.installationDeltas } : {}),
          sweeps: record.sweeps,
        },
      })),
    ],
    [records, live, baseline],
  )
  const a =
    sources.find((c) => c.id === pair.a) ??
    sources.find((c) => c.id === (records[1]?.id ?? records[0]?.id ?? 'baseline'))!
  const b = sources.find((c) => c.id === pair.b) ?? (records.length > 1 ? sources[2] : sources[1])
  function select(next: Pair) {
    setPair(next)
    try {
      localStorage.setItem(pairKey, JSON.stringify(next))
    } catch {
      setError('浏览器无法保存对比选择，本次对比仍可使用。')
    }
  }
  const rows = useMemo(
    () =>
      partIds
        .filter((id) => id === 'bodyWheels' || [a, b].some((side) => availableKits(side.run.setup.vehicle.model).includes(id)))
        .filter((id) => basis === 'surface' || id !== 'bodyWheels')
        .map((id) => {
          function cell(run: RunData) {
            if (id !== 'bodyWheels' && !availableKits(run.setup.vehicle.model).includes(id)) return { value: null, text: '不适用' }
            const p = run.result.parts.find((p) => p.id === id)!
            if (basis === 'delta') {
              const value =
                run.installationDeltas?.find((v) => v.id === id)?.marginalLiftDragRatio ?? null
              return { value, text: numeric(value) }
            }
            const value = p.installed && p.dragN !== 0 ? p.efficiency : null
            return { value, text: p.installed ? numeric(value) : '已拆除' }
          }
          return { id, a: cell(a.run), b: cell(b.run) }
        }),
    [a.run, b.run, basis],
  )
  const radar = useMemo(
    () =>
      rows.flatMap((row) =>
        row.id !== 'bodyWheels' && row.a.value !== null && row.b.value !== null
          ? [{ name: shortNames[row.id], a: row.a.value, b: row.b.value }]
          : [],
      ),
    [rows],
  )
  const bConditions = new Map(conditions(b.run.setup)),
    diff = conditions(a.run.setup).filter(([key, val]) => bConditions.get(key) !== val)
  return (
    <div className="compare-content">
      <div className="compare-toolbar">
        <span>
          <GitCompareArrows size={16} />
          对比来源
        </span>
        <button className="small-action" onClick={() => select({ a: b.id, b: a.id })}>
          <ArrowLeftRight size={14} />
          交换 A/B
        </button>
      </div>
      <div className="source-grid">
        <SourceCard
          side="A"
          all={sources}
          choice={a}
          onSelect={(id) => select({ a: id, b: b.id })}
          onLoad={onLoad}
        />
        <SourceCard
          side="B"
          all={sources}
          choice={b}
          onSelect={(id) => select({ a: a.id, b: id })}
          onLoad={onLoad}
        />
      </div>
      <div className="diff-strip">
        <strong>
          差值 <b>B − A</b>
        </strong>
        {metrics.map((m) => (
          <span key={m}>
            {coeffNames[m]}{' '}
            <b data-testid={'diff-' + m}>
              {signed(difference(coefficient(a.run.result, m), coefficient(b.run.result, m)), 3)}
            </b>
          </span>
        ))}
      </div>
      <details className="conditions-diff">
        <summary>
          工况差异{' '}
          <span>
            {diff.length} 项 <ChevronDown size={14} />
          </span>
        </summary>
        {diff.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>参数</th>
                  <th>方案 A</th>
                  <th>方案 B</th>
                </tr>
              </thead>
              <tbody>
                {diff.map(([k, v]) => (
                  <tr key={k}>
                    <th scope="row">{k}</th>
                    <td>{v}</td>
                    <td>{bConditions.get(k)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="panel-note">两份输入工况一致。</p>
        )}
      </details>
      <section className="analysis-card">
        <div className="analysis-head">
          <h2>
            <ChartNoAxesCombined />
            系数响应曲线
          </h2>
          <div className="segmented">
            <button aria-pressed={axis === 'height'} onClick={() => setAxis('height')}>
              离地扫描
            </button>
            <button aria-pressed={axis === 'speed'} onClick={() => setAxis('speed')}>
              风速扫描
            </button>
          </div>
        </div>
        <div className="chart-caption">
          <span>
            横轴 · {axis === 'height' ? '离地间隙 (mm)' : '来流风速 (km/h)'}，其余条件取各自方案
          </span>
          <span className="plot-legend">
            <i className="line-a" />
            方案 A<i className="line-b" />
            方案 B
          </span>
        </div>
        <div className="curve-grid">
          {metrics.map((m) => (
            <CoefficientChart key={m} a={a.run} b={b.run} metric={m} axis={axis} />
          ))}
        </div>
      </section>
      <section className="analysis-card">
        <div className="analysis-head">
          <h2>
            <Layers3 />
            套件效率对比
          </h2>
          <div className="segmented">
            <button aria-pressed={basis === 'surface'} onClick={() => setBasis('surface')}>
              独立 L/D
            </button>
            <button aria-pressed={basis === 'delta'} onClick={() => setBasis('delta')}>
              装拆效率
            </button>
          </div>
        </div>
        <div className="efficiency-grid">
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>部件</th>
                  <th>方案 A</th>
                  <th>方案 B</th>
                  <th>B − A</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <th scope="row">{a.run.setup.vehicle.model === b.run.setup.vehicle.model ? partNames(a.run.setup.vehicle.model)[row.id] : shortNames[row.id]}</th>
                    <td>{row.a.text}</td>
                    <td>{row.b.text}</td>
                    <td>{signed(difference(row.a.value, row.b.value), 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="radar-wrap">
            <EfficiencyRadar shared={radar} />
            <small>可比较套件 · 各轴同尺度</small>
          </div>
        </div>
        {basis === 'delta' && (
          <p className="panel-note">
            装拆效率为整车 Δ下压力 / Δ阻力，包含套件间的气动干扰。缺少已存增量或阻力差为零时显示 —。
          </p>
        )}
      </section>
      <section className="analysis-card">
        <div className="analysis-head">
          <h2>
            <Camera />
            快照记录 <em>{records.length}</em>
          </h2>
          <span className="dim">当前浏览器 · 本地保存</span>
        </div>
        {notice && <p className="panel-note warn">{notice}</p>}
        {error && (
          <p role="alert" className="panel-note warn">
            {error}
          </p>
        )}
        {records.length ? (
          <ul className="archive-list">
            {records.map((record) => (
              <li key={record.id}>
                <div>
                  <strong>{record.name}</strong>
                  <small>
                    {modelName(record.payload.setup.vehicle.model)} · {stamp(record.createdAt)} · {record.payload.setup.boundary.windKmh} km/h ·{' '}
                    {record.payload.setup.vehicle.rideHeightMm} mm
                  </small>
                </div>
                <div className="record-actions">
                  <button onClick={() => select({ a: record.id, b: b.id })}>设为 A</button>
                  <button onClick={() => select({ a: a.id, b: record.id })}>设为 B</button>
                  {confirm === record.id ? (
                    <>
                      <button
                        className="danger"
                        onClick={() => {
                          try {
                            onRemove(record.id)
                            setConfirm('')
                          } catch {
                            setError('无法删除本地快照。')
                          }
                        }}
                      >
                        确认删除
                      </button>
                      <button onClick={() => setConfirm('')}>取消</button>
                    </>
                  ) : (
                    <button aria-label={'删除快照 ' + record.name} onClick={() => setConfirm(record.id)}>
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="archive-empty">
            还没有已保存的工况。<button onClick={onSave}>保存当前工况</button>
          </div>
        )}
      </section>
    </div>
  )
}
