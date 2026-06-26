import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { invalidateProviderConfigCache } from '@/lib/llm'
import { FALLBACK_MODEL } from '@/lib/constants'

export const dynamic = 'force-dynamic'

// 默认配置项（首次访问时初始化）
const DEFAULT_SETTINGS: Array<{ key: string; value: string; category: string; secret: boolean }> = [
  // 通用
  { key: 'general.defaultModel', value: FALLBACK_MODEL, category: 'general', secret: false },
  { key: 'general.language', value: 'zh-CN', category: 'general', secret: false },
  { key: 'general.theme', value: 'dark', category: 'general', secret: false },
  // 智能体默认
  { key: 'agent.defaultTemperature', value: '0.7', category: 'agent', secret: false },
  { key: 'agent.defaultSystemPrompt', value: '你是一个专业、友好的智能助手。请使用中文回复，回答清晰、准确、有条理。', category: 'agent', secret: false },
  { key: 'agent.autoSaveConversation', value: 'true', category: 'agent', secret: false },
  // 数据与检索
  { key: 'data.crawlFrequency', value: '6h', category: 'data', secret: false },
  { key: 'data.paperSources', value: 'arxiv,github,blogs', category: 'data', secret: false },
  { key: 'data.maxResults', value: '20', category: 'data', secret: false },
  // 通知
  { key: 'notify.taskDone', value: 'true', category: 'notify', secret: false },
  { key: 'notify.error', value: 'true', category: 'notify', secret: false },
  { key: 'notify.digest', value: 'false', category: 'notify', secret: false },
  // 国产厂商 API Key（默认空）
  { key: 'provider.zai.apiKey', value: '', category: 'provider', secret: true },
  { key: 'provider.zai.baseUrl', value: 'https://open.bigmodel.cn/api/paas/v4', category: 'provider', secret: false },
  { key: 'provider.qwen.apiKey', value: '', category: 'provider', secret: true },
  { key: 'provider.qwen.baseUrl', value: 'https://dashscope.aliyuncs.com/compatible-mode/v1', category: 'provider', secret: false },
  { key: 'provider.moonshot.apiKey', value: '', category: 'provider', secret: true },
  { key: 'provider.moonshot.baseUrl', value: 'https://api.moonshot.cn/v1', category: 'provider', secret: false },
  { key: 'provider.ernie.apiKey', value: '', category: 'provider', secret: true },
  { key: 'provider.ernie.baseUrl', value: 'https://qianfan.baidubce.com/v2', category: 'provider', secret: false },
  { key: 'provider.spark.apiKey', value: '', category: 'provider', secret: true },
  { key: 'provider.spark.baseUrl', value: 'https://spark-api-open.xf-yun.com/v1', category: 'provider', secret: false },
  { key: 'provider.minimax.apiKey', value: '', category: 'provider', secret: true },
  { key: 'provider.minimax.baseUrl', value: 'https://api.minimax.io/v1', category: 'provider', secret: false },
  { key: 'provider.baichuan.apiKey', value: '', category: 'provider', secret: true },
  { key: 'provider.baichuan.baseUrl', value: 'https://api.baichuan-ai.com/v1', category: 'provider', secret: false },
  { key: 'provider.yi.apiKey', value: '', category: 'provider', secret: true },
  { key: 'provider.yi.baseUrl', value: 'https://api.lingyiwanwu.com/v1', category: 'provider', secret: false },
  { key: 'provider.hunyuan.apiKey', value: '', category: 'provider', secret: true },
  { key: 'provider.hunyuan.baseUrl', value: 'https://api.hunyuan.cloud.tencent.com/v1', category: 'provider', secret: false },
  { key: 'provider.doubao.apiKey', value: '', category: 'provider', secret: true },
  { key: 'provider.doubao.baseUrl', value: 'https://ark.cn-beijing.volces.com/api/v3', category: 'provider', secret: false },
  { key: 'provider.deepseek.apiKey', value: '', category: 'provider', secret: true },
  { key: 'provider.deepseek.baseUrl', value: 'https://api.deepseek.com/v1', category: 'provider', secret: false },
  // 海外厂商
  { key: 'provider.openai.apiKey', value: '', category: 'provider', secret: true },
  { key: 'provider.openai.baseUrl', value: 'https://api.openai.com/v1', category: 'provider', secret: false },
  { key: 'provider.anthropic.apiKey', value: '', category: 'provider', secret: true },
  { key: 'provider.anthropic.baseUrl', value: 'https://api.anthropic.com', category: 'provider', secret: false },
  { key: 'provider.google.apiKey', value: '', category: 'provider', secret: true },
  { key: 'provider.google.baseUrl', value: 'https://generativelanguage.googleapis.com', category: 'provider', secret: false },
  { key: 'provider.mistral.apiKey', value: '', category: 'provider', secret: true },
  { key: 'provider.mistral.baseUrl', value: 'https://api.mistral.ai/v1', category: 'provider', secret: false },
]

