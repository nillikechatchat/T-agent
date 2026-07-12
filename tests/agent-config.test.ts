import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/workspace', () => ({
  ensureWorkspace: vi.fn().mockResolvedValue('/mock/workspaces/agent-1'),
  writeFile: vi.fn().mockResolvedValue(undefined),
  readFile: vi.fn().mockImplementation((_agentId: string, filePath: string) => {
    if (filePath === 'personality.md') return Promise.resolve('# existing personality')
    if (filePath === 'rules.md') return Promise.resolve('# existing rules')
    return Promise.resolve('# other content')
  }),
}))

vi.mock('@/lib/llm', () => ({
  chatCompletion: vi.fn().mockResolvedValue({ content: '优化后的配置' }),
  resolveModel: vi.fn().mockReturnValue('glm-4.6'),
}))

import { db } from '@/lib/db'

const mockAgent = {
  id: 'agent-1',
  name: 'Test Agent',
  description: 'A test agent',
  type: 'assistant',
  systemPrompt: 'You are helpful',
  model: 'glm-4.6',
  temperature: 0.7,
  runtime: 'built-in',
  capabilities: 'chat,reasoning',
  tags: 'test,agent',
  status: 'active',
  successRate: 95,
  totalRuns: 10,
}

import { initAgentConfigFiles, updatePersonalityFile, updateRulesFile, CONFIG_FILES } from '@/lib/agent-config'
import { ensureWorkspace, writeFile, readFile } from '@/lib/workspace'

beforeEach(() => {
  vi.clearAllMocks()
})

describe('CONFIG_FILES 常量', () => {
  it('应包含全部 5 个配置文件路径', () => {
    expect(CONFIG_FILES).toHaveProperty('personality', 'personality.md')
    expect(CONFIG_FILES).toHaveProperty('rules', 'rules.md')
    expect(CONFIG_FILES).toHaveProperty('systemPrompt', 'system_prompt.md')
    expect(CONFIG_FILES).toHaveProperty('capabilities', 'capabilities.md')
    expect(CONFIG_FILES).toHaveProperty('agentMeta', 'agent.json')
  })
})

describe('initAgentConfigFiles 智能体配置初始化', () => {
  it('应调用 ensureWorkspace 初始化工作区', async () => {
    vi.mocked(db.agent.findUnique).mockResolvedValue(mockAgent as never)

    await initAgentConfigFiles('agent-1')

    expect(ensureWorkspace).toHaveBeenCalledWith('agent-1')
  })

  it('当文件已存在时应跳过 writeFile', async () => {
    vi.mocked(db.agent.findUnique).mockResolvedValue(mockAgent as never)

    await initAgentConfigFiles('agent-1')

    expect(ensureWorkspace).toHaveBeenCalled()
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('智能体不存在时应静默返回', async () => {
    vi.mocked(db.agent.findUnique).mockResolvedValue(null as never)

    await expect(initAgentConfigFiles('nonexistent')).resolves.toBeUndefined()
    expect(ensureWorkspace).not.toHaveBeenCalled()
  })
})

describe('updatePersonalityFile 人格配置更新', () => {
  it('应在人格文件中追加更新内容', async () => {
    await updatePersonalityFile('agent-1', '新增：更加幽默')

    expect(writeFile).toHaveBeenCalledWith(
      'agent-1',
      CONFIG_FILES.personality,
      expect.stringContaining('新增：更加幽默')
    )
  })

  it('应包含评分信息', async () => {
    await updatePersonalityFile('agent-1', '更友好', 85)

    expect(writeFile).toHaveBeenCalledWith(
      'agent-1',
      CONFIG_FILES.personality,
      expect.stringContaining('85')
    )
  })
})

describe('updateRulesFile 规则配置更新', () => {
  it('应在规则文件中追加新规则', async () => {
    await updateRulesFile('agent-1', '用户偏好：使用中文回复')

    expect(writeFile).toHaveBeenCalledWith(
      'agent-1',
      CONFIG_FILES.rules,
      expect.stringContaining('用户偏好：使用中文回复')
    )
  })
})
