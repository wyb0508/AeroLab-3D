import { useEffect, useRef, useState } from 'react'
import { Camera, X } from 'lucide-react'
import { makeSnapshot, numeric, type RunData, type SavedRun } from './model'
import { modelName } from '../parts'

export function SaveSnapshot({
  run,
  count,
  onSave,
  onClose,
}: {
  run: RunData
  count: number
  onSave: (v: SavedRun) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('工况 ' + String(count + 1).padStart(2, '0')),
    [error, setError] = useState('')
  useEffect(() => {
    dialog.current?.showModal()
    input.current?.focus()
    input.current?.select()
  }, [])
  return (
    <dialog
      className="help-dialog save-dialog"
      aria-labelledby="snapshot-title"
      ref={dialog}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === dialog.current) onClose()
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          try {
            onSave(makeSnapshot(name, run))
            onClose()
          } catch (err) {
            setError(
              err instanceof DOMException
                ? '浏览器未能写入快照，请检查存储权限或可用空间。'
                : err instanceof Error
                  ? err.message
                  : '保存失败。',
            )
          }
        }}
      >
        <div className="dialog-head">
          <h2 id="snapshot-title">
            <Camera size={18} />
            保存快照
          </h2>
          <button type="button" className="icon-button" aria-label="关闭快照窗口" onClick={onClose}>
            <X size={17} />
          </button>
        </div>
        <label className="save-label" htmlFor="snapshot-name">
          快照名称
        </label>
        <input
          className="snapshot-name"
          id="snapshot-name"
          maxLength={80}
          required
          ref={input}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <dl>
          <div><dt>车型</dt><dd>{modelName(run.setup.vehicle.model)}</dd></div>
          <div>
            <dt>来流风速</dt>
            <dd>{run.setup.boundary.windKmh} km/h</dd>
          </div>
          <div>
            <dt>离地间隙</dt>
            <dd>{run.setup.vehicle.rideHeightMm} mm</dd>
          </div>
          <div>
            <dt>总下压力</dt>
            <dd>{numeric(run.result.downforceN, 1)} N</dd>
          </div>
          <div>
            <dt>空气阻力</dt>
            <dd>{numeric(run.result.dragN, 1)} N</dd>
          </div>
        </dl>
        <p>将此刻的工况、套件载荷和扫描曲线保存在当前浏览器。</p>
        {error && (
          <p role="alert" className="warn">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn secondary" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn primary" disabled={!name.trim()}>
            保存快照
          </button>
        </div>
      </form>
    </dialog>
  )
}
