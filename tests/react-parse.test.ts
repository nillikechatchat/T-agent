import { describe, it, expect } from 'vitest'

// 提取 parseToolCall 逻辑为独立函数进行测试
function parseToolCall(content: string): { toolName: string; args: Record<string, unknown> } | null {
  const match = content.match(/TOOL_CALL:\s*([\w-]+)\s*\n\s*ARGS:\s*(\{[\s\S]*\})/)
  if (!match) return null
  try {
    const toolName = match[1].trim()
    const jsonStr = match[2]
    const firstBrace = jsonStr.indexOf('{')
    const lastBrace = jsonStr.lastIndexOf('}')
    if (firstBrace === -1 || lastBrace === -1) return null
    const args = JSON.parse(jsonStr.slice(firstBrace, lastBrace + 1))
    return { toolName, args }
  } catch {
    return null
  }
}

describe('ReAct parseToolCall 解析', () => {
  it('标准格式应正确解析', () => {
    const result = parseToolCall('TOOL_CALL: shell\nARGS: {"command": "ls -la"}')
    expect(result).not.toBeNull()
    expect(result!.toolName).toBe('shell')
    expect(result!.args).toEqual({ command: 'ls -la' })
  })

  it('带连字符的工具名应正确解析', () => {
    const result = parseToolCall('TOOL_CALL: web-search\nARGS: {"query": "test"}')
    expect(result).not.toBeNull()
    expect(result!.toolName).toBe('web-search')
  })

  it('嵌套 JSON 应正确解析', () => {
    const result = parseToolCall('TOOL_CALL: shell\nARGS: {"command": "echo", "env": {"KEY": "val"}}')
    expect(result).not.toBeNull()
    expect(result!.args).toEqual({ command: 'echo', env: { KEY: 'val' } })
  })

  it('无工具调用时应返回 null', () => {
    expect(parseToolCall('Hello, how can I help you?')).toBeNull()
    expect(parseToolCall('')).toBeNull()
    expect(parseToolCall('TOOL_CALL:')).toBeNull()
  })

  it('格式错误的 JSON 应返回 null', () => {
    expect(parseToolCall('TOOL_CALL: shell\nARGS: {invalid json}')).toBeNull()
  })

  it('多余空白应被容忍', () => {
    const result = parseToolCall('TOOL_CALL:   read_file  \n  ARGS:   {"path": "test.txt"}  ')
    expect(result).not.toBeNull()
    expect(result!.toolName).toBe('read_file')
    expect(result!.args).toEqual({ path: 'test.txt' })
  })
})

describe('ReAct parseToolCall 边界情况', () => {
  it('多行 ARGS 应正确解析', () => {
    const result = parseToolCall('TOOL_CALL: shell\nARGS: {\n  "command": "echo hello",\n  "cwd": "/tmp"\n}')
    expect(result).not.toBeNull()
    expect(result!.args).toEqual({ command: 'echo hello', cwd: '/tmp' })
  })

  it('数字参数应正确解析', () => {
    const result = parseToolCall('TOOL_CALL: web_search\nARGS: {"query": "test", "num": 5}')
    expect(result).not.toBeNull()
    expect(result!.args.num).toBe(5)
  })

  it('布尔参数应正确解析', () => {
    const result = parseToolCall('TOOL_CALL: shell\nARGS: {"command": "ls", "verbose": true}')
    expect(result).not.toBeNull()
    expect(result!.args.verbose).toBe(true)
  })
})
