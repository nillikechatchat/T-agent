import ZAI from 'z-ai-web-dev-sdk'
import { FALLBACK_MODEL } from '@/lib/constants'

let zaiInstance: Awaited<ReturnType<typeof ZAI.create>> | null = null

export async function getZAI() {
  if (!zaiInstance) {
    zaiInstance = await ZAI.create()
  }
  return zaiInstance
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

/**
 * 调用 LLM 对话补全
 * @param messages 消息列表
 * @param options.model 模型 id（如 glm-4.6、glm-4.5、glm-4-flash 等），默认 glm-4.6
 * @param options.temperature 温度 0-2，默认 0.7
 */
export async function chatCompletion(
  messages: ChatMessage[],
  options: { temperature?: number; model?: string } = {}
) {
  const zai = await getZAI()
  const model = options.model || FALLBACK_MODEL
  const completion = await zai.chat.completions.create({
    model,
    messages,
    temperature: options.temperature ?? 0.7,
  })
  return completion.choices[0]?.message?.content ?? ''
}

export async function webSearch(query: string, num = 10) {
  const zai = await getZAI()
  const results = await zai.functions.invoke('web_search', { query, num })
  return results as Array<{
    url: string
    name: string
    snippet: string
    host_name: string
    rank: number
    date: string
    favicon: string
  }>
}
