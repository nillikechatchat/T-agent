import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { fetchAihotItems } from '@/lib/llm'
import { requireSession } from '@/lib/session-guard'
import { TIMEOUT } from '@/lib/constants'
import { readJsonBody } from '@/lib/json-body'
import { enforceUsageQuota } from '@/lib/quota-response'
import { parseChatToolInput } from '@/lib/chat-tool-input'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// 对话工具调用：联网检索 + 快捷指令处理
export async function POST(req: NextRequest) {
  try {
    const session = await requireSession(req)
    if (!session.ok) return session.response

    const parsed = await readJsonBody<unknown>(req)
    if (!parsed.ok) return parsed.response
    const input = parseChatToolInput(parsed.body)
    if (!input.ok) return NextResponse.json({ error: input.error }, { status: 400 })
    const { action, command: cmd, text, agentId } = input.value
    const quotaGate = await enforceUsageQuota(session)
    if (!quotaGate.ok) return quotaGate.response

    // 快捷指令列表
    if (action === 'quick_commands') {
      return NextResponse.json({
        commands: [
          { id: 'summarize', label: '/总结', desc: '总结当前对话', icon: 'FileText' },
          { id: 'translate', label: '/翻译', desc: '翻译选中文本', icon: 'Languages' },
          { id: 'code', label: '/代码', desc: '生成代码', icon: 'Code2' },
          { id: 'search', label: '/搜索', desc: '联网搜索最新信息', icon: 'Search' },
          { id: 'analyze', label: '/分析', desc: '分析数据或文本', icon: 'BarChart3' },
          { id: 'brainstorm', label: '/头脑风暴', desc: '创意发散', icon: 'Sparkles' },
          { id: 'dream', label: '/做梦', desc: '触发智能体做梦整理记忆', icon: 'Moon' },
          { id: 'workflow', label: '/工作流', desc: '运行关联的工作流', icon: 'Workflow' },
        ],
      })
    }

    // 执行快捷指令
    if (action === 'execute_command') {
      const commandHandlers: Record<string, { systemPrompt: string; label: string }> = {
        summarize: { systemPrompt: '请总结以下对话内容的要点，用 Markdown 列表格式输出。', label: '总结' },
        translate: { systemPrompt: '请将以下文本翻译成英文，保持原意和专业术语。', label: '翻译' },
        code: { systemPrompt: '请根据以下需求生成代码，使用 TypeScript，附带注释。', label: '代码生成' },
        search: { systemPrompt: '', label: '联网搜索' },
        analyze: { systemPrompt: '请分析以下内容，给出结构化的洞察和建议。', label: '分析' },
        brainstorm: { systemPrompt: '请围绕以下主题进行头脑风暴，给出至少 5 个创意方向。', label: '头脑风暴' },
      }

      const handler = cmd ? commandHandlers[cmd] : undefined
      if (!handler) {
        return NextResponse.json({ error: '未知指令' }, { status: 400 })
      }

      // 对于搜索指令，先执行联网检索
      if (cmd === 'search') {
        const items = await fetchAihotItems({ q: text, take: 8 })
        const searchContext = items.map((item, i) =>
          `[${i + 1}] ${item.title}\n来源: ${item.source}\n摘要: ${item.snippet}\n链接: ${item.url}`
        ).join('\n\n')
        return NextResponse.json({
          systemPrompt: `以下是关于「${text}」的最新搜索结果，请基于这些信息回答用户的问题：\n\n${searchContext}`,
          label: handler.label,
          searchResults: items.length,
        })
      }

      if (cmd === 'dream' && agentId && session.role === 'admin') {
        return NextResponse.json({
          systemPrompt: '',
          label: '触发做梦',
          triggerDream: true,
          agentId,
        })
      }

      return NextResponse.json({
        systemPrompt: `${handler.systemPrompt}\n\n用户输入：${text}`,
        label: handler.label,
      })
    }

    return NextResponse.json({ error: '未知 action' }, { status: 400 })
  } catch (e) {
    logger.error('工具调用失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '工具调用失败' }, { status: 500 })
  }
}
