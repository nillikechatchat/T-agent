import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CHAT_EXECUTION_PREFERENCES,
  MAX_CHAT_TOOL_ROUNDS,
  UNLIMITED_TOOL_ROUNDS,
  isAuthorizationAllowedForRole,
  parseChatExecutionPolicy,
  resolveToolRoundLimit,
} from '@/lib/chat-execution-policy'

describe('chat execution policy', () => {
  it('defaults to agent-inherited authorization and adaptive tool rounds', () => {
    const result = parseChatExecutionPolicy(undefined)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.policy.authorization).toBeNull()
    expect(result.policy.toolRounds).toEqual({ mode: 'auto' })
    expect(DEFAULT_CHAT_EXECUTION_PREFERENCES.authorization).toBe('on_exception')
  })

  it('accepts all authorization levels and tool round modes', () => {
    const result = parseChatExecutionPolicy({
      authorization: 'full_access',
      toolRounds: { mode: 'limited', maxRounds: 25 },
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.policy).toEqual({
      authorization: 'full_access',
      toolRounds: { mode: 'limited', maxRounds: 25 },
    })
  })

  it('accepts inherit and unlimited encodings', () => {
    const result = parseChatExecutionPolicy({
      authorization: 'inherit',
      toolRounds: { mode: 'unlimited', maxRounds: 999 },
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.policy.authorization).toBeNull()
    expect(result.policy.toolRounds).toEqual({ mode: 'unlimited' })
  })

  it('rejects invalid authorization and out-of-range rounds', () => {
    expect(parseChatExecutionPolicy({ authorization: 'root' }).ok).toBe(false)
    expect(
      parseChatExecutionPolicy({
        toolRounds: { mode: 'limited', maxRounds: 0 },
      }).ok
    ).toBe(false)
    expect(
      parseChatExecutionPolicy({
        toolRounds: { mode: 'limited', maxRounds: MAX_CHAT_TOOL_ROUNDS + 1 },
      }).ok
    ).toBe(false)
    expect(
      parseChatExecutionPolicy({
        toolRounds: { mode: 'limited', maxRounds: 2.5 },
      }).ok
    ).toBe(false)
  })

  it('resolves adaptive, limited and unlimited tool round budgets', () => {
    expect(resolveToolRoundLimit(25, { mode: 'auto' })).toBe(25)
    expect(resolveToolRoundLimit(25, { mode: 'limited', maxRounds: 7 })).toBe(7)
    expect(resolveToolRoundLimit(25, { mode: 'unlimited' })).toBe(
      UNLIMITED_TOOL_ROUNDS
    )
  })

  it('restricts full_access to administrators', () => {
    expect(isAuthorizationAllowedForRole('full_access', 'admin')).toBe(true)
    expect(isAuthorizationAllowedForRole('full_access', 'user')).toBe(false)
    expect(isAuthorizationAllowedForRole('full_access', 'viewer')).toBe(false)
    expect(isAuthorizationAllowedForRole('on_exception', 'user')).toBe(true)
    expect(isAuthorizationAllowedForRole('confirm_each', 'viewer')).toBe(true)
    expect(isAuthorizationAllowedForRole(null, 'viewer')).toBe(true)
  })
})
