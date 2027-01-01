// ====================================================
// 登录失败锁定（按 IP 与账号维度）
//
// 与按分钟计的登录速率限制互补：速率限制挡住突发请求，
// 这里在连续失败达到阈值后锁定一段时间，抵御慢速暴力尝试。
//
// 内存实现，单实例部署有效；多实例需替换为共享存储。
// ====================================================

interface FailureEntry {
  failures: number
  lockedUntil: number
  firstFailureAt: number
  lastFailureAt: number
}

const MAX_ENTRIES = 10_000
const WINDOW_MS = 15 * 60 * 1000
const LOCK_MS = 15 * 60 * 1000
const MAX_FAILURES = 10

const globalForLockout = globalThis as unknown as {
  __tagentLoginLockout?: Map<string, FailureEntry>
}
const store = globalForLockout.__tagentLoginLockout ?? new Map<string, FailureEntry>()
globalForLockout.__tagentLoginLockout = store

function prune(now: number) {
  for (const [key, entry] of store) {
    const expiredLock = entry.lockedUntil <= now
    const stale = now - entry.lastFailureAt > WINDOW_MS && expiredLock
    if (stale) store.delete(key)
  }
  while (store.size >= MAX_ENTRIES) {
    const oldestKey = store.keys().next().value
    if (!oldestKey) break
    store.delete(oldestKey)
  }
}

export interface LockoutState {
  locked: boolean
  retryAfterMs: number
  failures: number
}

export function getLoginLockout(key: string, now: number = Date.now()): LockoutState {
  const entry = store.get(key)
  if (!entry) return { locked: false, retryAfterMs: 0, failures: 0 }
  if (entry.lockedUntil > now) {
    return { locked: true, retryAfterMs: entry.lockedUntil - now, failures: entry.failures }
  }
  if (now - entry.lastFailureAt > WINDOW_MS) {
    store.delete(key)
    return { locked: false, retryAfterMs: 0, failures: 0 }
  }
  return { locked: false, retryAfterMs: 0, failures: entry.failures }
}

export function recordLoginFailure(key: string, now: number = Date.now()): LockoutState {
  prune(now)
  const existing = store.get(key)
  const inWindow = existing && now - existing.lastFailureAt <= WINDOW_MS
  const failures = inWindow ? existing.failures + 1 : 1
  const entry: FailureEntry = {
    failures,
    firstFailureAt: inWindow ? existing.firstFailureAt : now,
    lastFailureAt: now,
    lockedUntil: failures >= MAX_FAILURES ? now + LOCK_MS : 0,
  }
  store.set(key, entry)
  return {
    locked: entry.lockedUntil > now,
    retryAfterMs: entry.lockedUntil > now ? entry.lockedUntil - now : 0,
    failures,
  }
}

export function clearLoginFailures(key: string): void {
  store.delete(key)
}

export function resetLoginLockoutForTests(): void {
  store.clear()
}

export const LOGIN_LOCKOUT_MAX_FAILURES = MAX_FAILURES