// 敏感字段脱敏：返回掩码 + 是否已配置标记
function maskValue(value: string): { value: string; configured: boolean } {
  if (!value) return { value: '', configured: false }
  if (value.length <= 8) return { value: '••••', configured: true }
  return { value: value.slice(0, 4) + '••••' + value.slice(-4), configured: true }
}

async function ensureDefaults() {
  const existing = await db.setting.findMany()
  const existingKeys = new Set(existing.map((s) => s.key))
  const missing = DEFAULT_SETTINGS.filter((d) => !existingKeys.has(d.key))
  if (missing.length > 0) {
    await db.setting.createMany({ data: missing })
  }
}

// GET /api/settings — 获取所有配置（敏感字段脱敏）
export async function GET(req: NextRequest) {
  await ensureDefaults()
  const settings = await db.setting.findMany()
  const result: Record<string, { value: string; configured?: boolean; secret: boolean; category: string }> = {}
  for (const s of settings) {
    if (s.secret) {
      const masked = maskValue(s.value)
      result[s.key] = { value: masked.value, configured: masked.configured, secret: true, category: s.category }
    } else {
      result[s.key] = { value: s.value, secret: false, category: s.category }
    }
  }
  return NextResponse.json({ settings: result })
}

// PUT /api/settings — 批量更新配置
// body: { settings: { "key": "value", ... } }
// 敏感字段：值为空字符串表示不修改；值为非空表示更新；值为 "__CLEAR__" 表示清空
export async function PUT(req: NextRequest) {
  try {
    const body = await req.json()
    const { settings } = body as { settings: Record<string, string> }
    if (!settings || typeof settings !== 'object') {
      return NextResponse.json({ error: 'settings 对象必填' }, { status: 400 })
    }

    await ensureDefaults()
    const allSettings = await db.setting.findMany()
    const settingMap = new Map(allSettings.map((s) => [s.key, s]))

    const updates: Promise<unknown>[] = []
    for (const [key, value] of Object.entries(settings)) {
      const existing = settingMap.get(key)
      if (!existing) continue

      let finalValue = value
      if (existing.secret) {
        // 敏感字段特殊处理
        if (value === '') {
          continue // 空字符串 = 不修改
        }
        if (value === '__CLEAR__') {
          finalValue = ''
        }
        // 否则用新值更新
      }

      updates.push(
        db.setting.upsert({
          where: { key },
          create: { key, value: finalValue, category: existing.category, secret: existing.secret },
          update: { value: finalValue },
        })
      )
    }

    await Promise.all(updates)

    // 配置更新后清除厂商配置缓存
    invalidateProviderConfigCache()

    // 返回更新后的脱敏结果
    const refreshed = await db.setting.findMany()
    const result: Record<string, { value: string; configured?: boolean; secret: boolean }> = {}
    for (const s of refreshed) {
      if (s.secret) {
        const masked = maskValue(s.value)
        result[s.key] = { value: masked.value, configured: masked.configured, secret: true }
      } else {
        result[s.key] = { value: s.value, secret: false }
      }
    }
    return NextResponse.json({ settings: result })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
