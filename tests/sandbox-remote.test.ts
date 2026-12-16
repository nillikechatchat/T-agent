import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RemoteSandboxProvider } from '@/lib/sandbox-remote'

const originalFetch = global.fetch

function jsonResponse(body: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    json: async () => body,
  } as unknown as Response
}

describe('RemoteSandboxProvider', () => {
  beforeEach(() => {
    global.fetch = vi.fn()
  })

  afterEach(() => {
    global.fetch = originalFetch
    vi.restoreAllMocks()
  })

  it('creates sandbox and executes command over HTTP', async () => {
    const fetchMock = vi.mocked(global.fetch)
    fetchMock
      .mockResolvedValueOnce(jsonResponse({}, true, 201))
      .mockResolvedValueOnce(jsonResponse({ stdout: 'hello', stderr: '', exitCode: 0 }))

    const provider = new RemoteSandboxProvider({ baseUrl: 'http://sandbox.local/', token: 'tok' })
    const sandbox = await provider.createSandbox({ agentId: 'agent-1', workingDir: '/work' })

    expect(sandbox.providerType).toBe('remote')
    expect(sandbox.id).toContain('agent-1')
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'http://sandbox.local/create',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ authorization: 'Bearer tok' }),
      })
    )

    const result = await sandbox.execute('echo hello')
    expect(result.stdout).toBe('hello')
    expect(result.exitCode).toBe(0)
    expect(result.duration).toBeGreaterThanOrEqual(0)
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'http://sandbox.local/exec',
      expect.objectContaining({ method: 'POST' })
    )
  })

  it('returns failure result when exec HTTP errors', async () => {
    const fetchMock = vi.mocked(global.fetch)
    fetchMock
      .mockResolvedValueOnce(jsonResponse({}, true, 200))
      .mockResolvedValueOnce(jsonResponse({}, false, 500))

    const provider = new RemoteSandboxProvider({ baseUrl: 'http://sandbox.local' })
    const sandbox = await provider.createSandbox({ agentId: 'agent-2' })
    const result = await sandbox.execute('ls')

    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('Remote sandbox HTTP 500')
  })

  it('healthCheck false without baseUrl, true on ok response', async () => {
    const noUrl = new RemoteSandboxProvider({ baseUrl: '' })
    expect(await noUrl.healthCheck()).toBe(false)

    const fetchMock = vi.mocked(global.fetch)
    fetchMock.mockResolvedValueOnce(jsonResponse({}, true, 200))
    const provider = new RemoteSandboxProvider({ baseUrl: 'http://sandbox.local' })
    expect(await provider.healthCheck()).toBe(true)
    expect(provider.isAvailable).toBe(true)
  })

  it('rejects empty or non-http baseUrl when creating sandbox', async () => {
    const emptyProvider = new RemoteSandboxProvider({ baseUrl: '' })
    await expect(emptyProvider.createSandbox({ agentId: 'a1' })).rejects.toThrow('baseUrl')

    const badSchemeProvider = new RemoteSandboxProvider({ baseUrl: 'ftp://sandbox.local' })
    await expect(badSchemeProvider.createSandbox({ agentId: 'a1' })).rejects.toThrow('http/https')
  })

  it('file operations round-trip through HTTP endpoints', async () => {
    const fetchMock = vi.mocked(global.fetch)
    fetchMock
      .mockResolvedValueOnce(jsonResponse({}, true, 200))
      .mockResolvedValueOnce(jsonResponse({}))
      .mockResolvedValueOnce(jsonResponse({ content: 'file-body' }))
      .mockResolvedValueOnce(jsonResponse({ entries: [{ name: 'a.ts', type: 'file' }] }))

    const provider = new RemoteSandboxProvider({ baseUrl: 'http://sandbox.local' })
    const sandbox = await provider.createSandbox({ agentId: 'agent-3' })
    await sandbox.writeFile('/a.ts', 'x')
    expect(await sandbox.readFile('/a.ts')).toBe('file-body')
    expect(await sandbox.listFiles('/')).toEqual([{ name: 'a.ts', type: 'file' }])
  })
})
