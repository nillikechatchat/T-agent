// ====================================================
// Agent Card 生成与解析
// ====================================================

import type { AgentCard } from './types'
import { APP_VERSION } from '@/lib/constants'

export function generateAgentCard(params: {
  baseUrl: string
  agentId: string
  name?: string
  description?: string
  skills?: AgentCard['skills']
}): AgentCard {
  return {
    name: params.name || 't-agent',
    description: params.description || `T-agent 智能体实例 (ID: ${params.agentId})`,
    url: `${params.baseUrl}/api/a2a/agent.json?agentId=${params.agentId}`,
    version: APP_VERSION,
    provider: {
      organization: 'MonkeyCode AI',
      url: 'https://github.com/monkeycode-ai',
    },
    capabilities: {
      streaming: true,
      pushNotifications: false,
      stateTransitionHistory: true,
    },
    skills: params.skills || [
      {
        id: 'code-generation',
        name: 'Code Generation',
        description: '根据需求生成生产级代码',
        tags: ['code', 'generation', 'typescript', 'python', 'nextjs'],
        examples: ['创建一个 REST API 端点', '重构这个模块', '修复这个 bug'],
      },
      {
        id: 'code-review',
        name: 'Code Review',
        description: '审查代码并提供改进建议',
        tags: ['code', 'review', 'quality'],
        examples: ['审查这个 PR', '检查代码安全性'],
      },
      {
        id: 'data-analysis',
        name: 'Data Analysis',
        description: '分析数据并生成报告',
        tags: ['data', 'analysis', 'report'],
      },
      {
        id: 'documentation',
        name: 'Documentation',
        description: '生成和更新项目文档',
        tags: ['docs', 'documentation', 'markdown'],
      },
    ],
    defaultInputModes: ['text', 'text/plain'],
    defaultOutputModes: ['text', 'text/plain', 'text/markdown'],
  }
}

export function validateAgentCard(card: unknown): card is AgentCard {
  if (!card || typeof card !== 'object') return false
  const c = card as Record<string, unknown>
  return (
    typeof c.name === 'string' &&
    typeof c.url === 'string' &&
    typeof c.version === 'string' &&
    Array.isArray(c.skills) &&
    Array.isArray(c.defaultInputModes) &&
    Array.isArray(c.defaultOutputModes)
  )
}

export function parseAgentCard(raw: Record<string, unknown>): AgentCard | null {
  if (!validateAgentCard(raw)) return null
  return raw as AgentCard
}
