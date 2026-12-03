import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Cpu, ChevronDown, ScanEye, Play } from 'lucide-react'
import type { IterationSample, MeshQuality, EventPage } from '../../../../packages/contracts/src/cfd'
import type { TunnelSetup } from '../engine'
import type { LocalJob, SolvedField } from './types'
const Iterations = lazy(() => import('../analysis/Charts').then((m) => ({ default: m.IterationChart })))
const api = '/api/v1'
const phases = {
  queued: '等待计算',
  meshing: '网格划分',
  solving: '方程求解',
  postprocessing: '场后处理',
  succeeded: '结果就绪',
  failed: '作业失败',
  cancelling: '取消中',
  cancelled: '已取消',
  inferring: '推理中',
}
async function read<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(api + path, init)
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new Error('本机 OpenFOAM 后端未连接。请启动 Docker 求解服务。')
  const body = await response.json()
  if (!response.ok) throw new Error(body.error?.message ?? '求解服务未能处理请求')
  return body as T
}
export function SolverPanel({
  setup,
  onView,
}: {
  setup: TunnelSetup
  onView: (field: SolvedField) => void
}) {
  const [quality, setQuality] = useState<MeshQuality>('coarse')
  const [limit, setLimit] = useState(200)
  const [job, setJob] = useState<LocalJob | null>(null)
  const [id, setId] = useState('')
  const [samples, setSamples] = useState<IterationSample[]>([])
  const [error, setError] = useState(''),
    [busy, setBusy] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [kind, setKind] = useState<'residual' | 'forces'>('residual')
  const generation = useRef(0)
  const gate = useRef(false)
  const requested = new URLSearchParams(window.location.search).get('foamJob')
  const linkedId = requested && /^[0-9a-f]{32}$/.test(requested) ? requested : null
  const autoInspect = useRef(
    linkedId && new URLSearchParams(window.location.search).get('field') === '1' ? linkedId : null,
  )
  useEffect(() => {
    const controller = new AbortController()
    const initial = generation.current
    read<LocalJob | null>(linkedId ? '/jobs/' + linkedId : '/local-jobs/latest', {
      signal: controller.signal,
    })
      .then((latest) => {
        if (latest && !controller.signal.aborted && generation.current === initial) {
          setJob(latest)
          setId(latest.id)
        }
      })
      .catch((e) => {
        if (linkedId && !controller.signal.aborted) setError((e as Error).message)
      })
    return () => controller.abort()
  }, [linkedId])
  useEffect(() => {
    if (!id) return
    let cursor = 0,
      timer = 0
    const history: IterationSample[] = []
    const controller = new AbortController(),
      init = { signal: controller.signal }
    async function poll() {
      try {
        const state = await read<LocalJob>('/jobs/' + id, init)
        while (cursor < state.latestSeq) {
          const page = await read<EventPage>('/jobs/' + id + '/events?afterSeq=' + cursor, init)
          if (!page.items.length) throw new Error('求解日志缺少事件')
          for (const e of page.items) {
            if (e.jobId !== id || e.seq !== cursor + 1) throw new Error('求解日志的作业或序号不匹配')
            if (e.type === 'iteration') history.push(e.sample)
            cursor = e.seq
          }
        }
        if (controller.signal.aborted) return
        setJob(state)
        setSamples([...history])
        setError('')
        if (!['succeeded', 'failed', 'cancelled'].includes(state.phase))
          timer = window.setTimeout(poll, 1000)
      } catch (e) {
        if (!controller.signal.aborted) {
          setError((e as Error).message)
          timer = window.setTimeout(poll, 3000)
        }
      }
    }
    void poll()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [id])
  async function submit() {
    if (gate.current) return
    gate.current = true
    generation.current++
    autoInspect.current = null
    const frozen = structuredClone(setup)
    setError('')
    setBusy('准备赛车表面…')
    try {
      const { exportCar } = await import('./exportCar')
      const { surface, sha256, patches } = await exportCar(frozen)
      const form = new FormData()
      form.set('surface', surface, frozen.vehicle.model === 'bmw-m4-gt3' ? 'BMW-M4-GT3.stl' : 'AL-01.stl')
      form.set('case', JSON.stringify({ setup: frozen, patches, sha256, quality, maxIterations: limit }))
      setBusy('提交工况…')
      const next = await read<LocalJob>('/local-jobs', {
        method: 'POST',
        body: form,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
      })
      setJob(next)
      setSamples([])
      setId(next.id)
      setExpanded(true)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
      gate.current = false
    }
  }
  async function view() {
    if (!job || gate.current) return
    gate.current = true
    setBusy('读取场数据…')
    setError('')
    try {
      const field = await read<SolvedField>('/jobs/' + job.id + '/fields')
      if (
        field.jobId !== job.id ||
        field.geometrySha256 !== job.geometrySha256 ||
        field.cp.length * 3 !== field.triangles.length ||
        !field.lines.length
      )
        throw new Error('场数据与当前作业不匹配')
      onView(field)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
      gate.current = false
    }
  }
  useEffect(() => {
    if (job?.phase === 'succeeded' && autoInspect.current === job.id) {
      autoInspect.current = null
      void view()
    }
  }, [job?.id, job?.phase])
  const running = job && !['succeeded', 'failed', 'cancelled'].includes(job.phase)
  return (
    <section className="foam-panel panel" aria-label="本机 OpenFOAM 求解">
      <div className="foam-toolbar">
        <h2>
          <Cpu size={17} /> OpenFOAM <small>本机 Docker</small>
        </h2>
        <div className="foam-actions">
          <label>
            网格{' '}
            <select value={quality} onChange={(e) => setQuality(e.target.value as MeshQuality)}>
              <option value="coarse">粗略</option>
              <option value="standard">标准</option>
              <option value="fine">精细</option>
            </select>
          </label>
          <label>
            迭代上限{' '}
            <select value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
              {[40, 80, 200, 500, 1500].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <button
            className="btn primary"
            disabled={!!busy || !!running || setup.boundary.windKmh === 0}
            onClick={submit}
          >
            <Play size={14} />
            {busy || '提交 OpenFOAM'}
          </button>
          {job?.phase === 'succeeded' && (
            <button className="btn secondary" disabled={!!busy} onClick={view}>
              <ScanEye size={15} />
              查看求解场
            </button>
          )}
        </div>
      </div>
      {setup.boundary.windKmh === 0 && <p className="panel-note">设置非零来流后可提交稳态风洞作业。</p>}
      {error && (
        <p className="panel-note warn" role="alert">
          {error}
        </p>
      )}
      {job && (
        <>
          <button className="foam-job" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            <b
              className={
                'job-state ' +
                (job.phase === 'failed' ? 'fault' : job.converged === false ? 'unconverged' : '')
              }
            >
              <i aria-hidden="true" />
              {phases[job.phase]}
            </b>
            <code title={job.id}>{job.id.slice(0, 8)}</code>
            <span>{job.phase === 'failed' ? '查看失败原因' : job.detail}</span>
            {job.cells !== undefined && <small>{job.cells.toLocaleString()} 单元</small>}
            {job.iteration !== undefined && (
              <small>
                迭代 {job.iteration} / {job.maxIterations}
              </small>
            )}
            <ChevronDown className="job-expand" size={14} />
          </button>
          {running && <progress aria-label="作业阶段进度" value={job.progress ?? undefined} max={1} />}
          {expanded && (
            <div className="foam-monitor">
              <p className={job.fault ? 'panel-note warn' : 'panel-note'}>
                {job.fault?.message ??
                  '作业 ' + job.id + ' · 输入表面 ' + job.triangleCount.toLocaleString() + ' 三角形'}
              </p>
              {samples.length > 0 && (
                <>
                  <div className="segmented">
                    <button aria-pressed={kind === 'residual'} onClick={() => setKind('residual')}>
                      方程残差
                    </button>
                    <button aria-pressed={kind === 'forces'} onClick={() => setKind('forces')}>
                      气动系数
                    </button>
                  </div>
                  <Suspense fallback={<p>正在加载曲线…</p>}>
                    <Iterations samples={samples} kind={kind} />
                  </Suspense>
                  <p className="panel-note">{samples[0].normalization}</p>
                </>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}
