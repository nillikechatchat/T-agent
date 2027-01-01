import { describe, expect, it } from 'vitest'
import { buildQuotaWarnings, getQuotaWindow, getUsageQuotaConfig, type UsageQuotaStatus } from '@/lib/usage-quota'

describe('usage quota config', () => {
  it('未配置时默认为不限制', () => {
    const config = getUsageQuotaConfig({} as NodeJS.ProcessEnv)
    expect(config.dailyTokenLimit).toBe(0)
    expect(config.dailyCostLimit).toBe(0)
    expect(config.tzOffsetMinutes).toBe(480)
  })

  it('读取环境变量并忽略非法值', () => {
    const config = getUsageQuotaConfig({
      USAGE_DAILY_TOKEN_LIMIT: '200000',
      USAGE_DAILY_COST_LIMIT: '12.5',
      USAGE_QUOTA_TZ_OFFSET_MIN: 'abc',
    } as unknown as NodeJS.ProcessEnv)
    expect(config.dailyTokenLimit).toBe(200000)
    expect(config.dailyCostLimit).toBe(12.5)
    expect(config.tzOffsetMinutes).toBe(480)
  })

  it('配额日按 UTC+8 对齐到本地零点', () => {
    // 2027-01-02 03:00 UTC = 2027-01-02 11:00 UTC+8
    const now = new Date('2027-01-02T03:00:00Z')
    const { start, end } = getQuotaWindow(now, 480)
    expect(start.toISOString()).toBe('2027-01-01T16:00:00.000Z')
    expect(end.toISOString()).toBe('2027-01-02T16:00:00.000Z')
  })

  it('跨日边界前的 UTC 时间仍落在前一个配额日', () => {
    // 2027-01-01 15:59 UTC = 2027-01-01 23:59 UTC+8
    const now = new Date('2027-01-01T15:59:00Z')
    const { start, end } = getQuotaWindow(now, 480)
    expect(start.toISOString()).toBe('2026-12-31T16:00:00.000Z')
    expect(end.toISOString()).toBe('2027-01-01T16:00:00.000Z')
  })
})

describe('quota warnings', () => {
  const base: UsageQuotaStatus = {
    enabled: true,
    unlimited: false,
    tokensUsed: 850,
    tokensLimit: 1000,
    costUsed: 4,
    costLimit: 10,
    resetAt: '2027-01-02T16:00:00.000Z',
    monthlyTokensUsed: 1200,
    monthlyTokenLimit: 1000,
  }

  it('80% 触发 warning，100% 触发 error', () => {
    const warnings = buildQuotaWarnings(base)
    expect(warnings).toHaveLength(2)
    expect(warnings[0]).toMatchObject({ id: 'quota:month-token:2027-01', severity: 'error' })
    expect(warnings[1]).toMatchObject({ id: 'quota:day-token:2027-01-02', severity: 'warning' })
  })

  it('未启用或不限量时不产生预警', () => {
    expect(buildQuotaWarnings({ ...base, enabled: false })).toEqual([])
    expect(buildQuotaWarnings({ ...base, unlimited: true })).toEqual([])
    expect(buildQuotaWarnings({ ...base, tokensUsed: 100, monthlyTokensUsed: 100 })).toEqual([])
  })
})
