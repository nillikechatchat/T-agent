import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/workspace', () => ({
  readFile: vi.fn().mockResolvedValue('mock file content'),
  writeFile: vi.fn().mockResolvedValue(undefined),
  listFiles: vi.fn().mockResolvedValue(['file1.txt', 'file2.txt']),
  deleteFile: vi.fn().mockResolvedValue(undefined),
}))

import {
  listBuiltinTools,
  registerBuiltinTool,
  buildToolsPrompt,
  executeTool,
  type ToolDefinition,
  type BuiltinTool,
  type ToolCallResult,
} from '@/lib/tools'

describe('listBuiltinTools 工具注册表', () => {
  it('应返回非空工具列表', () => {
    const tools = listBuiltinTools()
    expect(tools.length).toBeGreaterThan(0)
  })

  it('每个工具应包含 name/description/parameters/category', () => {
    const tools = listBuiltinTools()
    for (const tool of tools) {
      expect(tool).toHaveProperty('name')
      expect(tool).toHaveProperty('description')
      expect(tool).toHaveProperty('parameters')
      expect(tool).toHaveProperty('category')
      expect(typeof tool.name).toBe('string')
      expect(Array.isArray(tool.parameters)).toBe(true)
    }
  })

  it('应包含核心文件操作工具', () => {
    const tools = listBuiltinTools()
    const toolNames = tools.map((t) => t.name)
    expect(toolNames).toContain('read_file')
    expect(toolNames).toContain('write_file')
    expect(toolNames).toContain('list_files')
  })

  it('应包含 shell 执行工具', () => {
    const tools = listBuiltinTools()
    const toolNames = tools.map((t) => t.name)
    expect(toolNames).toContain('shell')
  })
})

describe('registerBuiltinTool 工具注册', () => {
  it('应能注册新工具并出现在列表中', () => {
    const newTool: BuiltinTool = {
      definition: {
        name: 'test_tool',
        description: 'A test tool',
        parameters: [],
        category: 'file',
      },
      execute: vi.fn().mockResolvedValue({ success: true, output: 'ok' }),
    }

    registerBuiltinTool(newTool)
    const tools = listBuiltinTools()
    const toolNames = tools.map((t) => t.name)

    expect(toolNames).toContain('test_tool')
  })

  it('注册同名工具应覆盖已有工具', () => {
    const originalTools = listBuiltinTools()
    const readFileCount = originalTools.filter((t) => t.name === 'read_file').length
    expect(readFileCount).toBe(1)

    const overrideTool: BuiltinTool = {
      definition: {
        name: 'read_file',
        description: 'Overridden read_file',
        parameters: [],
        category: 'file',
      },
      execute: vi.fn().mockResolvedValue({ success: true, output: 'overridden' }),
    }
    registerBuiltinTool(overrideTool)

    const updatedTools = listBuiltinTools()
    const readFileTools = updatedTools.filter((t) => t.name === 'read_file')
    expect(readFileTools).toHaveLength(1)
    expect(readFileTools[0].description).toBe('Overridden read_file')
  })
})

describe('buildToolsPrompt 工具提示构建', () => {
  it('无过滤时应包含所有工具', () => {
    const prompt = buildToolsPrompt()
    expect(prompt).toContain('read_file')
    expect(prompt).toContain('shell')
  })

  it('指定工具白名单时应只包含指定工具', () => {
    const prompt = buildToolsPrompt(['read_file'])
    expect(prompt).toContain('read_file')
    expect(prompt).not.toContain('shell')
  })

  it('无工具时应返回提示信息', () => {
    const prompt = buildToolsPrompt([])
    expect(typeof prompt).toBe('string')
    expect(prompt.length).toBeGreaterThan(0)
  })
})

describe('executeTool 工具执行', () => {
  it('应成功执行已知工具', async () => {
    const result = await executeTool('agent-1', 'read_file', { path: 'test.txt' })
    expect(result).toHaveProperty('success')
    expect(result).toHaveProperty('output')
  })

  it('未知工具应返回失败结果', async () => {
    const result = await executeTool('agent-1', 'nonexistent_tool', {})
    expect(result.success).toBe(false)
    expect(result.error).toBeDefined()
  })

  it('应返回符合 ToolCallResult 类型的结果', async () => {
    const result: ToolCallResult = await executeTool('agent-1', 'read_file', { path: 'test.txt' })
    expect(typeof result.success).toBe('boolean')
    expect(typeof result.output).toBe('string')
  })
})

describe('ToolDefinition 类型', () => {
  it('应接受有效的工具定义', () => {
    const def: ToolDefinition = {
      name: 'my_tool',
      description: 'My custom tool',
      parameters: [
        { name: 'input', type: 'string', description: 'The input', required: true },
        { name: 'count', type: 'number', description: 'Count' },
      ],
      category: 'file',
    }
    expect(def.name).toBe('my_tool')
    expect(def.parameters).toHaveLength(2)
  })
})
