import { describe, expect, it } from 'vitest'
import { getQuotaWindow, getUsageQuotaConfig } from '@/lib/usage-quota'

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
