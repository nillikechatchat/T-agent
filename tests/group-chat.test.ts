import { describe, it, expect } from 'vitest'

// ====================================================
// 以下 parseMentions 实现复制自 src/app/api/group-chat/[id]/messages/route.ts
// 由于该函数未从 route 模块导出（route.ts 作为 Next.js 路由处理器有副作用依赖），
// 这里按任务要求复制纯逻辑用于单元测试。
// 如源文件实现变更，需同步更新此处。
// ====================================================

/**
 * 解析文本中 @ 提及的智能体名称，返回匹配到的 agent 列表
 * 支持 @名称 格式（名称含中文/英文/数字）
 * 按名称长度降序排列，优先匹配长名称（避免"张三"匹配到"张三丰"的子串）
 */
function parseMentions(
  text: string,
  agents: Array<{ id: string; name: string }>
): Array<{ id: string; name: string }> {
  const mentioned: Array<{ id: string; name: string }> = []
  // 按名称长度降序排列，优先匹配长名称（避免"张三"匹配到"张三丰"的子串）
  const sortedAgents = [...agents].sort((a, b) => b.name.length - a.name.length)
  const matchedIds = new Set<string>()

  for (const agent of sortedAgents) {
    // 转义正则特殊字符
    const escapedName = agent.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    // 匹配 @名称（名称后需是空格、标点或行尾，避免部分匹配）
    const regex = new RegExp(`@${escapedName}(?=[\\s,，。.！!？?；;:：]|$)`, 'g')
    if (regex.test(text) && !matchedIds.has(agent.id)) {
      mentioned.push({ id: agent.id, name: agent.name })
      matchedIds.add(agent.id)
    }
  }
  return mentioned
}

describe('parseMentions 基本 @ 解析', () => {
  it('"@Atlas 你好" 应匹配到 Atlas', () => {
    const agents = [{ id: 'a1', name: 'Atlas' }]
    const result = parseMentions('@Atlas 你好', agents)
    expect(result).toHaveLength(1)
    expect(result[0].name).toBe('Atlas')
    expect(result[0].id).toBe('a1')
  })

  it('"你好"（无 @）不应匹配', () => {
    const agents = [{ id: 'a1', name: 'Atlas' }]
    const result = parseMentions('你好', agents)
    expect(result).toHaveLength(0)
  })

  it('"@Atlas @Scholar 讨论" 应匹配两个', () => {
    const agents = [
      { id: 'a1', name: 'Atlas' },
      { id: 'a2', name: 'Scholar' },
    ]
    const result = parseMentions('@Atlas @Scholar 讨论', agents)
    expect(result).toHaveLength(2)
    const names = result.map((r) => r.name).sort()
    expect(names).toEqual(['Atlas', 'Scholar'])
  })
})

describe('parseMentions 长名称优先匹配', () => {
  it('"@张三丰" + [张三, 张三丰] 应只匹配张三丰', () => {
    const agents = [
      { id: 'a1', name: '张三' },
      { id: 'a2', name: '张三丰' },
    ]
    const result = parseMentions('@张三丰', agents)
    expect(result).toHaveLength(1)
    expect(result[0].name).toBe('张三丰')
  })

  it('"@张三" + [张三, 张三丰] 应只匹配张三', () => {
    const agents = [
      { id: 'a1', name: '张三' },
      { id: 'a2', name: '张三丰' },
    ]
    const result = parseMentions('@张三', agents)
    expect(result).toHaveLength(1)
    expect(result[0].name).toBe('张三')
  })

  it('长名称前缀不应误匹配短名称（@张三丰 后接行尾）', () => {
    const agents = [
      { id: 'a1', name: '张三' },
      { id: 'a2', name: '张三丰' },
    ]
    // @张三丰 后无标点，依赖 $ 行尾断言匹配
    const result = parseMentions('@张三丰', agents)
    expect(result.map((r) => r.name)).toEqual(['张三丰'])
  })
})

describe('parseMentions 边界场景', () => {
  it('空文本应返回空数组', () => {
    expect(parseMentions('', [{ id: 'a1', name: 'Atlas' }])).toHaveLength(0)
  })

  it('空 agents 列表应返回空数组', () => {
    expect(parseMentions('@Atlas 你好', [])).toHaveLength(0)
  })

  it('不存在的智能体名称不应被匹配', () => {
    const agents = [{ id: 'a1', name: 'Atlas' }]
    expect(parseMentions('@Nobody 你好', agents)).toHaveLength(0)
  })

  it('@ 后紧跟标点（名称后是逗号）应正确匹配', () => {
    const agents = [{ id: 'a1', name: 'Atlas' }]
    const result = parseMentions('@Atlas，你好', agents)
    expect(result).toHaveLength(1)
    expect(result[0].name).toBe('Atlas')
  })

  it('@ 后紧跟句号应正确匹配', () => {
    const agents = [{ id: 'a1', name: 'Atlas' }]
    const result = parseMentions('@Atlas。', agents)
    expect(result).toHaveLength(1)
  })

  it('同一智能体被 @ 多次只返回一次（去重）', () => {
    const agents = [{ id: 'a1', name: 'Atlas' }]
    const result = parseMentions('@Atlas @Atlas 你好', agents)
    expect(result).toHaveLength(1)
  })

  it('名称中含正则特殊字符应被正确转义', () => {
    // 含 . 的名称
    const agents = [{ id: 'a1', name: 'Agent.v2' }]
    const result = parseMentions('@Agent.v2 你好', agents)
    expect(result).toHaveLength(1)
    expect(result[0].name).toBe('Agent.v2')
  })

  it('未以 @ 开头的名称文本不应被匹配', () => {
    const agents = [{ id: 'a1', name: 'Atlas' }]
    expect(parseMentions('Atlas 你好', agents)).toHaveLength(0)
    expect(parseMentions('跟我说说 Atlas', agents)).toHaveLength(0)
  })

  it('部分匹配不应触发（@AtlasX 不应匹配 Atlas）', () => {
    const agents = [{ id: 'a1', name: 'Atlas' }]
    // @AtlasX 后接空格，但 Atlas 后是 X（非边界），不应匹配
    expect(parseMentions('@AtlasX 你好', agents)).toHaveLength(0)
  })
})

describe('parseMentions 中文智能体名称', () => {
  it('中文 @ 名称应正确匹配', () => {
    const agents = [
      { id: 'a1', name: '学者' },
      { id: 'a2', name: '研究员' },
    ]
    const result = parseMentions('@学者 请分析', agents)
    expect(result).toHaveLength(1)
    expect(result[0].name).toBe('学者')
  })

  it('多个中文 @ 名称混合应正确匹配', () => {
    const agents = [
      { id: 'a1', name: '学者' },
      { id: 'a2', name: 'Atlas' },
    ]
    const result = parseMentions('@学者 @Atlas 协作', agents)
    expect(result).toHaveLength(2)
  })

  it('中文 @ 名称后接中文标点应正确匹配', () => {
    const agents = [{ id: 'a1', name: '学者' }]
    expect(parseMentions('@学者：请开始', agents)).toHaveLength(1)
    expect(parseMentions('@学者！', agents)).toHaveLength(1)
  })
})
