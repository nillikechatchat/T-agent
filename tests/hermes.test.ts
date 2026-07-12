import { describe, it, expect } from 'vitest'
import {
  HERMES_SYSTEM_PROMPT,
  parseWorkflowMentions,
  type HermesOptions,
  type StreamSnapshot,
} from '@/lib/hermes'

describe('HERMES_SYSTEM_PROMPT 系统提示常量', () => {
  it('应为非空字符串', () => {
    expect(typeof HERMES_SYSTEM_PROMPT).toBe('string')
    expect(HERMES_SYSTEM_PROMPT.length).toBeGreaterThan(0)
  })

  it('应声明 Hermes 主管智能体身份', () => {
    expect(HERMES_SYSTEM_PROMPT).toContain('Hermes')
    expect(HERMES_SYSTEM_PROMPT).toContain('主管智能体')
  })

  it('应包含核心能力说明（记忆/工作流/调度/输出）', () => {
    expect(HERMES_SYSTEM_PROMPT).toContain('记忆')
    expect(HERMES_SYSTEM_PROMPT).toContain('工作流')
    expect(HERMES_SYSTEM_PROMPT).toContain('调度')
    expect(HERMES_SYSTEM_PROMPT).toContain('Markdown')
  })

  it('应包含工作流触发规则说明', () => {
    expect(HERMES_SYSTEM_PROMPT).toContain('@工作流名')
  })
})

describe('HermesOptions 类型（编译期校验）', () => {
  it('应可构造符合 HermesOptions 的对象', () => {
    const opts: HermesOptions = {
      model: 'glm-4.6',
      temperature: 0.7,
      agentId: 'agent-1',
      conversationId: 'conv-1',
    }
    expect(opts.model).toBe('glm-4.6')
    expect(opts.temperature).toBe(0.7)
    expect(opts.agentId).toBe('agent-1')
    expect(opts.conversationId).toBe('conv-1')
  })

  it('空对象也应符合 HermesOptions（所有字段可选）', () => {
    const opts: HermesOptions = {}
    expect(opts).toEqual({})
  })

  it('应支持流式中断检查点续跑选项', () => {
    const snapshot: StreamSnapshot = {
      chatMessages: [{ role: 'system', content: 'sys' }],
      fullReply: 'already',
      fullThinking: 'think',
      toolTurn: 2,
      usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
    }
    const opts: HermesOptions = {
      agentId: 'agent-1',
      conversationId: 'conv-1',
      resumeSnapshot: snapshot,
      onCheckpoint: (s) => {
        expect(s).toBeDefined()
      },
    }
    expect(opts.resumeSnapshot?.toolTurn).toBe(2)
    expect(opts.resumeSnapshot?.fullReply).toBe('already')
  })

  it('应支持 maxToolTurns 限制工具调用轮数', () => {
    const opts: HermesOptions = { maxToolTurns: 5 }
    expect(opts.maxToolTurns).toBe(5)
  })

  it('应支持所有可选字段的边界值', () => {
    const opts: HermesOptions = {
      model: '',
      temperature: 0,
      maxToolTurns: 1,
    }
    expect(opts.model).toBe('')
    expect(opts.temperature).toBe(0)
    expect(opts.maxToolTurns).toBe(1)
  })
})

describe('StreamSnapshot 断点续跑数据结构', () => {
  it('应支持 JSON 序列化往返（兼容 checkpoint 持久化）', () => {
    const snapshot: StreamSnapshot = {
      chatMessages: [
        { role: 'system', content: 'You are a helpful assistant.' },
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi there!', tool_calls: [] },
      ],
      fullReply: 'Hi there!',
      fullThinking: '',
      toolTurn: 1,
      usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
    }

    const serialized = JSON.stringify(snapshot)
    const deserialized: StreamSnapshot = JSON.parse(serialized)

    expect(deserialized.chatMessages).toHaveLength(3)
    expect(deserialized.chatMessages[0].role).toBe('system')
    expect(deserialized.fullReply).toBe('Hi there!')
    expect(deserialized.toolTurn).toBe(1)
    expect(deserialized.usage.inputTokens).toBe(100)
  })

  it('toolTurn 初始值应为 0', () => {
    const snapshot: StreamSnapshot = {
      chatMessages: [],
      fullReply: '',
      fullThinking: '',
      toolTurn: 0,
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
    }
    expect(snapshot.toolTurn).toBe(0)
  })

  it('应支持 tool_call_id 字段', () => {
    const snapshot: StreamSnapshot = {
      chatMessages: [
        {
          role: 'assistant',
          content: '',
          tool_calls: [{ name: 'read_file', arguments: { path: 'test.txt' } }],
          tool_call_id: 'call_abc123',
        },
      ],
      fullReply: '',
      fullThinking: '',
      toolTurn: 1,
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
    }
    expect(snapshot.chatMessages[0].tool_call_id).toBe('call_abc123')
    expect(snapshot.chatMessages[0].tool_calls).toHaveLength(1)
  })
})

describe('parseWorkflowMentions 工作流 @ 解析（hermes 重新导出）', () => {
  it('应解析 @工作流名 引用', () => {
    const result = parseWorkflowMentions('帮我执行 @论文调研 这个工作流')
    expect(result).toContain('论文调研')
  })

  it('应解析多个 @ 引用', () => {
    const result = parseWorkflowMentions('@调研 @总结 一起跑')
    expect(result).toContain('调研')
    expect(result).toContain('总结')
    expect(result.length).toBe(2)
  })

  it('无 @ 引用应返回空数组', () => {
    expect(parseWorkflowMentions('你好，请帮我')).toEqual([])
  })

  it('空字符串应返回空数组', () => {
    expect(parseWorkflowMentions('')).toEqual([])
  })

  it('太短的名称（少于 2 字符）不应被匹配', () => {
    expect(parseWorkflowMentions('@a 测试')).toEqual([])
  })

  it('名称后的标点应正确截断名称', () => {
    const result = parseWorkflowMentions('@调研，开始吧')
    expect(result).toEqual(['调研'])
  })

  it('名称含中文/英文/数字应可被匹配', () => {
    expect(parseWorkflowMentions('@workflow1 开始')).toContain('workflow1')
    expect(parseWorkflowMentions('@调研2 开始')).toContain('调研2')
  })

  it('应去除 @ 前缀只返回名称', () => {
    const result = parseWorkflowMentions('@测试工作流')
    expect(result[0]).not.toContain('@')
  })

  it('消息中含 @智能体名 应被正确解析为工作流名', () => {
    const result = parseWorkflowMentions('@代码审查 @发布 ? 你的想法')
    expect(result).toContain('代码审查')
  })
})
