import { beforeEach, describe, expect, it } from 'vitest'
import {
  clearLoginFailures,
  getLoginLockout,
  LOGIN_LOCKOUT_MAX_FAILURES,
  recordLoginFailure,
  resetLoginLockoutForTests,
} from '@/lib/login-lockout'

describe('login lockout', () => {
  beforeEach(() => resetLoginLockoutForTests())

  it('连续失败达到阈值后锁定', () => {
    const key = 'account:alice'
    for (let i = 0; i < LOGIN_LOCKOUT_MAX_FAILURES - 1; i += 1) {
      const state = recordLoginFailure(key, 1000 + i)
      expect(state.locked).toBe(false)
    }
    const finalState = recordLoginFailure(key, 2000)
    expect(finalState.locked).toBe(true)
    expect(finalState.retryAfterMs).toBeGreaterThan(0)
    expect(getLoginLockout(key, 2000).locked).toBe(true)
  })

  it('锁定到期后自动解除', () => {
    const key = 'account:bob'
    let state = recordLoginFailure(key, 1000)
    for (let i = 0; i < LOGIN_LOCKOUT_MAX_FAILURES; i += 1) {
      state = recordLoginFailure(key, 1000)
    }
    expect(state.locked).toBe(true)
    expect(getLoginLockout(key, 1000 + 16 * 60 * 1000).locked).toBe(false)
  })

  it('成功登录后清除失败计数', () => {
    const key = 'account:carol'
    recordLoginFailure(key, 1000)
    recordLoginFailure(key, 1001)
    clearLoginFailures(key)
    expect(getLoginLockout(key, 1002)).toMatchObject({ locked: false, failures: 0 })
  })

  it('窗口外的旧失败不累计', () => {
    const key = 'account:dave'
    recordLoginFailure(key, 1000)
    const later = recordLoginFailure(key, 1000 + 20 * 60 * 1000)
    expect(later.failures).toBe(1)
    expect(later.locked).toBe(false)
  })
})
