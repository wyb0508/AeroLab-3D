/** Short, interruptible display damping. Engineering inputs and saved results always use exact targets. */
export function followValue(current: number, target: number, fraction: number) {
  if (Math.abs(target - current) <= 0.000012 * Math.max(1, Math.abs(target))) return target
  return current + (target - current) * fraction
}

let motionPreference: MediaQueryList | undefined
export function motionFraction(dt: number) {
  motionPreference ??= window.matchMedia('(prefers-reduced-motion: reduce)')
  if (motionPreference.matches) return 1
  // Demand rendering reports elapsed idle time on its first frame after an edit.
  const elapsed = dt > 0.15 ? 1 / 60 : Math.min(dt, 0.08)
  return 1 - Math.exp(-18 * elapsed)
}

export function followRecord<K extends string>(
  shown: Record<K, number>,
  target: Record<K, number>,
  fraction: number,
) {
  let changed = false
  for (const key in target) {
    if (shown[key] === target[key]) continue
    shown[key] = followValue(shown[key], target[key], fraction)
    changed = true
  }
  return changed
}
