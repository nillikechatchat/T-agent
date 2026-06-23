import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ToolGuard } from '@/lib/tool-guard'

describe('ToolGuard 规则匹配', () => {
  let guard: ToolGuard

  beforeEach(async () => {
    guard = new ToolGuard()
    // 不从 DB 加载，直接用内存规则测试
    vi.spyOn(guard, 'loadRules').mockResolvedValue(undefined)
  })

  it('通配符匹配工具名', () => {
    const g = guard as unknown as { matchToolName: (pattern: string, name: string) => boolean }
    expect(g.matchToolName('shell', 'shell')).toBe(true)
    expect(g.matchToolName('shell*', 'shell_exec')).toBe(true)
    expect(g.matchToolName('shell*', 'shell')).toBe(true)
    expect(g.matchToolName('file_*', 'file_read')).toBe(true)
    expect(g.matchToolName('file_*', 'shell')).toBe(false)
    expect(g.matchToolName('*', 'anything')).toBe(true)
  })

  it('参数正则匹配', () => {
    const g = guard as unknown as { matchArgs: (pattern: string, args: Record<string, unknown>) => boolean }
    expect(g.matchArgs('rm\\s+-rf', { command: 'rm -rf /' })).toBe(true)
    expect(g.matchArgs('rm\\s+-rf', { command: 'ls -la' })).toBe(false)
    expect(g.matchArgs('\\.env', { path: 'config.env' })).toBe(true)
    expect(g.matchArgs('\\.env', { path: 'config.json' })).toBe(false)
  })
})

describe('ToolGuard check 逻辑', () => {
  it('无规则时默认 allow', async () => {
    const guard = new ToolGuard()
    vi.spyOn(guard, 'loadRules').mockResolvedValue(undefined)
    const result = await guard.check('unknown_tool', { foo: 'bar' })
    expect(result.action).toBe('allow')
  })
})
