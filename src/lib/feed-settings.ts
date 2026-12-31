// ====================================================
// 资讯与论文检索设置（data.* 设置项）
//
// 消费方：GET /api/news、GET /api/papers
// 仅在用户未显式传 ?limit= 时生效，作为默认返回条数上限。
// ====================================================

import { db } from '@/lib/db'

export interface FeedSettings {
  maxResults: number
  paperSources: string[]
}

const DEFAULT_MAX_RESULTS = 30
const MIN_RESULTS = 1
const MAX_RESULTS = 100

export function clampFeedLimit(value: unknown, fallback = DEFAULT_MAX_RESULTS): number {
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(Math.max(Math.round(parsed), MIN_RESULTS), MAX_RESULTS)
}

/** 读取 data.maxResults（未配置或非法时回退默认值），并按 [1, 100] 夹紧 */
export async function getFeedSettings(): Promise<FeedSettings> {
  try {
    const rows = await db.setting.findMany({
      where: { key: { in: ['data.maxResults', 'data.paperSources'] } },
    })
    const map = new Map(rows.map((row) => [row.key, row.value]))
    return {
      maxResults: clampFeedLimit(map.get('data.maxResults')),
      paperSources: (map.get('data.paperSources') || '')
        .split(',')
        .map((source) => source.trim())
        .filter(Boolean),
    }
  } catch {
    return { maxResults: DEFAULT_MAX_RESULTS, paperSources: [] }
  }
}
