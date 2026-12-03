import { useCallback, useEffect, useState } from 'react'
import { loadArchive, SNAPSHOT_PREFIX, type SavedRun } from './model'

function read() {
  try {
    const { records, skipped } = loadArchive(localStorage)
    return { records, notice: skipped ? `有 ${skipped} 条快照无法读取，原始记录已保留。` : '' }
  } catch {
    return { records: [] as SavedRun[], notice: '浏览器存储不可用。请检查本站的存储权限。' }
  }
}
export function useArchive() {
  const [{ records, notice }, setArchive] = useState(read)
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(SNAPSHOT_PREFIX)) setArchive(read())
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  const save = useCallback((entry: SavedRun) => {
    // Each key holds one complete revision. Concurrent tabs can append independent snapshots.
    localStorage.setItem(SNAPSHOT_PREFIX + entry.id, JSON.stringify(entry))
    setArchive(read())
  }, [])
  const remove = useCallback((id: string) => {
    localStorage.removeItem(SNAPSHOT_PREFIX + id)
    setArchive(read())
  }, [])
  return { records, notice, save, remove }
}
