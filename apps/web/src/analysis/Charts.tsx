import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { init, use, type EChartsCoreOption, type EChartsType } from 'echarts/core'
import { CustomChart, LineChart, RadarChart, type CustomSeriesOption } from 'echarts/charts'
import { GridComponent, TooltipComponent, RadarComponent, LegendComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import { type AeroResult, type VehicleModel } from '../engine'
import { shortNames } from '../parts'
import {
  coefficient,
  numeric,
  signed,
  waterfall,
  type Coefficient,
  type Quantity,
  type RunData,
  type SweepAxis,
} from './model'

use([
  CustomChart,
  LineChart,
  RadarChart,
  GridComponent,
  TooltipComponent,
  RadarComponent,
  LegendComponent,
  SVGRenderer,
])
export const A_COLOR = '#00E5FF',
  B_COLOR = '#B59CFF'
const gridColor = 'rgba(188, 203, 222, 0.14)'
const chartFont = '"IBM Plex Mono", "PingFang SC", "Microsoft YaHei", monospace'
const base: EChartsCoreOption = {
  animationDuration: 0,
  animationDurationUpdate: 170,
  animationEasingUpdate: 'cubicOut',
  textStyle: { fontFamily: chartFont, color: '#C0CAD6', fontSize: 12 },
}
const tip = {
  renderMode: 'richText',
  confine: true,
  backgroundColor: 'rgba(12, 15, 21, 0.95)',
  borderColor: 'rgba(182, 208, 227, 0.32)',
  borderRadius: 5,
  shadowColor: 'rgba(0, 0, 0, 0.4)',
  shadowBlur: 12,
  shadowOffsetY: 3,
  textStyle: { color: '#EAF1F8', fontFamily: chartFont, fontSize: 12 },
  axisPointer: { lineStyle: { color: 'rgba(0, 229, 255, 0.55)' } },
}
const axis = {
  axisLine: { lineStyle: { color: 'rgba(188, 203, 222, 0.32)' } },
  axisLabel: { color: '#B0BDCC', fontSize: 11, fontFamily: chartFont },
  axisTick: { show: false },
}
const lines = { lineStyle: { color: gridColor, type: 'dashed' } }
function Chart({
  option,
  label,
  className = '',
  live = false,
}: {
  option: EChartsCoreOption
  label: string
  className?: string
  live?: boolean
}) {
  const host = useRef<HTMLDivElement>(null),
    instance = useRef<EChartsType | null>(null)
  useLayoutEffect(() => {
    const node = host.current!,
      chart = init(node, undefined, { renderer: 'svg' })
    instance.current = chart
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => chart.resize())
    })
    observer.observe(node)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      chart.dispose()
      instance.current = null
    }
  }, [])
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const draw = () =>
      instance.current?.setOption(
        { ...base, ...option, animation: !live && !motion.matches },
        { replaceMerge: ['series'] },
      )
    draw()
    motion.addEventListener('change', draw)
    return () => motion.removeEventListener('change', draw)
  }, [option, live])
  return <div className={'echart ' + className} ref={host} role="img" aria-label={label} />
}
export function WaterfallChart({ r, field, model }: { r: AeroResult; field: Quantity; model: VehicleModel | undefined }) {
  const option = useMemo(() => {
    const steps = waterfall(r, field, model),
      labels = steps.map((s) => (s.id === 'total' ? '整车' : shortNames[s.id]))
    const lo = Math.min(0, ...steps.map((s) => Math.min(s.start, s.end))),
      hi = Math.max(0, ...steps.map((s) => Math.max(s.start, s.end)))
    const rough = Math.max(1, hi - lo) / 5,
      magnitude = 10 ** Math.floor(Math.log10(rough))
    const interval = ([1, 2, 2.5, 5, 10].find((n) => n >= rough / magnitude) ?? 10) * magnitude
    const renderItem: CustomSeriesOption['renderItem'] = (params, api) => {
      const i = params.dataIndex,
        step = steps[i],
        p = api.coord([i, step.start]),
        q = api.coord([i, step.end])
      const pitch = Math.abs(api.coord([1, 0])[0] - api.coord([0, 0])[0]),
        width = Math.min(48, pitch * 0.56)
      const color =
        step.id === 'total'
          ? A_COLOR
          : step.value < 0
            ? '#FF6B00'
            : step.value === 0
              ? '#95A2B3'
              : '#00E676'
      return {
        type: 'group',
        children: [
          ...(i < steps.length - 1
            ? [
                {
                  type: 'line' as const,
                  shape: { x1: q[0] + width / 2, x2: q[0] + pitch - width / 2, y1: q[1], y2: q[1] },
                  style: { stroke: 'rgba(179, 198, 218, 0.48)', lineDash: [3, 3] },
                  silent: true,
                },
              ]
            : []),
          {
            type: 'rect',
            shape: {
              x: p[0] - width / 2,
              y: Math.min(p[1], q[1]),
              width,
              height: Math.max(1, Math.abs(q[1] - p[1])),
              r: 0,
            },
            style: { fill: color, fillOpacity: 0.46, stroke: color, strokeOpacity: 0.82, lineWidth: 1 },
          },
          {
            type: 'text',
            x: q[0],
            y: Math.min(p[1], q[1]) - 6,
            style: {
              text: step.id === 'total' ? numeric(step.value, 0) : signed(step.value, 0),
              fill: color,
              align: 'center',
              verticalAlign: 'bottom',
              font: '11px "IBM Plex Mono", monospace',
            },
            silent: true,
          },
        ],
      }
    }
    return {
      grid: { left: 60, right: 18, top: 32, bottom: 34 },
      xAxis: { ...axis, type: 'category', data: labels, axisLabel: { ...axis.axisLabel, interval: 0 } },
      yAxis: {
        ...axis,
        type: 'value',
        interval,
        min: Math.floor(lo / interval) * interval,
        max: Math.max(interval, Math.ceil(hi / interval) * interval),
        splitLine: lines,
        axisLabel: { ...axis.axisLabel, formatter: (n: number) => numeric(n, 0) },
      },
      tooltip: {
        ...tip,
        trigger: 'item',
        formatter: (item: { dataIndex: number }) => {
          const s = steps[item.dataIndex]
          return (
            labels[item.dataIndex] + '  ' + signed(s.value) + ' N\n累计  ' + numeric(s.end, 1) + ' N'
          )
        },
      },
      series: [
        {
          type: 'custom',
          id: 'component-load',
          renderItem,
          encode: { x: 0, y: [1, 2] },
          data: steps.map((s, i) => [i, s.start, s.end]),
        },
      ],
    }
  }, [r, field, model])
  if (r.air.speedMS === 0) return <div className="empty-chart">无来流 · 各分组载荷均为 0 N</div>
  return (
    <div className="plot-scroll">
      <Chart
        option={option}
        className="waterfall-plot"
        label={
          (field === 'dragN' ? '阻力' : '下压力') + '分组累计瀑布图，单位牛顿。各项数值见套件贡献表。'
        }
      />
    </div>
  )
}
export const coeffNames: Record<Coefficient, string> = { clDown: 'CL↓', cd: 'CD', liftDragRatio: 'L/D' }
export function CoefficientChart({
  a,
  b,
  metric,
  axis: variable,
}: {
  a: RunData
  b: RunData
  metric: Coefficient
  axis: SweepAxis
}) {
  const option = useMemo(() => {
    const xUnit = variable === 'speed' ? 'km/h' : 'mm'
    return {
      grid: { left: 46, right: 12, top: 13, bottom: 29 },
      xAxis: {
        ...axis,
        type: 'value',
        min: 'dataMin',
        max: 'dataMax',
        splitNumber: 3,
        splitLine: { show: false },
      },
      yAxis: {
        ...axis,
        type: 'value',
        scale: true,
        splitNumber: 3,
        splitLine: lines,
        axisLabel: { ...axis.axisLabel, formatter: (x: number) => Number(x.toPrecision(4)).toString() },
      },
      tooltip: {
        ...tip,
        trigger: 'axis',
        formatter: (items: { seriesName: string; value: [number, number | null] }[]) => {
          if (!items.length) return ''
          return (
            numeric(items[0].value[0], 0) +
            ' ' +
            xUnit +
            '\n' +
            items.map((it) => it.seriesName + '  ' + numeric(it.value[1], 3)).join('\n')
          )
        },
      },
      series: [a, b].map((run, i) => ({
        id: i ? 'B' : 'A',
        type: 'line',
        name: i ? '方案 B' : '方案 A',
        data: run.sweeps[variable].map((p) => [p.x, p[metric]]),
        connectNulls: false,
        showSymbol: false,
        symbolSize: 4,
        lineStyle: { color: i ? B_COLOR : A_COLOR, width: i ? 2 : 2.5, type: i ? 'dashed' : 'solid' },
        itemStyle: { color: i ? B_COLOR : A_COLOR },
      })),
    }
  }, [a, b, metric, variable])
  return (
    <div className="coefficient-plot">
      <div>
        <strong>{coeffNames[metric]}</strong>
        <span>
          A {numeric(coefficient(a.result, metric), 3)} <i /> B{' '}
          {numeric(coefficient(b.result, metric), 3)}
        </span>
      </div>
      <Chart
        option={option}
        label={
          coeffNames[metric] + ' 双方案' + (variable === 'height' ? '离地间隙' : '风速') + '扫描曲线'
        }
      />
    </div>
  )
}
export function EfficiencyRadar({ shared }: { shared: { name: string; a: number; b: number }[] }) {
  const option = useMemo(() => {
    if (shared.length < 3) return null
    const values = shared.flatMap((s) => [s.a, s.b]),
      min = Math.min(0, Math.floor(Math.min(...values))),
      max = Math.max(1, Math.ceil(Math.max(...values)))
    return {
      radar: {
        indicator: shared.map((s) => ({ name: s.name, min, max })),
        splitNumber: 4,
        radius: '64%',
        axisName: { color: '#C2CDDA', fontSize: 12 },
        splitArea: { areaStyle: { color: ['rgba(134, 163, 193, 0.055)', 'rgba(134, 163, 193, 0.015)'] } },
        splitLine: { lineStyle: { color: gridColor } },
        axisLine: { lineStyle: { color: gridColor } },
      },
      tooltip: tip,
      series: [
        {
          type: 'radar',
          id: 'kit-efficiency',
          data: ['a', 'b'].map((key, i) => ({
            name: i ? '方案 B' : '方案 A',
            value: shared.map((v) => (key === 'a' ? v.a : v.b)),
            symbol: i ? 'diamond' : 'circle',
            symbolSize: i ? 5 : 4,
            lineStyle: { color: i ? B_COLOR : A_COLOR, width: 2, type: i ? 'dashed' : 'solid' },
            itemStyle: { color: i ? B_COLOR : A_COLOR },
            areaStyle: { color: i ? B_COLOR : A_COLOR, opacity: 0.06 },
          })),
        },
      ],
    }
  }, [shared])
  return option ? (
    <Chart
      option={option}
      className="radar-plot"
      label="两方案共同有效的套件效率雷达图，各轴共用相同尺度"
    />
  ) : (
    <div className="radar-empty">两套方案至少有三个可比较的套件时显示雷达图。</div>
  )
}

