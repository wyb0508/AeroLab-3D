import { useId, useState } from 'react'
import {
  SlidersHorizontal,
  Wind,
  Ruler,
  ChevronDown,
  Layers3,
  Eye,
  EyeOff,
  Box,
  LockKeyhole,
  CircleDot,
  Settings2,
} from 'lucide-react'
import {
  availableKits,
  type AeroResult,
  type Boundary,
  type PartId,
  type TunnelSetup,
  type Vehicle,
} from './engine'
import type { Visibility } from './viewport/ParametricCar'
import { modelName, partNames } from './parts'
export type PanelTab = 'parameters' | 'assembly'
function Range({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
  ticks = false,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit: string
  onChange: (v: number) => void
  ticks?: boolean
}) {
  const id = useId(),
    [draft, setDraft] = useState<string | null>(null)
  const commit = (n: number) => {
    const next = Number(
      (min + Math.round((Math.min(max, Math.max(min, n)) - min) / step) * step).toFixed(4),
    )
    if (next !== value) onChange(next)
  }
  return (
    <div className="range-field">
      <div className="range-label">
        <label htmlFor={id}>{label}</label>
        <span className="numeric">
          <input
            type="number"
            aria-label={label + '数值'}
            value={draft ?? value}
            min={min}
            max={max}
            step={step}
            onFocus={() => setDraft(String(value))}
            onChange={(e) => {
              setDraft(e.target.value)
              const n = e.target.valueAsNumber
              if (Number.isFinite(n) && n >= min && n <= max) commit(n)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
            onBlur={() => {
              if (draft !== null && draft.trim() && Number.isFinite(Number(draft))) commit(Number(draft))
              setDraft(null)
            }}
          />
          <em>{unit}</em>
        </span>
      </div>
      <input
        id={id}
        className="slider"
        type="range"
        aria-valuetext={value + ' ' + unit}
        value={value}
        min={min}
        max={max}
        step={step}
        style={{ '--progress': ((value - min) / (max - min)) * 100 + '%' } as React.CSSProperties}
        onChange={(e) => commit(e.target.valueAsNumber)}
      />
      {ticks && (
        <div className="ticks">
          <span>{min}</span>
          <span>
            {max} {unit}
          </span>
        </div>
      )}
    </div>
  )
}
export function Switch({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string
  checked: boolean
  onChange: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className="switch"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={onChange}
    >
      <span />
    </button>
  )
}
type Props = {
  setup: TunnelSetup
  result: AeroResult
  setSetup: React.Dispatch<React.SetStateAction<TunnelSetup>>
  tab: PanelTab
  setTab: (v: PanelTab) => void
  visibility: Visibility
  setVisibility: React.Dispatch<React.SetStateAction<Visibility>>
  selected: PartId
  setSelected: (id: PartId) => void
}
export function Controls({
  setup: s,
  result: r,
  setSetup,
  tab,
  setTab,
  visibility,
  setVisibility,
  selected,
  setSelected,
}: Props) {
  const v = s.vehicle,
    b = s.boundary
  const gt3 = v.model === 'bmw-m4-gt3'
  const kitIds = availableKits(v.model)
  const names = partNames(v.model)
  const vehicle = <K extends keyof Vehicle>(key: K, val: Vehicle[K]) =>
    setSetup((old) => ({ ...old, vehicle: { ...old.vehicle, [key]: val } }))
  const env = <K extends keyof Boundary>(key: K, val: Boundary[K]) =>
    setSetup((old) => ({ ...old, boundary: { ...old.boundary, [key]: val } }))
  const wing = (id: 'frontWing' | 'rearWing', key: keyof Vehicle['frontWing'], val: number) =>
    setSetup((old) => ({
      ...old,
      vehicle: { ...old.vehicle, [id]: { ...old.vehicle[id], [key]: val } },
    }))
  const installedCount = kitIds.filter((id) => s.installed[id]).length
  const record = r.parts.find((p) => p.id === selected)!
  return (
    <aside className="panel controls inspector" aria-label="实验配置">
      <div className="panel-head">
        <SlidersHorizontal size={16} />
        <h2>实验配置</h2>
      </div>
      <div className="panel-tabs">
        <button aria-pressed={tab === 'parameters'} onClick={() => setTab('parameters')}>
          工况参数
        </button>
        <button aria-pressed={tab === 'assembly'} onClick={() => setTab('assembly')}>
          套件装配
        </button>
      </div>
      <div className="panel-scroll" key={tab}>
        {tab === 'parameters' ? (
          <>
            <section className="control-section">
              <h3>
                <Wind />
                来流条件
              </h3>
              <Range
                label="自由流风速"
                unit="km/h"
                value={b.windKmh}
                min={0}
                max={400}
                ticks
                onChange={(n) => env('windKmh', n)}
              />
              <Range
                label="侧偏角"
                unit="°"
                value={b.yawDeg}
                min={-15}
                max={15}
                step={0.5}
                onChange={(n) => env('yawDeg', n)}
              />
            </section>
            <section className="control-section">
              <h3>
                <Ruler />
                几何调节
              </h3>
              <Range
                label="离地间隙"
                unit="mm"
                value={v.rideHeightMm}
                min={5}
                max={120}
                onChange={(n) => vehicle('rideHeightMm', n)}
              />
              {!gt3 && <Range
                label="前翼攻角"
                unit="°"
                value={v.frontWing.angleDeg}
                min={-10}
                max={35}
                step={0.5}
                onChange={(n) => wing('frontWing', 'angleDeg', n)}
              />}
              <Range
                label="尾翼攻角"
                unit="°"
                value={v.rearWing.angleDeg}
                min={-10}
                max={35}
                step={0.5}
                onChange={(n) => wing('rearWing', 'angleDeg', n)}
              />
              <Range
                label="扩散器倾角"
                unit="°"
                value={v.diffuserAngleDeg}
                min={0}
                max={30}
                step={0.5}
                onChange={(n) => vehicle('diffuserAngleDeg', n)}
              />
            </section>
            <section className="control-section toggles">
              <h3>
                <Settings2 />
                边界条件
              </h3>
              <div>
                移动地面
                <Switch
                  label="移动地面"
                  checked={b.movingGround}
                  onChange={() => env('movingGround', !b.movingGround)}
                />
              </div>
              <div>
                旋转车轮
                <Switch
                  label="旋转车轮"
                  checked={b.rotatingWheels}
                  onChange={() => env('rotatingWheels', !b.rotatingWheels)}
                />
              </div>
              {!gt3 && <div>
                开启 DRS
                <Switch
                  label="开启 DRS"
                  checked={s.drsOpen && s.installed.rearWing}
                  disabled={!s.installed.rearWing}
                  onChange={() => setSetup((old) => ({ ...old, drsOpen: !old.drsOpen }))}
                />
              </div>}
            </section>
            <details className="advanced">
              <summary>
                更多工程参数
                <ChevronDown size={15} />
              </summary>
              {gt3 && <dl className="gt3-dimensions">
                <div><dt>基准长 × 宽 × 高</dt><dd>5,020 × 2,040 × 1,308 mm</dd></div>
                <div><dt>轴距</dt><dd>2,917 mm</dd></div>
                <div><dt>前 / 后轮距</dt><dd>1,705 / 1,698 mm</dd></div>
                <div><dt>拟合尾翼翼展</dt><dd>约 1,820 mm</dd></div>
              </dl>}
              {!gt3 && <Range
                label="轴距"
                unit="m"
                value={v.wheelbaseM}
                min={2.6}
                max={4.2}
                step={0.01}
                onChange={(n) => vehicle('wheelbaseM', n)}
              />}
              <Range
                label={gt3 ? '迎风面积估算' : '迎风面积'}
                unit="m²"
                value={v.frontalAreaM2}
                min={1.1}
                max={gt3 ? 2.7 : 2.0}
                step={0.01}
                onChange={(n) => vehicle('frontalAreaM2', n)}
              />
              <Range
                label="整车质量"
                unit="kg"
                value={v.massKg}
                min={500}
                max={gt3 ? 1600 : 1200}
                onChange={(n) => vehicle('massKg', n)}
              />
              {!gt3 && <Range
                label="前翼翼展"
                unit="m"
                value={v.frontWing.spanM}
                min={1.3}
                max={2.2}
                step={0.01}
                onChange={(n) => wing('frontWing', 'spanM', n)}
              />}
              {!gt3 && <Range
                label="尾翼翼展"
                unit="m"
                value={v.rearWing.spanM}
                min={0.9}
                max={1.7}
                step={0.01}
                onChange={(n) => wing('rearWing', 'spanM', n)}
              />}
              <Range
                label="海拔"
                unit="m"
                value={b.altitudeM}
                min={0}
                max={4000}
                step={10}
                onChange={(n) => env('altitudeM', n)}
              />
              <Range
                label="环境温度"
                unit="°C"
                value={b.temperatureC}
                min={-10}
                max={45}
                onChange={(n) => env('temperatureC', n)}
              />
            </details>
          </>
        ) : (
          <>
            <div className="assembly-head">
              <h3>
                <Layers3 />
                {gt3 ? modelName(v.model) : '开轮式赛车'}
              </h3>
              <span>
                {installedCount} / {kitIds.length}
              </span>
            </div>
            <div className="assembly-legend">
              <span>部件名称</span>
              <span>显示</span>
              <span>装配</span>
            </div>
            {(['bodyWheels', ...kitIds] as PartId[]).map((id) => {
              const enabled = id === 'bodyWheels' || s.installed[id]
              return (
                <div className={'part-row ' + (selected === id ? 'chosen' : '')} key={id}>
                  <button
                    className="part-name"
                    onClick={() => setSelected(id)}
                    aria-pressed={selected === id}
                  >
                    <Box size={15} />
                    {names[id]}
                  </button>
                  <button
                    className="part-eye"
                    aria-label={(visibility[id] ? '隐藏' : '显示') + names[id]}
                    aria-pressed={visibility[id]}
                    disabled={!enabled}
                    onClick={() => setVisibility((prev) => ({ ...prev, [id]: !prev[id] }))}
                  >
                    {visibility[id] ? <Eye size={15} /> : <EyeOff size={15} />}
                  </button>
                  {id === 'bodyWheels' ? (
                    <span className="fixed-note" title="车体与车轮固定装配" aria-label="固定装配">
                      <LockKeyhole size={13} />
                    </span>
                  ) : (
                    <Switch
                      label={'装配' + names[id]}
                      checked={s.installed[id]}
                      onChange={() =>
                        setSetup((old) => ({
                          ...old,
                          installed: { ...old.installed, [id]: !old.installed[id] },
                        }))
                      }
                    />
                  )}
                </div>
              )
            })}
            <div className="part-info">
              <h3>
                <CircleDot />
                {names[selected]}
              </h3>
              <dl>
                <div>
                  <dt>下压力</dt>
                  <dd>{record.downforceN.toFixed(1)} N</dd>
                </div>
                <div>
                  <dt>阻力</dt>
                  <dd>{record.dragN.toFixed(1)} N</dd>
                </div>
                <div>
                  <dt>下压力贡献</dt>
                  <dd>{record.sharePercent?.toFixed(1) ?? '—'} %</dd>
                </div>
              </dl>
              <p>眼睛控制视口显示，装配开关同步更新气动载荷。</p>
            </div>
          </>
        )}
      </div>
    </aside>
  )
}
