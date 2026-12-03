import { useEffect, useState } from 'react'
import { ChevronDown, Radio } from 'lucide-react'
import { CfdClient, decodeEvent } from '../../../../packages/contracts/src/cfdClient.ts'
import type { IterationSample, Job, JobPhase } from '../../../../packages/contracts/src/cfd.ts'
import { IterationChart } from './Charts'

const phases: Record<JobPhase, string> = {
  queued: '排队中',
  meshing: '划分网格',
  solving: '求解中',
  inferring: '代理推理',
  postprocessing: '后处理',
  succeeded: '结果已生成',
  failed: '作业失败',
  cancelling: '正在取消',
  cancelled: '已取消',
}
export default function SolverMonitor() {
  const [endpoint, setEndpoint] = useState(String(import.meta.env.VITE_CFD_API_URL ?? '/api/v1')),
    [id, setId] = useState('')
  const [connection, setConnection] = useState<{ endpoint: string; id: string } | null>(null)
  const [state, setState] = useState<{ job: Job | null; samples: IterationSample[]; error: string }>({
    job: null,
    samples: [],
    error: '',
  })
  const [kind, setKind] = useState<'residual' | 'forces'>('residual')
  useEffect(() => {
    if (!connection) return
    const { endpoint, id } = connection
    const controller = new AbortController(),
      signal = controller.signal
    const client = new CfdClient({ baseUrl: endpoint })
    let timer = 0,
      cursor = 0,
      history: IterationSample[] = []
    async function poll() {
      try {
        const job = await client.job(id, signal)
        if (
          job.id !== id ||
          !Object.hasOwn(phases, job.phase) ||
          typeof job.solver !== 'string' ||
          !Number.isSafeInteger(job.latestSeq) ||
          job.latestSeq < cursor ||
          !(
            job.progress === null ||
            (Number.isFinite(job.progress) && job.progress >= 0 && job.progress <= 1)
          )
        )
          throw new Error('网关返回了无效的作业状态。')
        while (cursor < job.latestSeq) {
          const page = await client.events(job.id, cursor, 512, signal)
          const before = cursor
          for (const raw of page.items) {
            const e = decodeEvent(JSON.stringify(raw), job.id, cursor)
            if (!e) continue
            if (e.type === 'iteration') {
              const sample = e.sample
              const residuals = sample?.residuals
              if (
                !sample ||
                !Number.isSafeInteger(sample.iteration) ||
                sample.iteration < 0 ||
                !residuals ||
                typeof sample.normalization !== 'string' ||
                ![sample.clDown, sample.cd].every((v) => v === null || Number.isFinite(v)) ||
                ![
                  residuals.momentumX,
                  residuals.momentumY,
                  residuals.momentumZ,
                  residuals.continuity,
                ].every((v) => v === null || (Number.isFinite(v) && v >= 0))
              ) {
                throw new Error('网关返回了无效的迭代数据。')
              }
              history.push(sample)
            }
            cursor = e.seq
          }
          history = history.slice(-1000)
          if (cursor === before) throw new Error('作业事件记录存在缺口。')
        }
        if (signal.aborted) return
        setState({ job, samples: [...history], error: job.fault?.message ?? '' })
        if (!['failed', 'succeeded', 'cancelled'].includes(job.phase))
          timer = window.setTimeout(poll, 1500)
      } catch (err) {
        if (!signal.aborted)
          setState((old) => ({
            ...old,
            error:
              err instanceof SyntaxError
                ? '地址未返回 CFD API 数据，请检查网关地址。'
                : err instanceof Error
                  ? err.message
                  : '网关连接失败。',
          }))
      }
    }
    void poll()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [connection])
  const last = state.samples.at(-1)
  return (
    <details className="analysis-card monitor">
      <summary>
        <span>
          <Radio size={16} />
          云端求解监控
        </span>
        <small>
          {state.job ? phases[state.job.phase] : connection ? '连接作业' : '未连接'}{' '}
          <ChevronDown size={14} />
        </small>
      </summary>
      <form
        className="monitor-form"
        onSubmit={(e) => {
          e.preventDefault()
          setState({ job: null, samples: [], error: '' })
          setConnection({ endpoint: endpoint.trim(), id: id.trim() })
        }}
      >
        <label>
          CFD 网关
          <input
            aria-label="CFD 网关"
            required
            value={endpoint}
            onChange={(e) => setEndpoint(e.target.value)}
          />
        </label>
        <label>
          作业 ID
          <input required aria-label="作业 ID" value={id} onChange={(e) => setId(e.target.value)} />
        </label>
        <button className="btn secondary" disabled={!id.trim() || !endpoint.trim()}>
          连接作业
        </button>
        {connection && (
          <button
            type="button"
            className="small-action"
            onClick={() => {
              setConnection(null)
              setState({ job: null, samples: [], error: '' })
            }}
          >
            断开监控
          </button>
        )}
      </form>
      {state.error && (
        <p className="warn panel-note" role="alert">
          {state.error}
        </p>
      )}
      {state.job ? (
        <>
          <div className="chart-caption">
            <span>
              {state.job.solver.toUpperCase()} · {phases[state.job.phase]}
              {state.job.progress === null ? '' : ' · ' + Math.round(state.job.progress * 100) + '%'}
              {last ? ' · 迭代 ' + last.iteration : ''}
            </span>
            {last && (
              <div className="segmented">
                <button aria-pressed={kind === 'residual'} onClick={() => setKind('residual')}>
                  方程残差
                </button>
                <button aria-pressed={kind === 'forces'} onClick={() => setKind('forces')}>
                  气动系数
                </button>
              </div>
            )}
          </div>
          {last ? (
            <>
              <IterationChart samples={state.samples} kind={kind} />
              <p className="panel-note">
                横轴为迭代步。保留最近 1,000 个样本。
                {kind === 'residual' ? '正残差采用对数轴。归一化定义 ' + last.normalization : ''}
              </p>
            </>
          ) : (
            <p className="panel-note">此作业尚无方程迭代数据。</p>
          )}
        </>
      ) : (
        <p className="panel-note">
          连接已有作业可读取求解进度、残差和 CL / CD 迭代历程。本地估算直接给出稳态载荷。
        </p>
      )}
    </details>
  )
}
