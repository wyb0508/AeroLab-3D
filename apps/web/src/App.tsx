import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Camera,
  GitCompareArrows,
  SlidersHorizontal,
  Box,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Warehouse,
  FolderClosed,
  Radio,
  Focus,
  Grid2X2,
  Layers3,
  Maximize,
  Minimize,
  MousePointer2,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  Triangle,
  Waves,
  Wind,
  X,
  MoveRight,
} from 'lucide-react'
import { baselineSetup, KIT_IDS, solveAero, type PartId, type TunnelSetup, type VehicleModel } from './engine'
import { modelName } from './parts'
import { Axes } from './viewport/Axes'
import { Controls, type PanelTab } from './Controls'
import { SolverPanel } from './cfd/SolverPanel'
import { FieldLegend } from './viewport/FieldLegend'
import type { SolvedField } from './cfd/types'
import { Telemetry } from './Telemetry'
import { captureRun, type RunData, type SavedRun } from './analysis/model'
import { useArchive } from './analysis/archive'
import { SaveSnapshot } from './analysis/SaveSnapshot'
import type { Visibility, ViewMode } from './viewport/ParametricCar'
import type { CameraRequest, CameraView } from './viewport/WindTunnel'
const LiveAnalysis = lazy(() => import('./analysis/LiveAnalysis'))
const Compare = lazy(() => import('./analysis/Compare'))
const pages = { workbench: '风洞工作台', analysis: '实时遥测', compare: '方案对比' } as const
type Page = keyof typeof pages
function currentPage(): Page {
  const hash = window.location.hash.slice(1)
  return hash === 'analysis' || hash === 'compare' ? hash : 'workbench'
}
const WindTunnel = lazy(() => import('./viewport/WindTunnel'))
const allVisible = () => Object.fromEntries(['bodyWheels', ...KIT_IDS].map((id) => [id, true])) as Visibility
const views: Record<CameraView, string> = {
  studio: '赛车近景',
  facility: '实验室全景',
  intake: '喷口观察',
  iso: '轴测视图',
  front: '正视图',
  rear: '后视图',
  side: '侧视图',
  top: '俯视图',
  bottom: '车底仰视',
}
function initialCamera(): CameraView {
  const requested = new URLSearchParams(window.location.search).get('camera')
  return requested && Object.hasOwn(views, requested) ? (requested as CameraView) : 'studio'
}
const modules = [
  { id: 'workbench', label: '工作台', name: pages.workbench, Icon: Wind },
  { id: 'analysis', label: '遥测', name: pages.analysis, Icon: Activity },
  { id: 'compare', label: '对比', name: 'A/B 对比', Icon: GitCompareArrows },
] as const
const modes = [
  { id: 'material', name: '实体', Icon: Box },
  { id: 'cp', name: 'Cp 云图', Icon: Layers3 },
  { id: 'mesh', name: '网格', Icon: Triangle },
] as const
function Brand() {
  return (
    <div className="brand" aria-label="AeroLab 3D">
      <svg viewBox="0 0 38 32" width="35" height="31" aria-hidden="true">
        <path d="M1 27 19 3h7L9 27zm12 0L28 6l9 21h-9l-3-9-6 9z" fill="currentColor" />
      </svg>
      <strong>AeroLab</strong>
      <span>3D</span>
    </div>
  )
}
function Help({ dialog }: { dialog: React.RefObject<HTMLDialogElement | null> }) {
  return (
    <dialog
      ref={dialog}
      className="help-dialog"
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current?.close()
      }}
    >
      <div className="dialog-head">
        <h2>风洞操作说明</h2>
        <button className="icon-button" aria-label="关闭说明" onClick={() => dialog.current?.close()}>
          <X size={18} />
        </button>
      </div>
      <p>
        拖动旋转，滚轮缩放，右键平移。点击赛车可查看套件载荷。关闭视口工具栏的「环境」可单独检查赛车和流场。
      </p>
      <dl>
        <div>
          <dt>实体 / Cp 云图 / 网格</dt>
          <dd>
            <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd>
          </dd>
        </div>
        <div>
          <dt>相机归位</dt>
          <dd>
            <kbd>F</kbd>
          </dd>
        </div>
        <div>
          <dt>暂停或继续动画</dt>
          <dd>
            <kbd>空格</kbd>
          </dd>
        </div>
      </dl>
      <p>
        「实验室全景」可查看喷口、收集段和滚动路面。「赛车近景」用于观察装配细节。经验 Cp 由本地模型重建；打开
        OpenFOAM 作业后，视口显示该步的壁面压力与速度场流线。暂停会冻结带面、流线光迹和车轮。
      </p>
    </dialog>
  )
}
export default function App() {
  const [solved, setSolved] = useState<SolvedField | null>(null)
  const [page, setPage] = useState<Page>(currentPage)
  const [visitedWorkbench, setVisitedWorkbench] = useState(() => currentPage() === 'workbench')
  const [mobileDock, setMobileDock] = useState<'setup' | 'readings' | 'solver'>('readings')
  const [showFacility, setShowFacility] = useState(true)
  const archive = useArchive()
  const [draft, setDraft] = useState<RunData | null>(null),
    [message, setMessage] = useState('')
  const [mobileEdit, setMobileEdit] = useState(false)
  const [setup, setSetup] = useState(() => baselineSetup('bmw-m4-gt3')),
    r = useMemo(() => solveAero(setup), [setup])
  const modelSetups = useRef<Partial<Record<VehicleModel, TunnelSetup>>>({})
  const [mode, setMode] = useState<ViewMode>('material'),
    [tab, setTab] = useState<PanelTab>('parameters')
  const [visibility, setVisibility] = useState(allVisible),
    [selected, setSelected] = useState<PartId>('bodyWheels')
  const [animate, setAnimate] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const useReducedMotion = () => {
      if (media.matches) setAnimate(false)
    }
    media.addEventListener('change', useReducedMotion)
    return () => media.removeEventListener('change', useReducedMotion)
  }, [])
  const [streams, setStreams] = useState(true),
    [grid, setGrid] = useState(true),
    [full, setFull] = useState(false)
  const [free, setFree] = useState(false),
    [cameraRequest, setRequest] = useState<CameraRequest>(() => ({
      view: initialCamera(),
      seq: 0,
    }))
  const axesRef = useRef<SVGSVGElement>(null),
    viewport = useRef<HTMLElement>(null),
    dialog = useRef<HTMLDialogElement>(null)
  const pick = useCallback((part: PartId) => {
    setSelected(part)
    setTab('assembly')
    setMobileDock('setup')
  }, [])
  const orbit = useCallback(() => setFree(true), [])
  const camera = useCallback((view: CameraView) => {
    setFree(false)
    setRequest((prev) => ({ view, seq: prev.seq + 1 }))
  }, [])
  const reset = () => {
    setSolved(null)
    setSetup(baselineSetup(setup.vehicle.model))
    setSelected('bodyWheels')
    setVisibility(allVisible())
    camera('studio')
  }
  const switchModel = (model: VehicleModel) => {
    setSolved(null)
    modelSetups.current[setup.vehicle.model ?? 'al01'] = setup
    const next = modelSetups.current[model] ?? baselineSetup(model)
    setSetup({ ...next, boundary: setup.boundary })
    setSelected('bodyWheels')
    setVisibility(allVisible())
  }
  const openSave = () => setDraft(captureRun(setup, r))
  const restore = (record: SavedRun) => {
    setSolved(null)
    setSetup(structuredClone(record.payload.setup))
    setSelected('bodyWheels')
    setVisibility(allVisible())
    camera('studio')
    window.location.hash = 'workbench'
    setMessage('已载入「' + record.name + '」')
  }
  useEffect(() => {
    const navigate = () => {
      const next = currentPage()
      setPage(next)
      if (next === 'workbench') setVisitedWorkbench(true)
      setMobileEdit(false)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  useEffect(() => {
    if (!message) return
    const id = window.setTimeout(() => setMessage(''), 5000)
    return () => window.clearTimeout(id)
  }, [message])
  const fullscreen = async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen()
      return
    }
    if (full) {
      setFull(false)
      return
    }
    try {
      await viewport.current!.requestFullscreen()
    } catch {
      setFull(true)
    }
  }
  useEffect(() => {
    const changed = () => setFull(document.fullscreenElement === viewport.current)
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFull(false)
        return
      }
      if (
        currentPage() !== 'workbench' ||
        document.querySelector('dialog[open]') ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.repeat ||
        (e.target instanceof HTMLElement && e.target.closest('input,select,textarea,button,summary'))
      )
        return
      const chosen = ({ 1: 'material', 2: 'cp', 3: 'mesh' } as Record<string, ViewMode>)[e.key]
      if (chosen) {
        setSolved(null)
        setMode(chosen)
      }
      if (e.code === 'Space') {
        e.preventDefault()
        setAnimate((a) => !a)
      }
      if (e.key.toLowerCase() === 'f') camera('studio')
    }
    document.addEventListener('fullscreenchange', changed)
    window.addEventListener('keydown', keys)
    return () => {
      document.removeEventListener('fullscreenchange', changed)
      window.removeEventListener('keydown', keys)
    }
  }, [camera])
  const controls = (
    <Controls
      setup={setup}
      setSetup={(next) => {
        setSolved(null)
        setSetup(next)
      }}
      result={r}
      visibility={visibility}
      setVisibility={setVisibility}
      selected={selected}
      setSelected={setSelected}
      tab={tab}
      setTab={setTab}
    />
  )
  const separated = r.floor.status === 'stalled' || r.floor.status === 'transition'
  return (
    <div className="app">
      <header className="masthead">
        <Brand />
        <div className="project-path" aria-label="当前工程">
          <FolderClosed size={15} />
          <label htmlFor="vehicle-model">赛车模型</label>
          <ChevronRight size={13} />
          <select id="vehicle-model" value={setup.vehicle.model ?? 'al01'}
            onChange={(e) => switchModel(e.target.value as VehicleModel)}>
            <option value="bmw-m4-gt3">BMW M4 GT3</option>
            <option value="al01">AL-01</option>
          </select>
          <span className="project-model">{setup.vehicle.model === 'bmw-m4-gt3' ? '2022 原版' : '参数化开轮赛车'}</span>
        </div>
        <span className="engine-state">
          <i />
          {page === 'workbench' && solved ? 'OpenFOAM 求解结果' : '本地物理引擎'}
        </span>
      </header>
      <aside className="module-rail">
        <nav className="module-nav" aria-label="工作区导航">
          {modules.map(({ id, label, name, Icon }) => (
            <a
              key={id}
              href={'#' + id}
              aria-label={name}
              title={name}
              aria-current={page === id ? 'page' : undefined}
            >
              <Icon size={21} />
              <span>{label}</span>
            </a>
          ))}
        </nav>
        <button
          className="rail-help"
          aria-label="操作说明与快捷键"
          title="操作说明与快捷键"
          onClick={() => dialog.current?.showModal()}
        >
          <CircleHelp size={19} />
          <span>帮助</span>
        </button>
      </aside>
      <main className="work-area">
        <div className="work-title">
          <h1>{pages[page]}</h1>
          <div className="page-actions">
            {page !== 'compare' && (
              <button className="btn secondary" onClick={reset}>
                <RotateCcw size={15} />
                恢复基准
              </button>
            )}
            {page === 'workbench' && (
              <button className="btn secondary" onClick={() => setAnimate((a) => !a)}>
                {animate ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
                {animate ? '暂停动画' : '继续动画'}
              </button>
            )}
            <button className="btn secondary save-action" onClick={openSave}>
              <Camera size={16} />
              {page === 'compare' || solved ? '保存工作台快照' : '保存快照'}
            </button>
          </div>
        </div>
        {visitedWorkbench && (
          <div className="workbench-surface" hidden={page !== 'workbench'}>
            <div className={'workspace dock-' + mobileDock}>
              {page === 'workbench' && controls}
              <section ref={viewport} className={'viewport panel ' + (full ? 'expanded' : '')}>
                <div className="view-head">
                  <h2>
                    <Box size={18} />
                    3D 风洞视口
                  </h2>
                  <div className="view-actions">
                    <div className="mode-switch" aria-label="表面显示模式">
                      {modes.map(({ id, name, Icon }) => (
                        <button
                          key={id}
                          aria-pressed={!solved && mode === id}
                          onClick={() => {
                            setSolved(null)
                            setMode(id)
                          }}
                        >
                          <Icon size={14} />
                          {name}
                        </button>
                      ))}
                    </div>
                    <button
                      className="icon-button expand-button"
                      aria-label={full ? '退出全屏' : '全屏视口'}
                      title={full ? '退出全屏' : '全屏视口'}
                      onClick={fullscreen}
                    >
                      {full ? <Minimize size={16} /> : <Maximize size={16} />}
                    </button>
                  </div>
                </div>
                <div className="stage">
                  <div className="canvas-wrap" aria-label="可旋转的模块化赛车三维模型">
                    <Suspense fallback={<div className="loading">正在构建赛车几何…</div>}>
                      <WindTunnel
                        active={page === 'workbench'}
                        showFacility={showFacility}
                        axesRef={axesRef}
                        setup={setup}
                        solved={solved}
                        result={r}
                        mode={mode}
                        visibility={visibility}
                        animate={animate}
                        grid={grid}
                        streams={streams}
                        onPick={pick}
                        cameraRequest={cameraRequest}
                        onOrbit={orbit}
                      />
                    </Suspense>
                  </div>
                  <div className="model-hud">
                    <div className="model-id">
                      <span />
                      {modelName((solved?.setup ?? setup).vehicle.model)}
                    </div>
                    <span>
                      {solved
                        ? 'OpenFOAM · ' + solved.jobId.slice(0, 8) + ' · 迭代 ' + solved.iteration
                        : mode === 'cp'
                          ? '经验 Cp · 本地估算'
                          : mode === 'mesh'
                            ? '参数化表面网格'
                            : setup.vehicle.model === 'bmw-m4-gt3' ? 'G82 · 2022 原版' : '参数化开轮赛车'}
                    </span>
                  </div>
                  <div className="wind-hud">
                    <Wind size={16} />
                    <b>
                      {(solved ? solved.setup.boundary.windKmh / 3.6 : r.air.speedMS).toFixed(1)}
                    </b> m/s{' '}
                    <MoveRight
                      style={{ transform: 'rotate(' + -(solved?.setup ?? setup).boundary.yawDeg + 'deg)' }}
                      size={20}
                    />
                  </div>
                  <Axes svgRef={axesRef} />
                </div>
                <div className="view-instruments">
                  <div className="camera-select">
                    <Orbit size={15} />
                    <select
                      aria-label="相机视角"
                      value={free ? 'free' : cameraRequest.view}
                      onChange={(e) => camera(e.target.value as CameraView)}
                    >
                      {free && <option value="free">自由视角</option>}
                      {Object.entries(views).map(([key, name]) => (
                        <option key={key} value={key}>
                          {name}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={13} />
                  </div>
                  <div className="stage-tools">
                    <button
                      aria-label={solved ? '求解流线' : '示意流线'}
                      title={solved ? '显示或隐藏求解流线' : '显示或隐藏示意流线'}
                      aria-pressed={streams}
                      onClick={() => setStreams((v) => !v)}
                    >
                      <Waves size={15} />
                      <span>流线</span>
                    </button>
                    <button
                      aria-label="实验室环境"
                      title="显示或隐藏实验室环境"
                      aria-pressed={showFacility}
                      onClick={() => setShowFacility((v) => !v)}
                    >
                      <Warehouse size={15} />
                      <span>环境</span>
                    </button>
                    <button
                      disabled={!showFacility}
                      aria-label="地面网格"
                      title="地面网格"
                      aria-pressed={grid}
                      onClick={() => setGrid((v) => !v)}
                    >
                      <Grid2X2 size={15} />
                      <span className="grid-tool-label">网格</span>
                    </button>
                    <button aria-label="相机归位" title="相机归位 (F)" onClick={() => camera('studio')}>
                      <Focus size={15} />
                    </button>
                  </div>
                </div>
                <div className="view-strip">
                  {solved || mode === 'cp' ? (
                    <FieldLegend solved={solved} setup={setup} result={r} streams={streams} />
                  ) : (
                    <span className="orbit-hint">
                      <MousePointer2 size={12} />
                      拖动旋转 · 滚轮缩放<span className="pan-hint"> · 右键平移</span>
                    </span>
                  )}
                  <span className="grid-caption">{showFacility && grid ? '主网格 1 m' : '网格已隐藏'}</span>
                </div>
              </section>
              <div className="mobile-dock" aria-label="检查面板">
                {(
                  [
                    ['readings', '遥测读数'],
                    ['setup', '工况与装配'],
                    ['solver', '求解作业'],
                  ] as const
                ).map(([id, label]) => (
                  <button key={id} aria-pressed={mobileDock === id} onClick={() => setMobileDock(id)}>
                    {label}
                  </button>
                ))}
              </div>
              {page === 'workbench' && (
                <Telemetry
                  s={setup}
                  r={r}
                  onOpen={() => {
                    window.location.hash = 'analysis'
                  }}
                />
              )}
            </div>
            <div className={'solver-dock ' + (mobileDock === 'solver' ? 'mobile-open' : '')}>
              <SolverPanel
                setup={setup}
                onView={(field) => {
                  setSolved(field)
                  setStreams(true)
                  setMode('cp')
                  if (currentPage() === 'workbench') viewport.current?.scrollIntoView({ block: 'nearest' })
                }}
              />
            </div>
          </div>
        )}
        {page === 'analysis' && (
          <div className={'analysis-layout ' + (mobileEdit ? 'mobile-edit' : '')}>
            <button
              className="btn secondary mobile-edit-button"
              aria-expanded={mobileEdit}
              onClick={() => setMobileEdit(!mobileEdit)}
            >
              <SlidersHorizontal size={15} />
              {mobileEdit ? '收起工况参数' : '调节工况参数'}
            </button>
            {controls}
            <Suspense fallback={<div className="page-loading">正在加载遥测图表…</div>}>
              <LiveAnalysis s={setup} r={r} />
            </Suspense>
          </div>
        )}
        {page === 'compare' && (
          <Suspense fallback={<div className="page-loading">正在加载方案对比…</div>}>
            <Compare
              s={setup}
              r={r}
              records={archive.records}
              notice={archive.notice}
              onLoad={restore}
              onRemove={archive.remove}
              onSave={openSave}
            />
          </Suspense>
        )}
        {page !== 'compare' && (
          <footer className="statusbar">
            <div>
              <span className={'live-dot ' + (animate ? '' : 'paused')} />
              {animate ? '实时预览' : '动画已暂停'}
              <i /> <span>本地工程估算</span>
            </div>
            <div className={separated ? 'warn' : ''}>
              <Radio size={13} />
              {
                (
                  {
                    attached: '车底气流附着',
                    stalled: '车底气动失速',
                    transition: '车底分离过渡',
                    removed: '底盘已拆除',
                    'no-flow': '无来流',
                  } as const
                )[r.floor.status]
              }
              <i />
              <span>ρ {r.air.densityKgM3.toFixed(3)} kg/m³</span>
            </div>
          </footer>
        )}
      </main>
      {draft && (
        <SaveSnapshot
          run={draft}
          count={archive.records.length}
          onClose={() => setDraft(null)}
          onSave={(record) => {
            archive.save(record)
            setMessage('已保存「' + record.name + '」')
          }}
        />
      )}
      {message && (
        <div className="snapshot-toast" role="status">
          <Camera size={15} />
          <span>{message}</span>
          {page !== 'compare' && <a href="#compare">查看对比</a>}
          <button aria-label="关闭提示" onClick={() => setMessage('')}>
            <X size={14} />
          </button>
        </div>
      )}
      <Help dialog={dialog} />
    </div>
  )
}
