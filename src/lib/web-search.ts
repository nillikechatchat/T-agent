// 联网搜索统一层：优先使用配置的搜索 API，未配置时回退 DuckDuckGo HTML。
// 参考 OpenHands / AutoGen 的分层设计：搜索只负责发现候选链接，正文由 web_fetch 抓取。

export interface WebSearchResult {
  title: string
  url: string
  snippet: string
  source: string
}

export interface WebSearchOptions {
  limit?: number
  provider?: 'tavily' | 'brave' | 'serper' | 'duckduckgo'
  signal?: AbortSignal
}

const SEARCH_TIMEOUT_MS = 20_000
const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

function timeoutSignal(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(SEARCH_TIMEOUT_MS)
  if (!signal) return timeout
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal
}

function cleanText(value: string): string {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

function dedupe(results: WebSearchResult[], limit: number): WebSearchResult[] {
  const seen = new Set<string>()
  const output: WebSearchResult[] = []
  for (const result of results) {
    if (!result.url || seen.has(result.url)) continue
    if (!/^https?:\/\//i.test(result.url)) continue
    seen.add(result.url)
    output.push(result)
    if (output.length >= limit) break
  }
  return output
}

async function searchTavily(query: string, limit: number, signal?: AbortSignal): Promise<WebSearchResult[]> {
  const apiKey = process.env.TAVILY_API_KEY
  if (!apiKey) return []
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: limit,
      search_depth: 'basic',
      include_answer: false,
      include_raw_content: false,
    }),
    signal: timeoutSignal(signal),
  })
  if (!res.ok) throw new Error(`Tavily ${res.status}`)
  const data = await res.json()
  return (data.results || []).map((item: Record<string, unknown>) => ({
    title: String(item.title || ''),
    url: String(item.url || ''),
    snippet: String(item.content || ''),
    source: 'Tavily',
  }))
}

async function searchBrave(query: string, limit: number, signal?: AbortSignal): Promise<WebSearchResult[]> {
  const apiKey = process.env.BRAVE_API_KEY
  if (!apiKey) return []
  const url = new URL('https://api.search.brave.com/res/v1/web/search')
  url.searchParams.set('q', query)
  url.searchParams.set('count', String(limit))
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'X-Subscription-Token': apiKey },
    signal: timeoutSignal(signal),
  })
  if (!res.ok) throw new Error(`Brave ${res.status}`)
  const data = await res.json()
  return (data.web?.results || []).map((item: Record<string, unknown>) => ({
    title: String(item.title || ''),
    url: String(item.url || ''),
    snippet: String(item.description || ''),
    source: 'Brave',
  }))
}

async function searchSerper(query: string, limit: number, signal?: AbortSignal): Promise<WebSearchResult[]> {
  const apiKey = process.env.SERPER_API_KEY
  if (!apiKey) return []
  const res = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
    body: JSON.stringify({ q: query, num: limit }),
    signal: timeoutSignal(signal),
  })
  if (!res.ok) throw new Error(`Serper ${res.status}`)
  const data = await res.json()
  return (data.organic || []).map((item: Record<string, unknown>) => ({
    title: String(item.title || ''),
    url: String(item.link || ''),
    snippet: String(item.snippet || ''),
    source: 'Serper',
  }))
}

async function searchDuckDuckGo(query: string, limit: number, signal?: AbortSignal): Promise<WebSearchResult[]> {
  const url = new URL('https://html.duckduckgo.com/html/')
  url.searchParams.set('q', query)
  const res = await fetch(url, {
    headers: { 'User-Agent': DEFAULT_UA, Accept: 'text/html' },
    signal: timeoutSignal(signal),
  })
  if (!res.ok) throw new Error(`DuckDuckGo ${res.status}`)
  const html = await res.text()
  const results: WebSearchResult[] = []
  const linkPattern = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi
  let match: RegExpExecArray | null
  while ((match = linkPattern.exec(html)) !== null) {
    let href = match[1]
    const redirect = href.match(/[?&]uddg=([^&]+)/)
    if (redirect) {
      try {
        href = decodeURIComponent(redirect[1])
      } catch {}
    }
    const snippetMatch = html
      .slice(match.index, match.index + 1500)
      .match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div)>/i)
    results.push({
      title: cleanText(match[2]),
      url: href,
      snippet: snippetMatch ? cleanText(snippetMatch[1]) : '',
      source: 'DuckDuckGo',
    })
  }
  return results.slice(0, limit)
}

export async function searchWeb(query: string, options: WebSearchOptions = {}): Promise<WebSearchResult[]> {
  const trimmed = query.trim()
  if (!trimmed) return []
  const limit = Math.min(20, Math.max(1, options.limit ?? 5))
  const preferred = options.provider || (process.env.WEB_SEARCH_PROVIDER as WebSearchOptions['provider'] | undefined)

  const providers: Array<{
    name: NonNullable<WebSearchOptions['provider']>
    run: (q: string, n: number, signal?: AbortSignal) => Promise<WebSearchResult[]>
  }> = [
    { name: 'tavily', run: searchTavily },
    { name: 'brave', run: searchBrave },
    { name: 'serper', run: searchSerper },
    { name: 'duckduckgo', run: searchDuckDuckGo },
  ]

  const ordered = preferred
    ? [...providers.filter((item) => item.name === preferred), ...providers.filter((item) => item.name !== preferred)]
    : providers

  let lastError: Error | null = null
  for (const provider of ordered) {
    try {
      const results = await provider.run(trimmed, limit, options.signal)
      if (results.length > 0) return dedupe(results, limit)
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error))
    }
  }
  if (lastError && (process.env.WEB_SEARCH_PROVIDER || process.env.TAVILY_API_KEY || process.env.BRAVE_API_KEY || process.env.SERPER_API_KEY)) {
    throw lastError
  }
  return []
}

export function formatWebSearchResults(results: WebSearchResult[]): string {
  if (results.length === 0) return '未找到相关结果。'
  return results
    .map((result, index) => `${index + 1}. ${result.title}\n   ${result.url}\n   ${result.snippet || '（无摘要）'}`)
    .join('\n\n')
}
