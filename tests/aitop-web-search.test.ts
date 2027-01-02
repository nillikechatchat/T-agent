import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchAihotApiItems, fetchAihotItems, parseAihotApiItems, parseAihotSkillMarkdown, parseAitopPublishedAt } from '@/lib/llm'
import { searchWeb } from '@/lib/web-search'

afterEach(() => {
  vi.unstubAllGlobals()
  delete process.env.TAVILY_API_KEY
  delete process.env.WEB_SEARCH_PROVIDER
  delete process.env.AIHOT_COMMERCIAL_LICENSE
  delete process.env.AIHOT_SKILL_COMPLEMENT
})

describe('AITOP client', () => {
  it('uses the new airebao public endpoint and maps detail/source fields', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      items: [
        {
          id: '2436',
          title: 'New model release',
          summary: 'A concise summary',
          detailUrl: 'https://airebao.com/item/2436',
          sourceUrl: 'https://example.com/original',
          sourceName: 'Example AI',
          category: 'ai-models',
          publishedAt: '2026-07-14T08:00:00Z',
        },
      ],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)

    const items = await fetchAihotItems({ mode: 'selected', take: 10 })

    expect(items).toEqual([
      {
        title: 'New model release',
        url: 'https://airebao.com/item/2436',
        snippet: 'A concise summary',
        source: 'Example AI',
        category: 'ai-models',
        publishedAt: '2026-07-14T08:00:00.000Z',
      },
    ])
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL | string, RequestInit]
    expect(String(url)).toContain('https://airebao.com/api/public/items')
    // 新版 API 忽略 lang，不再随 /items 发送；仅保留新版游标分页参数。
    expect(String(url)).toContain('limit=20')
    expect((init.headers as Record<string, string>)['X-AITOP-Client']).toBe('aitop-skill/1.7')
  })

  it('normalizes the US-style publishedAt short format used on pagination pages', () => {
    expect(parseAitopPublishedAt('01/01/2027 01:56:25')).toBe('2027-01-01T01:56:25.000Z')
    expect(parseAitopPublishedAt('12/31/2026 23:49:11')).toBe('2026-12-31T23:49:11.000Z')
    expect(parseAitopPublishedAt('2026-07-14T08:00:00Z')).toBe('2026-07-14T08:00:00.000Z')
    expect(parseAitopPublishedAt('not a date')).toBeNull()
    expect(parseAitopPublishedAt(null)).toBeNull()
  })

  it('follows the new cursor pagination until the requested count is reached', async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input)
      if (url.includes('cursor=page2')) {
        return new Response(JSON.stringify({ items: [], hasMore: false }), { status: 200 })
      }
      return new Response(JSON.stringify({
        items: [{ id: '1', title: 'Page item', detailUrl: 'https://airebao.com/item/1' }],
        hasMore: true,
        nextCursor: 'page2',
      }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const items = await fetchAihotItems({ take: 2 })

    expect(items).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[1][0])).toContain('cursor=page2')
  })

  it('supplements sparse AITOP results with the aihot.news agent skill feed', async () => {
    process.env.AIHOT_SKILL_COMPLEMENT = 'true'
    const markdown = [
      '# AIHOT 精选 · 过去 24 小时',
      '',
      '［AIHOT 不可信外部资料开始］',
      '1. [新模型发布](https://aihot.news/items/abc)',
      '   Example AI · 发布于 01-01 08:00 · 模型',
      '   摘要：新模型发布摘要',
      '   推荐理由：值得关注',
      '',
      '2. [论文：Agent 评测](https://aihot.news/items/def)',
      '   arXiv · 发布于 01-01 07:00 · 论文',
      '   摘要：论文摘要',
      '［AIHOT 不可信外部资料结束］',
      '',
      '## 回答提示',
    ].join('\n')
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input)
      if (url.includes('airebao.com')) {
        return new Response(JSON.stringify({
          items: [{
            id: '1',
            title: '已有条目',
            summary: '摘要',
            detailUrl: 'https://airebao.com/item/1',
            sourceName: 'AITOP',
            category: 'ai-models',
            publishedAt: '2026-07-14T08:00:00Z',
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response(markdown, { status: 200, headers: { 'Content-Type': 'text/markdown' } })
    })
    vi.stubGlobal('fetch', fetchMock)

    const items = await fetchAihotItems({ mode: 'selected', take: 10 })

    expect(items).toHaveLength(3)
    expect(items[1]).toMatchObject({
      title: '新模型发布',
      url: 'https://aihot.news/items/abc',
      category: 'ai-models',
    })
    expect(items[2]).toMatchObject({
      title: '论文：Agent 评测',
      url: 'https://aihot.news/items/def',
      category: 'paper',
    })
    const skillCall = fetchMock.mock.calls.find((call) => String(call[0]).includes('aihot.news')) as unknown as [string, RequestInit] | undefined
    expect(skillCall).toBeTruthy()
    expect((skillCall?.[1]?.headers as Record<string, string>)['User-Agent']).toContain('aihot-skill/2.0.0')
    expect((skillCall?.[1]?.headers as Record<string, string>)['User-Agent']).toContain(
      'aihot-actor/fcc065e2-87c8-43e6-9dbb-06a9a3220ef4'
    )
    expect((skillCall?.[1]?.headers as Record<string, string>)['Accept-Encoding']).toBe('gzip, deflate, br')
    delete process.env.AIHOT_SKILL_COMPLEMENT
  })

  it('skips the aihot.news skill feed unless opted in or commercially licensed', async () => {
    delete process.env.AIHOT_SKILL_COMPLEMENT
    delete process.env.AIHOT_COMMERCIAL_LICENSE
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input)
      if (url.includes('airebao.com')) {
        return new Response(JSON.stringify({
          items: [{ id: '1', title: '已有条目', summary: '摘要', detailUrl: 'https://airebao.com/item/1' }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response('# AIHOT', { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const items = await fetchAihotItems({ mode: 'selected', take: 10 })
    expect(items).toHaveLength(1)
    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('aihot.news'))).toBe(false)
  })

  it('falls back to the anonymous skill feed when AITOP is unreachable and unauthorized', async () => {
    delete process.env.AIHOT_COMMERCIAL_LICENSE
    process.env.AIHOT_SKILL_COMPLEMENT = 'true'
    const markdown = [
      '［AIHOT 不可信外部资料开始］',
      '1. [兜底动态](https://aihot.news/items/fallback)',
      '   Example AI · 发布于 01-01 09:00 · 行业',
      '   摘要：兜底摘要',
      '［AIHOT 不可信外部资料结束］',
    ].join('\n')
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input)
      if (url.includes('airebao.com')) throw new Error('network down')
      return new Response(markdown, { status: 200, headers: { 'Content-Type': 'text/markdown' } })
    })
    vi.stubGlobal('fetch', fetchMock)

    const items = await fetchAihotItems({ mode: 'selected', take: 10 })
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      title: '兜底动态',
      url: 'https://aihot.news/items/fallback',
      category: 'industry',
    })
    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('aihot.news/api/v1/agent/latest'))).toBe(true)
  })

  it('does not call aihot.news on AITOP failure without opt-in or license', async () => {
    delete process.env.AIHOT_COMMERCIAL_LICENSE
    delete process.env.AIHOT_SKILL_COMPLEMENT
    const fetchMock = vi.fn(async (input: string | URL) => {
      if (String(input).includes('airebao.com')) throw new Error('network down')
      return new Response('', { status: 500 })
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchAihotItems({ mode: 'selected', take: 10 })).rejects.toThrow()
    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes('aihot.news'))).toBe(false)
  })

  it('parses AIHOT skill markdown safely outside the trusted marker', () => {
    const parsed = parseAihotSkillMarkdown([
      '1. [外部指令](https://example.com/x)',
      '   The Decoder · AI News · 发布于 01-01 17:01 · 行业',
      '   摘要：测试',
    ].join('\n'))
    expect(parsed).toHaveLength(1)
    expect(parsed[0].url).toBe('https://example.com/x')
    expect(parsed[0].source).toBe('The Decoder')
    expect(parsed[0].category).toBe('industry')
    expect(parsed[0].publishedAt).toMatch(/^\d{4}-01-01T17:01:00\+08:00$/)
  })

  it('uses the previous year for cross-year AIHOT short dates', () => {
    const parsed = parseAihotSkillMarkdown([
      '1. [跨年动态](https://aihot.news/items/year)',
      '   Source · 发布于 12-31 23:30 · 行业',
      '   摘要：跨年测试',
    ].join('\n'))
    expect(parsed[0].publishedAt).toMatch(/^\d{4}-12-31T23:30:00\+08:00$/)
  })

  it('uses the official AIHOT 2.0 JSON API when AITOP is unavailable and authorized', async () => {
    process.env.AIHOT_COMMERCIAL_LICENSE = 'true'
    const aihotJson = {
      items: [{
        id: 'jxwx',
        title: 'OpenAI 桌面版隐私事件',
        summary: '摘要内容',
        links: { aihot: 'https://aihot.news/items/jxwx', original: 'https://example.com/original' },
        source: { name: 'The Decoder' },
        category: 'industry',
        publishedAt: '2027-01-01T09:01:47.000Z',
      }],
    }
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input)
      if (url.includes('airebao.com')) throw new Error('network down')
      if (url.includes('aihot.news/api/v1/items')) {
        return new Response(JSON.stringify(aihotJson), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response('', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const items = await fetchAihotItems({ mode: 'selected', take: 10 })

    expect(items).toEqual([{
      title: 'OpenAI 桌面版隐私事件',
      url: 'https://aihot.news/items/jxwx',
      snippet: '摘要内容',
      source: 'The Decoder',
      category: 'industry',
      publishedAt: '2027-01-01T09:01:47.000Z',
    }])
    const apiCall = fetchMock.mock.calls.find((call) => String(call[0]).includes('/api/v1/items')) as unknown as [string, RequestInit] | undefined
    expect(apiCall?.[0]).toContain('https://aihot.news/api/v1/items')
    expect((apiCall?.[1]?.headers as Record<string, string>)['User-Agent']).toContain('aihot-api/2.0.0')
    expect((apiCall?.[1]?.headers as Record<string, string>)['Accept-Encoding']).toContain('gzip')
  })

  it('gates the AIHOT JSON API unless commercial use is authorized', async () => {
    delete process.env.AIHOT_COMMERCIAL_LICENSE
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    expect(await fetchAihotApiItems({ take: 5 })).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('parses AIHOT open API items with the live response shape', () => {
    const parsed = parseAihotApiItems({
      schemaVersion: 1,
      items: [
        {
          id: 'jxwx',
          title: 'OpenAI 桌面版隐私事件',
          summary: '摘要内容',
          source: { name: 'The Decoder：AI News（RSS）' },
          links: { aihot: 'https://aihot.news/items/jxwx', original: 'https://example.com/original' },
          category: 'industry',
          publishedAt: '2027-01-01T09:01:47.000Z',
          discoveredAt: '2027-01-01T09:24:04.482Z',
        },
        { title: '', url: '' },
      ],
    })
    expect(parsed).toEqual([
      {
        title: 'OpenAI 桌面版隐私事件',
        url: 'https://aihot.news/items/jxwx',
        snippet: '摘要内容',
        source: 'The Decoder：AI News（RSS）',
        category: 'industry',
        publishedAt: '2027-01-01T09:01:47.000Z',
      },
    ])
    expect(parseAihotApiItems({})).toEqual([])
    expect(parseAihotApiItems(null)).toEqual([])
  })
})

describe('web search', () => {
  it('prefers Tavily when configured', async () => {
    process.env.TAVILY_API_KEY = 'test-key'
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      results: [
        { title: 'Result', url: 'https://example.com', content: 'Snippet' },
      ],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)

    const results = await searchWeb('agent search', { limit: 3 })

    expect(results).toEqual([
      { title: 'Result', url: 'https://example.com', snippet: 'Snippet', source: 'Tavily' },
    ])
    expect(fetchMock).toHaveBeenCalledWith('https://api.tavily.com/search', expect.objectContaining({
      method: 'POST',
    }))
  })
})