export function IterationChart({
  samples,
  kind,
}: {
  samples: import('../../../../packages/contracts/src/cfd.ts').IterationSample[]
  kind: 'residual' | 'forces'
}) {
  const option = useMemo(() => {
    const groups =
      kind === 'residual'
        ? (['momentumX', 'momentumY', 'momentumZ', 'continuity', 'p', 'k', 'omega'] as const)
            .filter((key) => samples.some((s) => s.residuals[key] !== undefined))
            .map((key) => ({
              name: {
                momentumX: 'X 动量',
                momentumY: 'Y 动量',
                momentumZ: 'Z 动量',
                continuity: '连续性',
                p: '压力',
                k: 'k',
                omega: 'ω',
              }[key],
              data: samples.map((p) => [
                p.iteration,
                (p.residuals[key] ?? 0) > 0 ? p.residuals[key] : null,
              ]),
            }))
        : (
            [
              { key: 'clDown', name: 'CL↓' },
              { key: 'cd', name: 'CD' },
            ] as const
          ).map(({ key, name }) => ({ name, data: samples.map((p) => [p.iteration, p[key]]) }))
    return {
      color: [A_COLOR, '#FF6B00', B_COLOR, '#00E676', '#E4C878', '#72A9FF', '#E891BE'],
      grid: { left: 65, right: 20, top: 40, bottom: 28 },
      legend: { top: 6, textStyle: { color: '#C0CAD6', fontFamily: chartFont, fontSize: 11 } },
      tooltip: { ...tip, trigger: 'axis' },
      xAxis: {
        ...axis,
        type: 'value',
        min: 'dataMin',
        max: 'dataMax',
        minInterval: 1,
        splitLine: { show: false },
      },
      yAxis: { ...axis, type: kind === 'residual' ? 'log' : 'value', scale: true, splitLine: lines },
      series: groups.map((g) => ({
        ...g,
        id: g.name,
        type: 'line',
        showSymbol: samples.length < 2,
        connectNulls: false,
      })),
    }
  }, [samples, kind])
  return (
    <Chart
      option={option}
      className="iteration-chart"
      live
      label={kind === 'residual' ? '云端作业动量与连续性残差迭代曲线' : '云端作业 CL 和 CD 迭代曲线'}
    />
  )
}
