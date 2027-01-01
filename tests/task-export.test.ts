import { describe, expect, it } from 'vitest'
import { makeTaskFilename, renderTaskMarkdown } from '@/lib/task-export'

describe('task export', () => {
  it('renders core task fields and sections', () => {
    const markdown = renderTaskMarkdown({
      id: 'task-1',
      title: '生成 AI 日报',
      description: '汇总今日动态',
      status: 'completed',
      priority: 'high',
      progress: 100,
      result: '已完成日报',
      createdAt: '2026-01-01T00:00:00.000Z',
      agent: { name: 'AI捕手', type: 'hunter' },
      scheduleType: 'cron',
      cronExpression: '0 9 * * *',
      scheduleEnabled: true,
    })
    expect(markdown).toContain('# 生成 AI 日报')
    expect(markdown).toContain('`task-1`')
    expect(markdown).toContain('- 状态：已完成')
    expect(markdown).toContain('- 优先级：高')
    expect(markdown).toContain('- 所属智能体：AI捕手')
    expect(markdown).toContain('## 任务描述')
    expect(markdown).toContain('汇总今日动态')
    expect(markdown).toContain('## 执行结果')
    expect(markdown).toContain('已完成日报')
    expect(markdown).toContain('`0 9 * * *`')
  })

  it('handles empty results, missing agent, and interval schedule', () => {
    const markdown = renderTaskMarkdown({
      id: 'task-2',
      title: '空结果任务',
      status: 'pending',
      progress: 0,
      scheduleType: 'interval',
      intervalMinutes: 30,
      runCount: 2,
    })
    expect(markdown).toContain('- 所属智能体：未指定')
    expect(markdown).toContain('- 间隔分钟数：30')
    expect(markdown).toContain('- 已执行次数：2')
    expect(markdown).not.toContain('## 执行结果')
  })

  it('sanitizes filename and falls back when title is empty', () => {
    expect(makeTaskFilename('周报/2026:01?')).toBe('周报-2026-01-.md')
    expect(makeTaskFilename('   ')).toBe('task-report.md')
    expect(makeTaskFilename(null)).toBe('task-report.md')
  })
})
