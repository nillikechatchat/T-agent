export const WORKFLOW_MAX_NODES = 30
export const WORKFLOW_MAX_EDGES = 100
export const WORKFLOW_MAX_INPUT_LENGTH = 20_000
export const WORKFLOW_MAX_NAME_LENGTH = 120
export const WORKFLOW_MAX_NODE_INPUT_LENGTH = 32_000

export interface RunNode {
  id: string
  agentId: string
  agentName: string
  agentType: string
  config: { temperature: number; maxTokens: number }
}

export interface RunEdge {
  from: string
  to: string
}

export interface WorkflowRunInput {
  nodes: RunNode[]
  edges: RunEdge[]
  input: string
  workflowName: string
  workflowId?: string
}

function isBoundedString(value: unknown, max: number, allowEmpty = false): value is string {
  return typeof value === 'string' && (allowEmpty || value.trim().length > 0) && value.length <= max
}

export function parseWorkflowRunBody(body: Record<string, unknown>):
  | { ok: true; value: WorkflowRunInput }
  | { ok: false; error: string } {
  const { nodes = [], edges = [], input = '', workflowName = '未命名工作流', workflowId } = body
  if (!Array.isArray(nodes) || !Array.isArray(edges) || !nodes.length) {
    return { ok: false, error: '工作流节点与边格式错误' }
  }
  if (nodes.length > WORKFLOW_MAX_NODES || edges.length > WORKFLOW_MAX_EDGES) {
    return { ok: false, error: `单次执行最多支持 ${WORKFLOW_MAX_NODES} 个节点与 ${WORKFLOW_MAX_EDGES} 条边` }
  }
  if (!isBoundedString(input, WORKFLOW_MAX_INPUT_LENGTH, true) ||
      !isBoundedString(workflowName, WORKFLOW_MAX_NAME_LENGTH)) {
    return { ok: false, error: '输入或工作流名称不合法' }
  }
  if (workflowId !== undefined && !isBoundedString(workflowId, 128)) {
    return { ok: false, error: 'workflowId 不合法' }
  }
  for (const node of nodes) {
    if (!node || typeof node !== 'object') return { ok: false, error: '工作流节点与边字段不合法' }
    if (!isBoundedString(node.id, 128) || !isBoundedString(node.agentId, 128) ||
        !isBoundedString(node.agentName, 128) || !isBoundedString(node.agentType, 64)) {
      return { ok: false, error: '工作流节点与边字段不合法' }
    }
    const config = node.config
    if (config !== undefined) {
      if (!config || typeof config !== 'object') return { ok: false, error: '工作流节点配置不合法' }
      const { temperature, maxTokens } = config as Record<string, unknown>
      if (temperature !== undefined && (typeof temperature !== 'number' || !Number.isFinite(temperature) || temperature < 0 || temperature > 2)) {
        return { ok: false, error: '节点 temperature 必须在 0-2 之间' }
      }
      if (maxTokens !== undefined && (typeof maxTokens !== 'number' || !Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 8192)) {
        return { ok: false, error: '节点 maxTokens 必须在 1-8192 之间' }
      }
    }
  }
  for (const edge of edges) {
    if (!edge || typeof edge !== 'object' ||
        !isBoundedString(edge.from, 128) || !isBoundedString(edge.to, 128)) {
      return { ok: false, error: '工作流节点与边字段不合法' }
    }
  }
  return {
    ok: true,
    value: {
      nodes: nodes as RunNode[],
      edges: edges as RunEdge[],
      input: input as string,
      workflowName: workflowName as string,
      ...(workflowId !== undefined ? { workflowId: workflowId as string } : {}),
    },
  }
}

export function truncateWorkflowNodeInput(value: string): string {
  return value.slice(0, WORKFLOW_MAX_NODE_INPUT_LENGTH)
}
