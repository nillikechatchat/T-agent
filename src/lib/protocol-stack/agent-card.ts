import { db } from '@/lib/db'
import { createNamedLogger } from '@/lib/logger'
import type { AgentCardData } from '@/lib/protocol-stack/types'

const logger = createNamedLogger('agent-card')

export async function publishAgentCard(agentId: string, data: AgentCardData) {
  return db.agentCard.upsert({
    where: { agentId },
    create: {
      agentId,
      name: data.name,
      description: data.description,
      version: data.version,
      url: data.url,
      skills: JSON.stringify(data.skills),
      capabilities: JSON.stringify(data.capabilities),
      authType: data.authType,
      authConfig: JSON.stringify(data.authConfig),
      status: 'active',
    },
    update: {
      name: data.name,
      description: data.description,
      version: data.version,
      url: data.url,
      skills: JSON.stringify(data.skills),
      capabilities: JSON.stringify(data.capabilities),
      authType: data.authType,
      authConfig: JSON.stringify(data.authConfig),
      status: 'active',
    },
  })
}

export async function getAgentCard(agentId: string): Promise<AgentCardData | null> {
  const card = await db.agentCard.findFirst({ where: { agentId, status: 'active' } })
  if (!card) return null
  return {
    name: card.name,
    description: card.description,
    version: card.version,
    url: card.url,
    skills: JSON.parse(card.skills || '[]'),
    capabilities: JSON.parse(card.capabilities || '[]'),
    authType: card.authType as 'none' | 'api_key' | 'oauth2',
    authConfig: JSON.parse(card.authConfig || '{}'),
  }
}

export async function getAgentCardByWellKnown(agentId: string) {
  const agent = await db.agent.findFirst({ where: { id: agentId, status: 'active' } })
  if (!agent) return null
  const card = await getAgentCard(agentId)
  if (!card) {
    // Auto-generate card from agent metadata
    return {
      name: agent.name,
      description: agent.description,
      version: '1.0.0',
      url: '',
      skills: [],
      capabilities: agent.capabilities ? agent.capabilities.split(',') : [],
      authType: 'none' as const,
      authConfig: {},
    }
  }
  return card
}

export async function listAgentCards() {
  return db.agentCard.findMany({
    where: { status: 'active' },
    include: { agent: { select: { name: true, description: true } } },
    orderBy: { publishedAt: 'desc' },
  })
}

export async function unpublishAgentCard(agentId: string) {
  return db.agentCard.updateMany({
    where: { agentId },
    data: { status: 'inactive' },
  })
}
