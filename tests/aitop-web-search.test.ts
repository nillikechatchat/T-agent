import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchAihotItems } from '@/lib/llm'
import { searchWeb } from '@/lib/web-search'

afterEach(() => {
  vi.unstubAllGlobals()
  delete process.env.TAVILY_API_KEY
  delete process.env.WEB_SEARCH_PROVIDER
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
        publishedAt: '2026-07-14T08:00:00Z',
      },
    ])
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL | string, RequestInit]
    expect(String(url)).toContain('https://airebao.com/api/public/items')
    expect(String(url)).toContain('lang=zh')
    expect((init.headers as Record<string, string>)['X-AITOP-Client']).toBe('aitop-skill/1.7')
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
