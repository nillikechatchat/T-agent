// ====================================================
// 工作流创建 / 更新输入校验
//
// 消费方：POST /api/workflows、PATCH /api/workflows/[id]
// 目标：严格校验节点与边结构、数量上限与坐标/配置格式，
//       避免脏数据和畸形输入引发 500 或事务中断。
// ====================================================

const MAX_NAME_LENGTH = 120
const MAX_DESCRIPTION_LENGTH = 2000
const MAX_NODES = 100
const MAX_EDGES = 300
const MAX_ID_LENGTH = 200
const MAX_LABEL_LENGTH = 200
const MAX_CONFIG_LENGTH = 16_000
const MAX_COORDINATE = 100_000

export interface WorkflowNodeInput {
  id: string
  agentId: string
  agentName: string
  agentType: string
  x: number
  y: number
  config: string
}

export interface WorkflowEdgeInput {
  fromNodeId: string
  toNodeId: string
}

export interface WorkflowInput {
  name?: string
  description?: string
  nodes?: WorkflowNodeInput[]
  edges?: WorkflowEdgeInput[]
}

export type WorkflowValidationResult = { ok: true; value: WorkflowInput } | { ok: false; error: string }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function checkId(value: unknown, field: string): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== 'string' || !value.trim() || value.length > MAX_ID_LENGTH) {
    return { ok: false, error: `${field} 必填且不超过 200 字符` }
  }
  return { ok: true, value }
}

function checkCoordinate(value: unknown, field: string): { ok: true; value: number } | { ok: false; error: string } {
  if (value === undefined || value === null) return { ok: true, value: 0 }
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > MAX_COORDINATE) {
    return { ok: false, error: `${field} 必须是有效坐标` }
  }
  return { ok: true, value }
}

function parseNodes(value: unknown): { ok: true; value: WorkflowNodeInput[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) return { ok: false, error: 'nodes 必须是数组' }
  if (value.length > MAX_NODES) return { ok: false, error: `节点数量不能超过 ${MAX_NODES}` }
  const seen = new Set<string>()
  const nodes: WorkflowNodeInput[] = []
  for (const raw of value) {
    if (!isPlainObject(raw)) return { ok: false, error: '节点格式错误' }
    const id = checkId(raw.id, '节点 id')
    if (!id.ok) return id
    if (seen.has(id.value)) return { ok: false, error: '节点 id 重复' }
    seen.add(id.value)
    const agentId = checkId(raw.agentId, '节点 agentId')
    if (!agentId.ok) return agentId
    const agentName = raw.agentName
    const agentType = raw.agentType
    if (typeof agentName !== 'string' || agentName.length > MAX_LABEL_LENGTH ||
        typeof agentType !== 'string' || agentType.length > MAX_LABEL_LENGTH) {
      return { ok: false, error: '节点 agentName / agentType 不合法' }
    }
    const x = checkCoordinate(raw.x, '节点 x')
    if (!x.ok) return x
    const y = checkCoordinate(raw.y, '节点 y')
    if (!y.ok) return y
    let config = '{}'
    if (raw.config !== undefined && raw.config !== null) {
      if (typeof raw.config !== 'string' && !isPlainObject(raw.config)) {
        return { ok: false, error: '节点 config 格式错误' }
      }
      config = typeof raw.config === 'string' ? raw.config : JSON.stringify(raw.config)
      if (config.length > MAX_CONFIG_LENGTH) return { ok: false, error: '节点 config 过长' }
      try {
        if (!isPlainObject(JSON.parse(config))) return { ok: false, error: '节点 config 必须是 JSON 对象' }
      } catch {
        return { ok: false, error: '节点 config 不是合法 JSON' }
      }
    }
    nodes.push({
      id: id.value, agentId: agentId.value, agentName, agentType,
      x: x.value, y: y.value, config,
    })
  }
  return { ok: true, value: nodes }
}

function parseEdges(value: unknown, nodeIds: Set<string>): { ok: true; value: WorkflowEdgeInput[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) return { ok: false, error: 'edges 必须是数组' }
  if (value.length > MAX_EDGES) return { ok: false, error: `边数量不能超过 ${MAX_EDGES}` }
  const edges: WorkflowEdgeInput[] = []
  for (const raw of value) {
    if (!isPlainObject(raw)) return { ok: false, error: '边格式错误' }
    const fromNodeId = checkId(raw.fromNodeId, '边 fromNodeId')
    if (!fromNodeId.ok) return fromNodeId
    const toNodeId = checkId(raw.toNodeId, '边 toNodeId')
    if (!toNodeId.ok) return toNodeId
    if (nodeIds.size > 0 && (!nodeIds.has(fromNodeId.value) || !nodeIds.has(toNodeId.value))) {
      return { ok: false, error: '边引用了不存在的节点' }
    }
    edges.push({ fromNodeId: fromNodeId.value, toNodeId: toNodeId.value })
  }
  return { ok: true, value: edges }
}

export function validateWorkflowInput(
  input: unknown,
  options: { partial?: boolean } = {},
): WorkflowValidationResult {
  if (!isPlainObject(input)) return { ok: false, error: '请求体必须是 JSON 对象' }
  const partial = options.partial === true
  const allowed = new Set(['name', 'description', 'nodes', 'edges'])
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) return { ok: false, error: `不支持的字段: ${key}` }
  }

  const value: WorkflowInput = {}
  if (input.name !== undefined) {
    if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > MAX_NAME_LENGTH) {
      return { ok: false, error: 'name 必填且不超过 120 字符' }
    }
    value.name = input.name.trim()
  } else if (!partial) {
    value.name = '未命名工作流'
  }
  if (input.description !== undefined) {
    if (typeof input.description !== 'string' || input.description.length > MAX_DESCRIPTION_LENGTH) {
      return { ok: false, error: 'description 过长' }
    }
    value.description = input.description
  }

  let nodeIds = new Set<string>()
  if (input.nodes !== undefined || !partial) {
    const nodes = parseNodes(input.nodes ?? [])
    if (!nodes.ok) return nodes
    value.nodes = nodes.value
    nodeIds = new Set(nodes.value.map((node) => node.id))
  }
  if (input.edges !== undefined || !partial) {
    const edges = parseEdges(input.edges ?? [], nodeIds)
    if (!edges.ok) return edges
    value.edges = edges.value
  }
  return { ok: true, value }
}
