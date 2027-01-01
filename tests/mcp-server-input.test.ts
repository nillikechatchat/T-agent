import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { validateMcpServerForConnection, validateMcpServerInput } from '@/lib/mcp-server-input'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const mcpClient = vi.hoisted(() => ({
  mcpClientManager: {
    connectStdio: vi.fn(),
    connectHttp: vi.fn(),
    disconnect: vi.fn(),
    syncToDb: vi.fn(),
    getConnection: vi.fn(),
    callTool: vi.fn(),
  },
}))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/mcp-client', () => mcpClient)

import { POST as createServer } from '@/app/api/mcp/servers/route'
import { PATCH as patchServer } from '@/app/api/mcp/servers/[id]/route'
import { POST as connectServer } from '@/app/api/mcp/connect/route'
import { POST as callTool } from '@/app/api/mcp/call/route'

const adminSession = { ok: true, userId: 'admin-1', role: 'admin' }

function request(path: string, body: unknown) {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('MCP server input validation', () => {
  it('accepts safe stdio and http server definitions', () => {
    const stdio = validateMcpServerInput({
      name: 'filesystem', transport: 'stdio', command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem', '/tmp'],
      env: { API_TOKEN: '{{SECRET_demo}}' },
    })
    expect(stdio.ok).toBe(true)

    const http = validateMcpServerInput({
      name: 'remote', transport: 'http', url: 'https://mcp.example.com/sse',
    })
    expect(http.ok).toBe(true)
  })

  it.each([
    [{ name: 'bad', transport: 'ftp', url: 'ftp://example.com' }, 'transport 不支持'],
    [{ name: 'bad', transport: 'http', url: 'http://127.0.0.1:8080/mcp' }, 'url 不合法或指向受限地址'],
    [{ name: 'bad', transport: 'http', url: 'http://169.254.169.254/latest/meta-data' }, 'url 不合法或指向受限地址'],
    [{ name: 'bad', transport: 'stdio', command: 'npx; rm -rf /' }, 'command 不允许包含 shell 元字符'],
    [{ name: 'bad', transport: 'stdio', command: 'rm -rf /' }, '检测到危险命令模式'],
    [{ name: 'bad', transport: 'stdio', command: 'npx', env: { PATH: '/tmp' } }, 'env 键名不合规: PATH'],
    [{ name: 'bad', transport: 'stdio', command: 'npx', args: [123] }, 'args 项必须是字符串'],
    [{ name: 'bad', transport: 'stdio', command: 'npx', extra: 'x' }, '不支持的字段: extra'],
    [{ name: '', transport: 'stdio', command: 'npx' }, 'name 必填且不超过 120 字符'],
  ])('rejects unsafe or malformed payload %#', (payload, expected) => {
    const result = validateMcpServerInput(payload)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toBe(expected)
  })

  it('revalidates merged PATCH payloads', () => {
    const partial = validateMcpServerInput({ url: 'https://mcp.example.com/sse' }, { partial: true })
    if (!partial.ok) throw new Error(partial.error)
    // 合法 URL 覆盖到已有 http 服务器上仍应通过完整校验
    const merged = validateMcpServerInput({
      name: 'remote', transport: 'http', command: '', args: '[]', env: '{}',
      ...partial.value,
    })
    if (!merged.ok) throw new Error(merged.error)
    expect(merged.ok).toBe(true)

    // 切换到 stdio 但缺少 command 时应被完整校验拦截
    const badPartial = validateMcpServerInput({ transport: 'stdio' }, { partial: true })
    if (!badPartial.ok) throw new Error(badPartial.error)
    const badMerged = validateMcpServerInput({
      name: 'remote', command: '', args: '[]', env: '{}', url: '',
      ...badPartial.value,
    })
    expect(badMerged.ok).toBe(false)
  })

  it('blocks unsafe legacy database records before connecting', () => {
    const unsafe = validateMcpServerForConnection({
      transport: 'http', url: 'http://169.254.169.254/latest/meta-data',
    })
    expect(unsafe.ok).toBe(false)
    expect(mcpClient.mcpClientManager.connectHttp).not.toHaveBeenCalled()
  })
})

describe('MCP routes enforce validation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue(adminSession)
  })

  it('rejects SSRF URL on server creation', async () => {
    const res = await createServer(request('/api/mcp/servers', {
      name: 'internal', transport: 'http', url: 'http://169.254.169.254/latest/meta-data',
    }))
    expect(res.status).toBe(400)
    expect(db.mcpServer.create).not.toHaveBeenCalled()
  })

  it('rejects malformed JSON body on PATCH', async () => {
    vi.mocked(db.mcpServer.findUnique).mockResolvedValue({
      id: 'mcp-1', name: 'local', transport: 'stdio', command: 'npx', args: '[]', env: '{}',
      enabled: false, autoConnect: false,
    } as never)
    const res = await patchServer(request('/api/mcp/servers/mcp-1', '{bad json'), { params: Promise.resolve({ id: 'mcp-1' }) })
    expect(res.status).toBe(400)
    expect(db.mcpServer.update).not.toHaveBeenCalled()
  })

  it('blocks connecting an unsafe stored server', async () => {
    vi.mocked(db.mcpServer.findUnique).mockResolvedValue({
      id: 'mcp-1', name: 'internal', transport: 'http',
      url: 'http://169.254.169.254/latest/meta-data', enabled: false,
    } as never)
    const res = await connectServer(request('/api/mcp/connect', { id: 'mcp-1' }))
    expect(res.status).toBe(400)
    expect(mcpClient.mcpClientManager.connectHttp).not.toHaveBeenCalled()
    expect(db.mcpServer.update).not.toHaveBeenCalled()
  })

  it('validates callTool arguments before forwarding', async () => {
    const res = await callTool(request('/api/mcp/call', { serverId: 'mcp-1', toolName: 'read', args: [1, 2] }))
    expect(res.status).toBe(400)
    expect(mcpClient.mcpClientManager.callTool).not.toHaveBeenCalled()
  })
})
