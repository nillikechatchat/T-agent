import { describe, it, expect } from 'vitest'
import { validateCronExpression, calculateNextRun } from '@/lib/scheduler'

describe('scheduler cron 校验', () => {
  it('合法的 5 段 cron 表达式应通过校验', () => {
    expect(validateCronExpression('0 8 * * *').valid).toBe(true)
    expect(validateCronExpression('*/5 * * * *').valid).toBe(true)
    expect(validateCronExpression('0 0 1 1 *').valid).toBe(true)
    expect(validateCronExpression('0,30 * * * *').valid).toBe(true)
    expect(validateCronExpression('0-59 * * * *').valid).toBe(true)
  })

  it('非法的 cron 表达式应被拒绝', () => {
    expect(validateCronExpression('').valid).toBe(false)
    expect(validateCronExpression('* * * *').valid).toBe(false) // 4 段
    expect(validateCronExpression('* * * * * *').valid).toBe(false) // 6 段
    expect(validateCronExpression('60 * * * *').valid).toBe(false) // 分钟超范围
    expect(validateCronExpression('* 24 * * *').valid).toBe(false) // 小时超范围
    expect(validateCronExpression('* * * * 7').valid).toBe(false) // 周超范围
  })

  it('含非法字符应被拒绝', () => {
    expect(validateCronExpression('0 8 * * !').valid).toBe(false)
    expect(validateCronExpression('0 8 x * *').valid).toBe(false)
  })
})

describe('calculateNextRun', () => {
  it('scheduleType=none 应返回 null', () => {
    expect(calculateNextRun('none', '', 0)).toBeNull()
  })

  it('scheduleType=interval 应返回未来时间', () => {
    const now = new Date('2026-06-23T10:00:00Z')
    const next = calculateNextRun('interval', '', 30, now)
    expect(next).not.toBeNull()
    expect(next!.getTime() - now.getTime()).toBe(30 * 60 * 1000) // 30 分钟
  })

  it('scheduleType=daily 应返回 24 小时后', () => {
    const now = new Date('2026-06-23T10:00:00Z')
    const next = calculateNextRun('daily', '', 0, now)
    expect(next).not.toBeNull()
    expect(next!.getTime() - now.getTime()).toBe(24 * 60 * 60 * 1000)
  })

  it('scheduleType=weekly 应返回 7 天后', () => {
    const now = new Date('2026-06-23T10:00:00Z')
    const next = calculateNextRun('weekly', '', 0, now)
    expect(next).not.toBeNull()
    expect(next!.getTime() - now.getTime()).toBe(7 * 24 * 60 * 60 * 1000)
  })

  it('scheduleType=cron 应返回下次匹配时间', () => {
    const now = new Date('2026-06-23T10:00:00Z')
    const next = calculateNextRun('cron', '0 11 * * *', 0, now)
    expect(next).not.toBeNull()
    expect(next!.getHours()).toBe(11)
    expect(next!.getMinutes()).toBe(0)
  })

  it('intervalMinutes <= 0 应返回 null', () => {
    expect(calculateNextRun('interval', '', 0)).toBeNull()
    expect(calculateNextRun('interval', '', -5)).toBeNull()
  })
})
