import { describe, expect, it } from 'vitest'
import { ToolLoopProgressTracker } from '@/lib/tool-loop-progress'

describe('ToolLoopProgressTracker', () => {
  const observation = {
    tool: 'read_file',
    args: { path: 'notes.md' },
    success: true,
    output: 'same content',
  }

  it('连续三次相同工具、参数与结果时停止', () => {
    const tracker = new ToolLoopProgressTracker()
    expect(tracker.record([observation])).toBeNull()
    expect(tracker.record([observation])).toBeNull()
    expect(tracker.record([observation])).toContain('连续 3 次')
  })

  it('参数或结果变化时视为新进展', () => {
    const tracker = new ToolLoopProgressTracker()
    tracker.record([observation])
    tracker.record([observation])
    expect(tracker.record([{ ...observation, args: { path: 'other.md' } }])).toBeNull()
    expect(tracker.record([{ ...observation, output: 'new content' }])).toBeNull()
  })

  it('对象参数的键顺序不影响重复判断', () => {
    const tracker = new ToolLoopProgressTracker()
    tracker.record([{ ...observation, args: { path: 'notes.md', line: 1 } }])
    tracker.record([{ ...observation, args: { line: 1, path: 'notes.md' } }])
    expect(tracker.record([{ ...observation, args: { path: 'notes.md', line: 1 } }])).toContain('连续 3 次')
  })

  it('达到配置轮次上限时立即停止', () => {
    const tracker = new ToolLoopProgressTracker(2)
    expect(
      tracker.record([{ ...observation, args: { path: 'first.md' } }])
    ).toBeNull()
    expect(
      tracker.record([{ ...observation, args: { path: 'second.md' } }])
    ).toContain('上限 2 轮')
  })

  it('同一工具持续探索但参数与结果不同，不因输出变短而误停', () => {
    const tracker = new ToolLoopProgressTracker(20)
    const outputs = ['first result with details', 'second', 'third', 'fourth', 'fifth']
    for (let index = 0; index < outputs.length; index++) {
      expect(
        tracker.record([
          {
            tool: 'read_file',
            args: { path: `chapter-${index}.md` },
            success: true,
            output: outputs[index],
          },
        ])
      ).toBeNull()
    }
  })

  it('连续 5 轮相同工具且产出严格递减时停止并给出建议', () => {
    const tracker = new ToolLoopProgressTracker(20)
    const outputs = ['abcdefghij', 'abcdefgh', 'abcdefg', 'abcdef', 'abcde']
    let reason: string | null = null
    for (let index = 0; index < outputs.length; index++) {
      reason = tracker.record([
        {
          tool: 'search',
          args: { query: `q-${index}` },
          success: true,
          output: outputs[index],
        },
      ])
    }
    expect(reason).toContain('产出递减')
    expect(reason).toContain('确认目标')
  })
})
