import { db } from '@/lib/db'
import { createNamedLogger } from '@/lib/logger'
import type { TaskType, ModelRouteData } from '@/lib/protocol-stack/types'
import { getProviderModels } from '@/lib/protocol-stack/provider-registry'

const logger = createNamedLogger('route-engine')

export async function addRoute(data: ModelRouteData) {
  return db.modelRoute.create({
    data: {
      name: data.name,
      taskType: data.taskType,
      providerId: data.providerId,
      modelName: data.modelName,
      priority: data.priority,
      maxTokens: data.maxTokens,
      temperature: data.temperature,
    },
  })
}

export async function updateRoute(id: string, data: Partial<ModelRouteData>) {
  return db.modelRoute.update({
    where: { id },
    data: {
      ...(data.name !== undefined && { name: data.name }),
      ...(data.taskType !== undefined && { taskType: data.taskType }),
      ...(data.providerId !== undefined && { providerId: data.providerId }),
      ...(data.modelName !== undefined && { modelName: data.modelName }),
      ...(data.priority !== undefined && { priority: data.priority }),
      ...(data.maxTokens !== undefined && { maxTokens: data.maxTokens }),
      ...(data.temperature !== undefined && { temperature: data.temperature }),
    },
  })
}

export async function deleteRoute(id: string) {
  return db.modelRoute.delete({ where: { id } })
}

export async function listRoutes(taskType?: TaskType) {
  return db.modelRoute.findMany({
    where: { enabled: true, ...(taskType ? { taskType } : {}) },
    orderBy: { priority: 'desc' },
  })
}

export async function resolveRoute(taskType: TaskType = 'general'): Promise<{ providerId: string; modelName: string; maxTokens: number; temperature: number } | null> {
  // Find the highest priority route for this task type
  const route = await db.modelRoute.findFirst({
    where: { taskType, enabled: true },
    orderBy: { priority: 'desc' },
  })
  if (route) {
    return {
      providerId: route.providerId,
      modelName: route.modelName,
      maxTokens: route.maxTokens,
      temperature: route.temperature,
    }
  }
  // Fallback: try 'general' task type
  if (taskType !== 'general') {
    const fallback = await db.modelRoute.findFirst({
      where: { taskType: 'general', enabled: true },
      orderBy: { priority: 'desc' },
    })
    if (fallback) {
      return {
        providerId: fallback.providerId,
        modelName: fallback.modelName,
        maxTokens: fallback.maxTokens,
        temperature: fallback.temperature,
      }
    }
  }
  return null
}

export async function getRouteConfig(taskType: TaskType = 'general') {
  const route = await resolveRoute(taskType)
  if (!route) return null
  const provider = await db.modelProvider.findFirst({ where: { id: route.providerId, status: 'active' } })
  if (!provider) return null
  return {
    providerId: route.providerId,
    providerName: provider.name,
    providerType: provider.type,
    baseUrl: provider.baseUrl,
    apiKey: provider.apiKeyEnc,
    modelName: route.modelName,
    maxTokens: route.maxTokens,
    temperature: route.temperature,
  }
}
