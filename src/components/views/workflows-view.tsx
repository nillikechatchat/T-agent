'use client'

// 多智能体工作流编排视图
// 三栏布局：左侧智能体托盘 + 预设 / 中间可视化画布 / 右侧节点属性 + 运行日志
// 可视化编排：拖拽节点、SVG 连线，并通过后端真实执行、检查点续跑

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { AnimatePresence, motion } from 'framer-motion'
import { api } from '@/lib/api'
import { useCurrentUserRole } from '@/lib/use-current-user-role'
import { cn } from '@/lib/utils'
import { getAgentTypeInfo, type AgentType } from '@/lib/agents'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Bot,
  Search,
  Code2,
  BarChart3,
  Sparkles,
  Network,
  Play,
  Trash2,
  LayoutGrid,
  Terminal,
  Loader2,
  Workflow,
  Zap,
  FileText,
  FlaskConical,
  PenTool,
  GitBranch,
  Info,
  Target,
  CircleDot,
  ArrowRight,
  Save,
  FolderOpen,
  RefreshCw,
  Download,
  History,
  Clock,
  CheckCircle2,
  Check,
  XCircle,
  ChevronDown,
} from 'lucide-react'
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RTooltip,
} from 'recharts'

// ====================================================
// 类型定义
// ====================================================
interface Agent {
  id: string
  name: string
  description: string
  type: string
  status: string
  temperature: number
}

interface WorkflowNode {
  id: string
  agentId: string
  agentName: string
  agentType: AgentType
  x: number
  y: number
  config: { temperature: number; maxTokens: number }
}

interface WorkflowEdge {
  id: string
  from: string // 源节点 id
  to: string // 目标节点 id
}

interface LogEntry {
  id: string
  time: string
  text: string
  level: 'info' | 'success' | 'step'
}

// 工作流执行历史
interface WorkflowRunBrief {
  id: string
  workflowId: string | null
  workflowName: string
  input: string
  finalOutput: string
  success: boolean
  totalSteps: number
  successSteps: number
  failedSteps: number
  totalTokens: number
  totalDuration: number
  nodeCount: number
  edgeCount: number
  createdAt: string
  status?: string
  resumable?: boolean
}

interface WorkflowRunStep {
  nodeId: string
  agentName: string
  agentType: string
  input: string
  output: string
  status: 'success' | 'failed' | 'skipped'
  duration: number
  tokens: number
  error?: string
}

interface WorkflowRunDetail extends WorkflowRunBrief {
  steps: WorkflowRunStep[]
}

// ====================================================
// 后端 API 类型定义
// ====================================================
interface WorkflowListItem {
  id: string
  name: string
  description: string | null
  nodeCount: number
  edgeCount: number
  createdAt: string
  updatedAt: string
}

interface ApiWorkflowNode {
  id: string
  workflowId: string
  agentId: string
  agentName: string
  agentType: string
  x: number
  y: number
  config: string // JSON string
}

interface ApiWorkflowEdge {
  id: string
  workflowId: string
  fromNodeId: string
  toNodeId: string
}

interface ApiWorkflow {
  id: string
  name: string
  description: string | null
  nodes: ApiWorkflowNode[]
  edges: ApiWorkflowEdge[]
  createdAt: string
  updatedAt: string
}

// ====================================================
// 常量
// ====================================================
const NODE_W = 208
const NODE_H = 96

const TYPE_ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Bot,
  Search,
  Code2,
  BarChart3,
  Sparkles,
  Network,
}

// ====================================================
// 预设工作流
// ====================================================
interface PresetNode {
  type: AgentType
}
interface PresetEdge {
  from: number
  to: number
}
interface Preset {
  id: string
  name: string
  description: string
  icon: React.ComponentType<{ className?: string }>
  accent: string
  nodes: PresetNode[]
  edges: PresetEdge[]
}

const PRESETS: Preset[] = [
  {
    id: 'preset-research',
    name: '研究分析报告链',
    description: '调研 → 数据分析 → 报告生成',
    icon: FileText,
    accent: 'from-emerald-500 to-teal-600',
    nodes: [
      { type: 'researcher' },
      { type: 'analyst' },
      { type: 'assistant' },
    ],
    edges: [
      { from: 0, to: 1 },
      { from: 1, to: 2 },
    ],
  },
  {
    id: 'preset-coding',
    name: '编码工作流',
    description: '需求分析 → 编码实现 → 代码审查',
    icon: GitBranch,
    accent: 'from-cyan-500 to-teal-500',
    nodes: [
      { type: 'analyst' },
      { type: 'coder' },
      { type: 'coder' },
    ],
    edges: [
      { from: 0, to: 1 },
      { from: 1, to: 2 },
    ],
  },
  {
    id: 'preset-creative',
    name: '创意文案流',
    description: '市场调研 → 创意构思 → 文案撰写',
    icon: PenTool,
    accent: 'from-pink-500 to-rose-500',
    nodes: [
      { type: 'researcher' },
      { type: 'creative' },
      { type: 'creative' },
    ],
    edges: [
      { from: 0, to: 1 },
      { from: 1, to: 2 },
    ],
  },
  {
    id: 'preset-collab',
    name: '协调分发协作',
    description: '协调器并行调度编码与分析，汇总到助手',
    icon: Workflow,
    accent: 'from-teal-500 to-emerald-500',
    nodes: [
      { type: 'coordinator' },
      { type: 'coder' },
      { type: 'analyst' },
      { type: 'assistant' },
    ],
    edges: [
      { from: 0, to: 1 },
      { from: 0, to: 2 },
      { from: 1, to: 3 },
      { from: 2, to: 3 },
    ],
  },
]

// ====================================================
// 工具函数
// ====================================================
function uid(prefix = 'n') {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`
}

function nowTime() {
  return new Date().toLocaleTimeString('zh-CN', { hour12: false })
}

// 拓扑排序（Kahn 算法），用于运行顺序与自动布局
function topoSort(nodes: WorkflowNode[], edges: WorkflowEdge[]): WorkflowNode[] {
  const inDeg = new Map<string, number>()
  nodes.forEach((n) => inDeg.set(n.id, 0))
  edges.forEach((e) => {
    if (inDeg.has(e.to)) inDeg.set(e.to, (inDeg.get(e.to) ?? 0) + 1)
  })
  const adj = new Map<string, string[]>()
  edges.forEach((e) => {
    if (!adj.has(e.from)) adj.set(e.from, [])
    adj.get(e.from)!.push(e.to)
  })
  const queue = nodes.filter((n) => (inDeg.get(n.id) ?? 0) === 0)
  const result: WorkflowNode[] = []
  const seen = new Set<string>()
  while (queue.length) {
    const n = queue.shift()!
    if (seen.has(n.id)) continue
    seen.add(n.id)
    result.push(n)
    ;(adj.get(n.id) ?? []).forEach((to) => {
      inDeg.set(to, (inDeg.get(to) ?? 0) - 1)
      if ((inDeg.get(to) ?? 0) <= 0) {
        const t = nodes.find((x) => x.id === to)
        if (t && !seen.has(to)) queue.push(t)
      }
    })
  }
  // 环中剩余节点附加到末尾
  nodes.forEach((n) => {
    if (!seen.has(n.id)) result.push(n)
  })
  return result
}

// 自动布局：按拓扑层级从左到右排列，每层垂直居中
function computeAutoLayout(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): WorkflowNode[] {
  if (nodes.length === 0) return nodes
  const order = topoSort(nodes, edges)
  const level = new Map<string, number>()
  order.forEach((n) => level.set(n.id, 0))
  order.forEach((n) => {
    edges
      .filter((e) => e.from === n.id)
      .forEach((e) => {
        const cur = level.get(e.to) ?? 0
        const nl = (level.get(n.id) ?? 0) + 1
        if (nl > cur) level.set(e.to, nl)
      })
  })
  // 按层分组
  const layers = new Map<number, WorkflowNode[]>()
  order.forEach((n) => {
    const l = level.get(n.id) ?? 0
    if (!layers.has(l)) layers.set(l, [])
    layers.get(l)!.push(n)
  })
  const layerList = Array.from(layers.entries()).sort((a, b) => a[0] - b[0])
  const maxCount = Math.max(...layerList.map(([, ns]) => ns.length), 1)
  const colW = 260
  const rowH = 140
  const startX = 80
  const startY = 80
  return nodes.map((n) => {
    const l = level.get(n.id) ?? 0
    const col = layers.get(l) ?? []
    const idx = col.findIndex((x) => x.id === n.id)
    const colH = maxCount * rowH
    const colItemCount = col.length
    const colStartY = startY + (colH - colItemCount * rowH) / 2
    return {
      ...n,
      x: startX + l * colW,
      y: colStartY + Math.max(0, idx) * rowH,
    }
  })
}

// 序列化前端节点为 API 格式（config 转 JSON string）
function serializeNodes(nodes: WorkflowNode[]) {
  return nodes.map((n) => ({
    id: n.id,
    agentId: n.agentId,
    agentName: n.agentName,
    agentType: n.agentType,
    x: n.x,
    y: n.y,
    config: JSON.stringify(n.config),
  }))
}

// 序列化前端连线为 API 格式（from/to → fromNodeId/toNodeId）
function serializeEdges(edges: WorkflowEdge[]) {
  return edges.map((e) => ({ fromNodeId: e.from, toNodeId: e.to }))
}

// 解析 config JSON string，失败时回退到默认值
function parseConfig(s: string): { temperature: number; maxTokens: number } {
  try {
    const parsed = JSON.parse(s || '{}')
    return {
      temperature:
        typeof parsed.temperature === 'number' ? parsed.temperature : 0.7,
      maxTokens:
        typeof parsed.maxTokens === 'number' ? parsed.maxTokens : 2048,
    }
  } catch {
    return { temperature: 0.7, maxTokens: 2048 }
  }
}

// 节点 ID 同时作为画布与持久化边表的稳定引用。
function deserializeWorkflow(wf: ApiWorkflow) {
  const frontNodes: WorkflowNode[] = wf.nodes.map((n) => {
    return {
      id: n.id,
      agentId: n.agentId,
      agentName: n.agentName,
      agentType: n.agentType as AgentType,
      x: n.x,
      y: n.y,
      config: parseConfig(n.config),
    }
  })
  const frontEdges: WorkflowEdge[] = wf.edges
    .map((e) => ({
      id: e.id,
      from: e.fromNodeId,
      to: e.toNodeId,
    }))
    .filter((e) => e.from && e.to)
  return { nodes: frontNodes, edges: frontEdges }
}

// 计算当前工作流状态的签名（用于脏检查）
function computeSig(
  name: string,
  nodes: WorkflowNode[],
  edges: WorkflowEdge[]
): string {
  const nodesSig = nodes
    .map(
      (n) =>
        `${n.agentId}:${n.x}:${n.y}:${n.config.temperature}:${n.config.maxTokens}`
    )
    .join(',')
  const edgesSig = edges.map((e) => `${e.from}>${e.to}`).join(',')
  return `${name}|${nodesSig}|${edgesSig}`
}

// 相对时间格式化
function formatRelativeTime(input: string | null | undefined): string {
  if (!input) return '未知时间'
  const d = new Date(input)
  if (isNaN(d.getTime())) return '未知时间'
  const diff = Date.now() - d.getTime()
  const sec = Math.floor(diff / 1000)
  if (sec < 60) return '刚刚'
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min} 分钟前`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr} 小时前`
  const day = Math.floor(hr / 24)
  if (day < 30) return `${day} 天前`
  const month = Math.floor(day / 30)
  if (month < 12) return `${month} 个月前`
  return `${Math.floor(month / 12)} 年前`
}

// 计算贝塞尔曲线 path 与中点（用于删除按钮定位）
function edgePath(from: WorkflowNode, to: WorkflowNode) {
  const x1 = from.x + NODE_W
  const y1 = from.y + NODE_H / 2
  const x2 = to.x
  const y2 = to.y + NODE_H / 2
  const dx = Math.max(40, Math.abs(x2 - x1) / 2)
  const cx1 = x1 + dx
  const cy1 = y1
  const cx2 = x2 - dx
  const cy2 = y2
  return {
    d: `M ${x1},${y1} C ${cx1},${cy1} ${cx2},${cy2} ${x2},${y2}`,
    mid: {
      x: 0.125 * x1 + 0.375 * cx1 + 0.375 * cx2 + 0.125 * x2,
      y: 0.125 * y1 + 0.375 * cy1 + 0.375 * cy2 + 0.125 * y2,
    },
  }
}

// ====================================================
// 主组件
// ====================================================
export function WorkflowsView() {
  const isAdmin = useCurrentUserRole() === 'admin'
  const [agents, setAgents] = useState<Agent[]>([])
  const [loadingAgents, setLoadingAgents] = useState(true)

  const [nodes, setNodes] = useState<WorkflowNode[]>([])
  const [edges, setEdges] = useState<WorkflowEdge[]>([])
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [workflowName, setWorkflowName] = useState('未命名工作流')

  // 后端持久化相关状态
  const [currentWorkflowId, setCurrentWorkflowId] = useState<string | null>(
    null
  )
  const [savedWorkflows, setSavedWorkflows] = useState<WorkflowListItem[]>([])
  const [listDialogOpen, setListDialogOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loadingList, setLoadingList] = useState(false)
  const [savedSig, setSavedSig] = useState<string>('')

  // 连线模式：点击输出端口后记录源节点 id
  const [connectingFrom, setConnectingFrom] = useState<string | null>(null)

  // 运行状态
  const [running, setRunning] = useState(false)
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null)
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [runInputOpen, setRunInputOpen] = useState(false)
  const [runInput, setRunInput] = useState('')
  const [nodeOutputs, setNodeOutputs] = useState<Record<string, string>>({})
  const [runResult, setRunResult] = useState<{
    finalOutput: string
    summary: { totalSteps: number; successSteps: number; failedSteps: number; totalTokens: number; totalDuration: number }
  } | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyRuns, setHistoryRuns] = useState<WorkflowRunBrief[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [runDetail, setRunDetail] = useState<WorkflowRunDetail | null>(null)
  const [resumingRunId, setResumingRunId] = useState<string | null>(null)
  const [historySearch, setHistorySearch] = useState('')
  const [historyFilter, setHistoryFilter] = useState<'all' | 'success' | 'failed'>('all')
  const [historyRange, setHistoryRange] = useState<'all' | 'today' | '7d' | '30d'>('all')

  // 节点拖拽状态
  const [dragState, setDragState] = useState<{
    nodeId: string
    startX: number
    startY: number
    origX: number
    origY: number
    moved: boolean
  } | null>(null)

  const canvasRef = useRef<HTMLDivElement>(null)
  const logEndRef = useRef<HTMLDivElement>(null)

  // ---------- 加载智能体列表 + 预加载工作流列表 ----------
  useEffect(() => {
    api<{ agents: Agent[] }>('/api/agents')
      .then((res) => setAgents(res.agents))
      .catch((e) =>
        toast.error('加载智能体失败', { description: (e as Error).message })
      )
      .finally(() => setLoadingAgents(false))
    // 静默预加载已保存的工作流列表（不自动打开 Dialog）
    api<{ workflows: WorkflowListItem[] }>('/api/workflows')
      .then((res) => setSavedWorkflows(res.workflows))
      .catch(() => {
        /* 静默失败，不阻塞主视图 */
      })
  }, [])

  // ---------- 脏检查：当前状态与已保存签名不一致即视为有未保存修改 ----------
  const currentSig = computeSig(workflowName, nodes, edges)
  const isDirty =
    currentWorkflowId !== null && savedSig !== '' && savedSig !== currentSig

  // ---------- 拉取工作流列表 ----------
  const refreshList = async () => {
    setLoadingList(true)
    try {
      const res = await api<{ workflows: WorkflowListItem[] }>(
        '/api/workflows'
      )
      setSavedWorkflows(res.workflows)
    } catch (e) {
      toast.error('加载列表失败', { description: (e as Error).message })
    } finally {
      setLoadingList(false)
    }
  }

  // ---------- 打开列表 Dialog ----------
  const handleOpenList = () => {
    setListDialogOpen(true)
    refreshList()
  }

  // ---------- 保存工作流（新建用 POST，已有用 PATCH） ----------
  const saveWorkflow = async () => {
    if (nodes.length === 0) {
      toast.error('画布为空，无法保存')
      return
    }
    setSaving(true)
    try {
      const payload = {
        name: workflowName || '未命名工作流',
        description: '',
        nodes: serializeNodes(nodes),
        edges: serializeEdges(edges),
      }
      if (currentWorkflowId) {
        await api(`/api/workflows/${currentWorkflowId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
        toast.success('工作流已更新')
      } else {
        const res = await api<{ workflow: ApiWorkflow }>('/api/workflows', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        setCurrentWorkflowId(res.workflow.id)
        toast.success('工作流已保存')
      }
      // 更新已保存签名（与当前状态一致）以清除 dirty 标记
      setSavedSig(currentSig)
      // 静默刷新列表以反映最新数据
      refreshList()
    } catch (e) {
      toast.error('保存失败', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  // ---------- 加载指定工作流到画布 ----------
  const loadWorkflow = async (id: string) => {
    try {
      const res = await api<{ workflow: ApiWorkflow }>(`/api/workflows/${id}`)
      const { nodes: fn, edges: fe } = deserializeWorkflow(res.workflow)
      setNodes(fn)
      setEdges(fe)
      setWorkflowName(res.workflow.name)
      setCurrentWorkflowId(res.workflow.id)
      setSelectedNodeId(null)
      setConnectingFrom(null)
      setLogs([])
      // 计算加载后的签名以与 computeSig 输出保持一致
      setSavedSig(computeSig(res.workflow.name, fn, fe))
      setListDialogOpen(false)
      toast.success(`已加载工作流：${res.workflow.name}`)
    } catch (e) {
      toast.error('加载工作流失败', { description: (e as Error).message })
    }
  }

  // ---------- 删除指定工作流 ----------
  const deleteWorkflow = async (id: string) => {
    try {
      await api(`/api/workflows/${id}`, { method: 'DELETE' })
      setSavedWorkflows((prev) => prev.filter((w) => w.id !== id))
      // 若删除的是当前编辑的工作流，重置为新建状态
      if (currentWorkflowId === id) {
        setCurrentWorkflowId(null)
        setSavedSig('')
      }
      toast.success('已删除工作流')
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    }
  }

  // ---------- 日志自动滚动到底 ----------
  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [logs])

  // ---------- 节点拖拽：window 监听 ----------
  useEffect(() => {
    if (!dragState) return
    const onMove = (e: MouseEvent) => {
      const dx = e.clientX - dragState.startX
      const dy = e.clientY - dragState.startY
      if (!dragState.moved && Math.abs(dx) + Math.abs(dy) < 3) return
      setNodes((prev) =>
        prev.map((n) =>
          n.id === dragState.nodeId
            ? { ...n, x: dragState.origX + dx, y: dragState.origY + dy }
            : n
        )
      )
      if (!dragState.moved) setDragState({ ...dragState, moved: true })
    }
    const onUp = () => setDragState(null)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [dragState])

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId]
  )

  // ====================================================
  // 操作方法
  // ====================================================
  const addNodeFromAgent = (agent: Agent, x: number, y: number) => {
    const info = getAgentTypeInfo(agent.type)
    const node: WorkflowNode = {
      id: uid(),
      agentId: agent.id,
      agentName: agent.name,
      agentType: info.type,
      x,
      y,
      config: { temperature: agent.temperature ?? 0.7, maxTokens: 2048 },
    }
    setNodes((prev) => [...prev, node])
    setSelectedNodeId(node.id)
    toast.success(`已添加节点：${agent.name}`)
  }

  const deleteNode = (id: string) => {
    const node = nodes.find((n) => n.id === id)
    setNodes((prev) => prev.filter((n) => n.id !== id))
    setEdges((prev) => prev.filter((e) => e.from !== id && e.to !== id))
    setSelectedNodeId(null)
    if (node) toast.success(`已删除节点：${node.agentName}`)
  }

  // ---------- ESC 取消连线 / Delete 删除节点 ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const isInput =
        target && ['INPUT', 'TEXTAREA'].includes(target.tagName ?? '')
      if (e.key === 'Escape') {
        if (connectingFrom) setConnectingFrom(null)
        else if (selectedNodeId) setSelectedNodeId(null)
      }
      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        selectedNodeId &&
        !isInput
      ) {
        e.preventDefault()
        deleteNode(selectedNodeId)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [connectingFrom, selectedNodeId, nodes])


  const deleteEdge = (id: string) => {
    setEdges((prev) => prev.filter((e) => e.id !== id))
    toast.success('已删除连线')
  }

  const updateNodeConfig = (
    id: string,
    patch: Partial<WorkflowNode['config']>
  ) => {
    setNodes((prev) =>
      prev.map((n) =>
        n.id === id ? { ...n, config: { ...n.config, ...patch } } : n
      )
    )
  }

  // 点击端口：输出端口进入连线模式；输入端口完成连线
  const handlePortClick = (nodeId: string, kind: 'out' | 'in') => {
    if (kind === 'out') {
      setConnectingFrom(nodeId)
      setSelectedNodeId(nodeId)
      return
    }
    // 输入端口
    if (!connectingFrom) return
    if (connectingFrom === nodeId) {
      setConnectingFrom(null)
      return
    }
    const exists = edges.some((e) => e.from === connectingFrom && e.to === nodeId)
    if (exists) {
      toast.error('该连线已存在')
      setConnectingFrom(null)
      return
    }
    setEdges((prev) => [
      ...prev,
      { id: uid('e'), from: connectingFrom, to: nodeId },
    ])
    toast.success('已创建连线')
    setConnectingFrom(null)
  }

  // 节点 mousedown：开始拖拽 + 选中
  const onNodeMouseDown = (e: React.MouseEvent, node: WorkflowNode) => {
    e.stopPropagation()
    setSelectedNodeId(node.id)
    setDragState({
      nodeId: node.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: node.x,
      origY: node.y,
      moved: false,
    })
  }

  // 画布 mousedown：取消选中 / 取消连线
  const onCanvasMouseDown = () => {
    if (connectingFrom) setConnectingFrom(null)
    setSelectedNodeId(null)
  }

  // 画布 onDrop：从左侧托盘拖入智能体
  const onCanvasDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const agentId = e.dataTransfer.getData('agentId')
    if (!agentId) return
    const agent = agents.find((a) => a.id === agentId)
    if (!agent) return
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect) return
    const scrollLeft = canvasRef.current?.scrollLeft ?? 0
    const scrollTop = canvasRef.current?.scrollTop ?? 0
    const x = e.clientX - rect.left + scrollLeft - NODE_W / 2
    const y = e.clientY - rect.top + scrollTop - NODE_H / 2
    addNodeFromAgent(agent, Math.max(20, x), Math.max(20, y))
  }

  // 加载预设工作流
  const loadPreset = (preset: Preset) => {
    if (agents.length === 0) {
      toast.error('智能体列表尚未加载完成')
      return
    }
    const usedAgentIds = new Set<string>()
    const newNodes: WorkflowNode[] = []
    preset.nodes.forEach((pn) => {
      const candidates = agents.filter(
        (a) => a.type === pn.type && !usedAgentIds.has(a.id)
      )
      const fallback = agents.filter((a) => !usedAgentIds.has(a.id))
      const chosen = candidates[0] ?? fallback[0]
      if (!chosen) return
      usedAgentIds.add(chosen.id)
      const info = getAgentTypeInfo(chosen.type)
      newNodes.push({
        id: uid(),
        agentId: chosen.id,
        agentName: chosen.name,
        agentType: info.type,
        x: 80,
        y: 120,
        config: { temperature: chosen.temperature ?? 0.7, maxTokens: 2048 },
      })
    })
    const idByIndex = newNodes.map((n) => n.id)
    const newEdges: WorkflowEdge[] = preset.edges
      .filter((e) => e.from < idByIndex.length && e.to < idByIndex.length)
      .map((e) => ({
        id: uid('e'),
        from: idByIndex[e.from],
        to: idByIndex[e.to],
      }))
    const laid = computeAutoLayout(newNodes, newEdges)
    setNodes(laid)
    setEdges(newEdges)
    setSelectedNodeId(null)
    setConnectingFrom(null)
    setWorkflowName(preset.name)
    // 预设视为新建工作流，重置持久化状态
    setCurrentWorkflowId(null)
    setSavedSig('')
    toast.success(`已加载预设：${preset.name}`)
  }

  // 清空画布
  const clearAll = () => {
    if (nodes.length === 0) return
    setNodes([])
    setEdges([])
    setSelectedNodeId(null)
    setConnectingFrom(null)
    setLogs([])
    // 清空视为新建工作流，重置持久化状态
    setCurrentWorkflowId(null)
    setSavedSig('')
    toast.success('已清空画布')
  }

  // 自动布局
  const autoLayout = () => {
    if (nodes.length === 0) return
    setNodes((prev) => computeAutoLayout(prev, edges))
    toast.success('已自动布局')
  }

  // 运行工作流（真实 LLM 链式执行）
  const runWorkflow = async () => {
    if (nodes.length === 0) {
      toast.error('画布为空，请先添加节点')
      return
    }
    if (edges.length === 0 && nodes.length > 1) {
      toast.error('节点之间未连线，请先连接节点')
      return
    }
    // 打开输入对话框
    setRunInputOpen(true)
  }

  // 真实执行：调用后端 /api/workflows/run
  const executeWorkflow = async (input: string) => {
    setRunInputOpen(false)
    setRunning(true)
    setLogs([])
    setNodeOutputs({})
    setRunResult(null)

    const order = topoSort(nodes, edges)
    const newLogs: LogEntry[] = []
    const pushLog = (text: string, level: LogEntry['level'] = 'info') => {
      newLogs.push({ id: uid('l'), time: nowTime(), text, level })
      setLogs([...newLogs])
    }

    pushLog(`▶ 工作流「${workflowName}」开始执行，共 ${order.length} 个节点`, 'info')
    pushLog(`输入: ${input.slice(0, 80)}${input.length > 80 ? '…' : ''}`, 'step')

    try {
      const res = await api<{
        success: boolean
        steps: Array<{
          nodeId: string
          agentName: string
          agentType: string
          input: string
          output: string
          status: 'success' | 'failed' | 'skipped'
          duration: number
          tokens: number
          error?: string
        }>
        finalOutput: string
        summary: { totalSteps: number; successSteps: number; failedSteps: number; totalTokens: number; totalDuration: number }
      }>('/api/workflows/run', {
        method: 'POST',
        body: JSON.stringify({
          nodes: nodes.map((n) => ({
            id: n.id,
            agentId: n.agentId,
            agentName: n.agentName,
            agentType: n.agentType,
            config: n.config,
          })),
          edges: edges.map((e) => ({ from: e.from, to: e.to })),
          input,
          workflowName,
          workflowId: currentWorkflowId,
        }),
      })

      // 按步骤高亮节点并写日志
      for (let i = 0; i < res.steps.length; i++) {
        const step = res.steps[i]
        setActiveNodeId(step.nodeId)
        const info = getAgentTypeInfo(step.agentType)
        if (step.status === 'success') {
          pushLog(`[${i + 1}/${res.steps.length}] ${step.agentName}（${info.label}）执行完成 · ${step.duration}ms · ${step.tokens} tokens`, 'success')
          setNodeOutputs((prev) => ({ ...prev, [step.nodeId]: step.output }))
        } else if (step.status === 'failed') {
          pushLog(`[${i + 1}/${res.steps.length}] ${step.agentName}（${info.label}）执行失败: ${step.error}`, 'info')
        } else {
          pushLog(`[${i + 1}/${res.steps.length}] ${step.agentName} 跳过: ${step.error}`, 'info')
        }
      }

      setActiveNodeId(null)
      setRunResult({ finalOutput: res.finalOutput, summary: res.summary })

      if (res.success) {
        pushLog(`✓ 工作流执行完成 · ${res.summary.totalSteps} 步 · ${res.summary.totalTokens} tokens · ${res.summary.totalDuration}ms`, 'success')
        toast.success('工作流执行完成', {
          description: `${res.summary.totalSteps} 个节点 · ${res.summary.totalTokens} tokens`,
        })
      } else {
        pushLog(`⚠ 工作流执行结束（部分失败）· 成功 ${res.summary.successSteps}/${res.summary.totalSteps}`, 'info')
        toast.warning('工作流部分执行失败', {
          description: `成功 ${res.summary.successSteps}/${res.summary.totalSteps} 步`,
        })
      }
    } catch (e) {
      pushLog(`✗ 工作流执行出错: ${(e as Error).message}`, 'info')
      toast.error('工作流执行失败', { description: (e as Error).message })
    } finally {
      setRunning(false)
    }
  }

  // 加载执行历史（带搜索 + 筛选 + 时间范围）
  const loadHistory = useCallback(async (search: string, filter: 'all' | 'success' | 'failed', range: 'all' | 'today' | '7d' | '30d') => {
    setHistoryLoading(true)
    try {
      const params = new URLSearchParams({ limit: '30' })
      if (search.trim()) params.set('q', search.trim())
      if (filter === 'success') params.set('success', 'true')
      if (filter === 'failed') params.set('success', 'false')
      if (range !== 'all') params.set('range', range)
      const res = await api<{ runs: WorkflowRunBrief[] }>(`/api/workflows/runs?${params.toString()}`)
      setHistoryRuns(res.runs)
    } catch (e) {
      toast.error('加载执行历史失败', { description: (e as Error).message })
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  // 打开执行历史
  const handleOpenHistory = async () => {
    setHistoryOpen(true)
    setHistorySearch('')
    setHistoryFilter('all')
    setHistoryRange('all')
    await loadHistory('', 'all', 'all')
  }

  // 搜索/筛选/时间范围防抖
  useEffect(() => {
    if (!historyOpen) return
    const t = setTimeout(() => loadHistory(historySearch, historyFilter, historyRange), 300)
    return () => clearTimeout(t)
  }, [historySearch, historyFilter, historyRange, historyOpen, loadHistory])

  // 查看执行详情
  const handleViewRunDetail = async (runId: string) => {
    try {
      const res = await api<{ run: WorkflowRunDetail }>(`/api/workflows/runs/${runId}`)
      setRunDetail(res.run)
    } catch (e) {
      toast.error('加载执行详情失败', { description: (e as Error).message })
    }
  }

  const handleResumeRun = async (runId: string) => {
    setResumingRunId(runId)
    try {
      const result = await api<{ runId?: string; status: string }>(
        `/api/workflows/runs/${runId}/resume`,
        { method: 'POST' },
      )
      toast.success('工作流已恢复执行', { description: `状态：${result.status}` })
      await handleViewRunDetail(runId)
      await loadHistory(historySearch, historyFilter, historyRange)
    } catch (e) {
      toast.error('恢复工作流失败', { description: (e as Error).message })
    } finally {
      setResumingRunId(null)
    }
  }

  // 删除执行记录
  const handleDeleteRun = async (runId: string) => {
    try {
      await api(`/api/workflows/runs/${runId}`, { method: 'DELETE' })
      setHistoryRuns((prev) => prev.filter((r) => r.id !== runId))
      setSelectedRunIds((prev) => { const n = new Set(prev); n.delete(runId); return n })
      toast.success('执行记录已删除')
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    }
  }

  // 批量选择
  const [selectedRunIds, setSelectedRunIds] = useState<Set<string>>(new Set())
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false)

  const toggleRunSelect = (id: string) => {
    setSelectedRunIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleSelectAllRuns = () => {
    if (selectedRunIds.size === historyRuns.length) {
      setSelectedRunIds(new Set())
    } else {
      setSelectedRunIds(new Set(historyRuns.map((r) => r.id)))
    }
  }

  const handleBatchDelete = async () => {
    setBatchDeleteOpen(false)
    try {
      const res = await api<{ deleted: number }>('/api/workflows/runs', {
        method: 'DELETE',
        body: JSON.stringify({ ids: Array.from(selectedRunIds) }),
      })
      toast.success(`已删除 ${res.deleted} 条记录`)
      setHistoryRuns((prev) => prev.filter((r) => !selectedRunIds.has(r.id)))
      setSelectedRunIds(new Set())
    } catch (e) {
      toast.error('批量删除失败', { description: (e as Error).message })
    }
  }

  // 导出执行历史为 JSON
  const handleExportJSON = () => {
    const exportData = historyRuns.map((r) => ({
      workflowName: r.workflowName,
      success: r.success,
      totalSteps: r.totalSteps,
      successSteps: r.successSteps,
      failedSteps: r.failedSteps,
      totalTokens: r.totalTokens,
      totalDuration: r.totalDuration,
      nodeCount: r.nodeCount,
      edgeCount: r.edgeCount,
      input: r.input,
      finalOutput: r.finalOutput,
      createdAt: r.createdAt,
    }))
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `workflow-runs-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    toast.success(`已导出 ${exportData.length} 条记录`)
  }

  // 导出执行历史为 CSV
  const handleExportCSV = () => {
    const headers = ['工作流名称', '状态', '成功步数', '总步数', 'Token', '耗时(ms)', '节点数', '输入', '时间']
    const rows = historyRuns.map((r) => [
      r.workflowName,
      r.success ? '成功' : '失败',
      r.successSteps,
      r.totalSteps,
      r.totalTokens,
      r.totalDuration,
      r.nodeCount,
      `"${r.input.replace(/"/g, '""').slice(0, 200)}"`,
      new Date(r.createdAt).toLocaleString('zh-CN'),
    ])
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `workflow-runs-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    toast.success(`已导出 ${rows.length} 条记录`)
  }

  // 导出下拉
  const [exportOpen, setExportOpen] = useState(false)

  // 画布内容尺寸（动态扩展以支持滚动）
  const contentW = Math.max(2400, ...nodes.map((n) => n.x + NODE_W + 120))
  const contentH = Math.max(1600, ...nodes.map((n) => n.y + NODE_H + 120))

  // ====================================================
  // 渲染
  // ====================================================
  return (
    <div className="h-full flex flex-col bg-background">
      {/* 顶部工具栏 */}
      <div className="shrink-0 border-b border-border bg-card/50 backdrop-blur px-3 sm:px-4 py-2.5 flex items-center gap-2 sm:gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shrink-0">
            <Workflow className="h-4 w-4" />
          </div>
          <Input
            value={workflowName}
            onChange={(e) => setWorkflowName(e.target.value)}
            className="h-8 w-40 sm:w-56 font-medium border-transparent hover:border-border focus-visible:border-border bg-transparent"
          />
          {isDirty && (
            <span
              className="text-emerald-500 text-base font-bold leading-none select-none"
              title="有未保存的修改"
            >
              *
            </span>
          )}
        </div>

        <Separator orientation="vertical" className="h-6 hidden sm:block" />

        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="outline" className="font-mono">
            <Bot className="h-3 w-3 mr-1" />
            {nodes.length} 节点
          </Badge>
          <Badge variant="outline" className="font-mono">
            <GitBranch className="h-3 w-3 mr-1" />
            {edges.length} 连线
          </Badge>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleOpenList}
            disabled={running}
          >
            <FolderOpen className="h-3.5 w-3.5 mr-1.5" />
            <span className="hidden sm:inline">打开</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleOpenHistory}
            disabled={running}
            className="border-violet-500/30 text-violet-600 dark:text-violet-400 hover:bg-violet-500/10"
          >
            <History className="h-3.5 w-3.5 mr-1.5" />
            <span className="hidden sm:inline">历史</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={saveWorkflow}
            disabled={nodes.length === 0 || saving || running}
            className="border-emerald-500/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5 mr-1.5" />
            )}
            <span className="hidden sm:inline">
              {saving ? '保存中…' : '保存'}
            </span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={autoLayout}
            disabled={nodes.length === 0 || running}
          >
            <LayoutGrid className="h-3.5 w-3.5 mr-1.5" />
            <span className="hidden sm:inline">自动布局</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={clearAll}
            disabled={nodes.length === 0 || running}
          >
            <Trash2 className="h-3.5 w-3.5 mr-1.5" />
            <span className="hidden sm:inline">清空</span>
          </Button>
          <Button
            size="sm"
            onClick={runWorkflow}
            disabled={nodes.length === 0 || running}
            className="bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
          >
            {running ? (
              <>
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                运行中…
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 mr-1.5" />
                运行
              </>
            )}
          </Button>
        </div>
      </div>

      {/* 主体三栏 */}
      <div className="flex-1 flex min-h-0">
        {/* 左侧面板：智能体托盘 + 预设 */}
        <aside className="hidden lg:flex w-64 shrink-0 border-r border-border bg-card/30 flex-col overflow-hidden">
          <LeftPanelContent
            agents={agents}
            loading={loadingAgents}
            onPickPreset={loadPreset}
          />
        </aside>

        {/* 中间画布 */}
        <div
          ref={canvasRef}
          onMouseDown={onCanvasMouseDown}
          onDragOver={(e) => e.preventDefault()}
          onDrop={onCanvasDrop}
          className="relative flex-1 overflow-auto bg-grid scrollbar-thin"
          style={{ cursor: connectingFrom ? 'crosshair' : 'default' }}
        >
          <div
            className="relative"
            style={{ width: contentW, height: contentH }}
          >
            {/* 连线模式提示条 */}
            {connectingFrom && (
              <div className="sticky top-3 z-20 mx-auto w-fit px-3 py-1.5 rounded-full bg-emerald-500 text-white text-xs font-medium shadow-lg flex items-center gap-2 pointer-events-none">
                <span className="h-1.5 w-1.5 rounded-full bg-white pulse-ring" />
                连线模式：点击目标节点左侧端口完成连接，按 ESC 取消
              </div>
            )}

            {/* SVG 连线层 */}
            <svg
              className="absolute inset-0 pointer-events-none"
              width={contentW}
              height={contentH}
            >
              <defs>
                <marker
                  id="arrow-emerald"
                  markerWidth="10"
                  markerHeight="10"
                  refX="8"
                  refY="3"
                  orient="auto"
                  markerUnits="strokeWidth"
                >
                  <path d="M0,0 L8,3 L0,6 Z" fill="oklch(0.7 0.15 162)" />
                </marker>
              </defs>
              {edges.map((e) => {
                const from = nodes.find((n) => n.id === e.from)
                const to = nodes.find((n) => n.id === e.to)
                if (!from || !to) return null
                const { d, mid } = edgePath(from, to)
                return (
                  <g key={e.id} className="pointer-events-auto">
                    {/* 透明宽路径：扩大点击命中区 */}
                    <path
                      d={d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={14}
                      className="cursor-pointer"
                      onClick={() => deleteEdge(e.id)}
                    />
                    {/* 可见路径 */}
                    <path
                      d={d}
                      fill="none"
                      stroke="oklch(0.7 0.15 162 / 0.55)"
                      strokeWidth={2}
                      markerEnd="url(#arrow-emerald)"
                    />
                    {/* 中点删除按钮 */}
                    <g
                      className="cursor-pointer"
                      onClick={() => deleteEdge(e.id)}
                    >
                      <circle
                        cx={mid.x}
                        cy={mid.y}
                        r={9}
                        fill="var(--background)"
                        stroke="oklch(0.7 0.15 162 / 0.6)"
                        strokeWidth={1}
                      />
                      <path
                        d={`M ${mid.x - 3},${mid.y - 3} L ${mid.x + 3},${mid.y + 3} M ${mid.x + 3},${mid.y - 3} L ${mid.x - 3},${mid.y + 3}`}
                        stroke="oklch(0.7 0.15 162)"
                        strokeWidth={1.5}
                        strokeLinecap="round"
                      />
                    </g>
                  </g>
                )
              })}
            </svg>

            {/* 节点层 */}
            <AnimatePresence>
              {nodes.map((node) => {
                const info = getAgentTypeInfo(node.agentType)
                const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
                const selected = selectedNodeId === node.id
                const active = activeNodeId === node.id
                const isConnSource = connectingFrom === node.id
                return (
                  <motion.div
                    key={node.id}
                    initial={{ opacity: 0, scale: 0.92 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.92 }}
                    transition={{ duration: 0.18 }}
                    style={{ left: node.x, top: node.y, width: NODE_W }}
                    className="absolute group"
                    onMouseDown={(e) => onNodeMouseDown(e, node)}
                    onClick={(e) => {
                      e.stopPropagation()
                      setSelectedNodeId(node.id)
                    }}
                  >
                    <div
                      className={cn(
                        'relative rounded-xl border bg-card/95 backdrop-blur shadow-md transition-colors',
                        selected
                          ? 'border-emerald-500'
                          : 'border-border group-hover:border-emerald-500/40',
                        active && 'border-emerald-500 shadow-lg shadow-emerald-500/20'
                      )}
                      style={{ height: NODE_H } as React.CSSProperties}
                    >
                      {/* 顶部渐变条 */}
                      <div
                        className={cn(
                          'absolute inset-x-0 top-0 h-1 rounded-t-xl bg-gradient-to-r',
                          info.gradient
                        )}
                      />
                      {/* 运行中脉动光环 */}
                      {active && (
                        <div className="absolute -inset-0.5 rounded-xl ring-2 ring-emerald-500/50 pulse-ring pointer-events-none" />
                      )}

                      {/* 内容 */}
                      <div className="h-full px-3 pt-3 pb-2 flex flex-col gap-1.5">
                        <div className="flex items-center gap-2">
                          <div
                            className={cn(
                              'flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-sm shrink-0',
                              info.gradient
                            )}
                          >
                            <Icon className="h-4 w-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold truncate">
                              {node.agentName}
                            </div>
                            <Badge
                              variant="outline"
                              className="h-4 text-[10px] px-1.5 font-normal mt-0.5"
                            >
                              {info.label}
                            </Badge>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                          <span className="inline-flex items-center gap-0.5">
                            <Zap className="h-3 w-3" />
                            T={node.config.temperature.toFixed(2)}
                          </span>
                          <span className="inline-flex items-center gap-0.5">
                            <Terminal className="h-3 w-3" />
                            {node.config.maxTokens} tok
                          </span>
                          {active && (
                            <span className="ml-auto inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400 font-medium">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              执行中
                            </span>
                          )}
                        </div>
                      </div>

                      {/* 输入端口（左侧） */}
                      <button
                        type="button"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation()
                          handlePortClick(node.id, 'in')
                        }}
                        title="输入端口"
                        className={cn(
                          'absolute -left-2 top-1/2 -translate-y-1/2 h-4 w-4 rounded-full border-2 bg-background transition-all',
                          connectingFrom && connectingFrom !== node.id
                            ? 'border-emerald-500 hover:bg-emerald-500 hover:scale-125 pulse-ring'
                            : 'border-muted-foreground/50 hover:border-emerald-500 hover:scale-125'
                        )}
                      />
                      {/* 输出端口（右侧） */}
                      <button
                        type="button"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation()
                          handlePortClick(node.id, 'out')
                        }}
                        title="输出端口"
                        className={cn(
                          'absolute -right-2 top-1/2 -translate-y-1/2 h-4 w-4 rounded-full border-2 bg-background transition-all',
                          isConnSource
                            ? 'border-emerald-500 bg-emerald-500 scale-125 pulse-ring'
                            : 'border-muted-foreground/50 hover:border-emerald-500 hover:scale-125'
                        )}
                      />
                    </div>
                  </motion.div>
                )
              })}
            </AnimatePresence>

            {/* 空状态 */}
            {nodes.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="text-center space-y-4 max-w-md px-6 pointer-events-auto">
                  <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500/15 to-teal-500/10 text-emerald-600 dark:text-emerald-400">
                    <Workflow className="h-8 w-8" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-lg font-semibold">
                      开始编排你的多智能体工作流
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      从左侧拖入智能体到画布，点击节点右侧端口再点击下一节点的左侧端口完成连线。
                      也可直接加载下方预设模板快速开始。
                    </p>
                    <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3 text-left max-w-md mx-auto">
                      <div className="flex items-center gap-1.5 mb-1.5">
                        <Info className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">使用步骤</span>
                      </div>
                      <ol className="space-y-1 text-[11px] text-muted-foreground list-decimal pl-4">
                        <li>从左侧<span className="text-foreground font-medium">智能体托盘</span>拖拽节点到画布</li>
                        <li>点击节点<span className="text-foreground font-medium">右侧输出端口</span>，再点击下一节点<span className="text-foreground font-medium">左侧输入端口</span>完成连线</li>
                        <li>点击节点选中后，在右侧面板调整<span className="text-foreground font-medium">温度、Token 上限</span>等参数</li>
                        <li>点击顶部<span className="text-foreground font-medium">「运行」</span>按钮，输入初始内容，工作流将按拓扑顺序<span className="text-emerald-600 dark:text-emerald-400 font-medium">真实调用 LLM</span>链式执行</li>
                        <li>运行结果在右侧<span className="text-foreground font-medium">运行日志</span>实时显示，点击<span className="text-foreground font-medium">「历史」</span>查看历次记录</li>
                      </ol>
                      <div className="mt-2 pt-2 border-t border-emerald-500/20 text-[10px] text-muted-foreground">
                        💡 也可直接加载下方预设模板（如「研究分析报告链」），一键体验完整工作流。
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 justify-center">
                    {PRESETS.slice(0, 3).map((p) => {
                      const PIcon = p.icon
                      return (
                        <Button
                          key={p.id}
                          variant="outline"
                          size="sm"
                          onClick={() => loadPreset(p)}
                          className="border-emerald-500/30 hover:bg-emerald-500/10"
                        >
                          <PIcon className="h-3.5 w-3.5 mr-1.5" />
                          {p.name}
                        </Button>
                      )
                    })}
                  </div>
                  <p className="text-[11px] text-muted-foreground lg:hidden">
                    移动端建议在桌面端体验完整编排功能（节点托盘与属性面板）。
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 右侧面板：属性 + 日志 */}
        <aside className="hidden lg:flex w-72 shrink-0 border-l border-border bg-card/30 flex-col overflow-hidden">
          <RightPanelContent
            selectedNode={selectedNode}
            nodes={nodes}
            edges={edges}
            logs={logs}
            running={running}
            onUpdateConfig={updateNodeConfig}
            onDeleteNode={deleteNode}
            logEndRef={logEndRef}
          />
        </aside>
      </div>

      {/* 已保存工作流列表 Dialog */}
      <Dialog open={listDialogOpen} onOpenChange={setListDialogOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>已保存的工作流</DialogTitle>
            <DialogDescription>
              选择一个工作流加载到画布，或删除不再需要的工作流。
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">
              共 {savedWorkflows.length} 个工作流
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={refreshList}
              disabled={loadingList}
            >
              <RefreshCw
                className={cn(
                  'h-3.5 w-3.5 mr-1.5',
                  loadingList && 'animate-spin'
                )}
              />
              刷新
            </Button>
          </div>

          {loadingList ? (
            <div className="space-y-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : savedWorkflows.length === 0 ? (
            <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
              暂无已保存的工作流，编排完成后点击顶部「保存」按钮即可创建。
            </div>
          ) : (
            <div className="max-h-96 overflow-y-auto scrollbar-thin space-y-2 pr-1">
              {savedWorkflows.map((wf) => (
                <div
                  key={wf.id}
                  className={cn(
                    'flex items-center gap-3 rounded-lg border border-border bg-card/40 p-3 transition-colors',
                    'hover:border-emerald-500/60 hover:bg-emerald-500/5',
                    wf.id === currentWorkflowId &&
                      'border-emerald-500/40 bg-emerald-500/5'
                  )}
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500/15 to-teal-500/10 text-emerald-600 dark:text-emerald-400">
                    <Workflow className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium truncate">
                        {wf.name}
                      </span>
                      {wf.id === currentWorkflowId && (
                        <Badge
                          variant="outline"
                          className="h-4 text-[9px] px-1 py-0 font-normal border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                        >
                          当前
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5">
                      <span className="inline-flex items-center gap-0.5">
                        <Bot className="h-3 w-3" />
                        {wf.nodeCount} 节点
                      </span>
                      <span className="inline-flex items-center gap-0.5">
                        <GitBranch className="h-3 w-3" />
                        {wf.edgeCount} 连线
                      </span>
                      <span>· {formatRelativeTime(wf.updatedAt)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => loadWorkflow(wf.id)}
                    >
                      <Download className="h-3.5 w-3.5 mr-1" />
                      加载
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => deleteWorkflow(wf.id)}
                      className="border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                      title="删除该工作流"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 执行历史 Dialog */}
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[80vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-400">
                <History className="h-3.5 w-3.5" />
              </div>
              执行历史
            </DialogTitle>
            <DialogDescription>
              查看工作流的历次执行记录，包含输入、输出、耗时与步骤详情。
            </DialogDescription>
            {historyRuns.length > 0 && (
              <div className="relative">
                <Button
                  variant="outline"
                  size="sm"
                  className="absolute -top-12 right-0 h-7 gap-1 text-[11px]"
                  onClick={() => setExportOpen((v) => !v)}
                >
                  <Download className="h-3 w-3" />
                  导出
                  <ChevronDown className="h-3 w-3" />
                </Button>
                {exportOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setExportOpen(false)} />
                    <div className="absolute -top-4 right-0 z-50 w-32 rounded-md border border-border bg-popover p-1 shadow-lg">
                      <button
                        type="button"
                        onClick={() => { handleExportJSON(); setExportOpen(false) }}
                        className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-muted"
                      >
                        <Download className="h-3 w-3 text-emerald-500" />
                        JSON 格式
                      </button>
                      <button
                        type="button"
                        onClick={() => { handleExportCSV(); setExportOpen(false) }}
                        className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-muted"
                      >
                        <Download className="h-3 w-3 text-cyan-500" />
                        CSV 格式
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </DialogHeader>
          {/* 搜索 + 筛选 */}
          <div className="flex items-center gap-2 px-1 pb-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="搜索工作流名、输入或输出…"
                className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-3 text-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
            <div className="flex items-center gap-1 rounded-md border border-border bg-muted/30 p-0.5">
              {(['all', 'success', 'failed'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setHistoryFilter(f)}
                  className={cn(
                    'rounded px-2 py-1 text-[10px] font-medium transition-colors',
                    historyFilter === f
                      ? f === 'success'
                        ? 'bg-emerald-500 text-white'
                        : f === 'failed'
                          ? 'bg-rose-500 text-white'
                          : 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {f === 'all' ? '全部' : f === 'success' ? '成功' : '失败'}
                </button>
              ))}
            </div>
          </div>
          {/* 时间范围筛选 */}
          <div className="flex items-center gap-2 px-1 pb-2">
            <span className="text-[10px] text-muted-foreground shrink-0">时间</span>
            <div className="flex items-center gap-1 rounded-md border border-border bg-muted/30 p-0.5">
              {([
                { key: 'all', label: '全部' },
                { key: 'today', label: '今天' },
                { key: '7d', label: '近7天' },
                { key: '30d', label: '近30天' },
              ] as const).map((r) => (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => setHistoryRange(r.key)}
                  className={cn(
                    'rounded px-2 py-1 text-[10px] font-medium transition-colors',
                    historyRange === r.key
                      ? 'bg-violet-500 text-white'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto scrollbar-thin pr-1">
            {historyLoading ? (
              <div className="space-y-2 py-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-16 animate-pulse rounded-lg bg-muted" />
                ))}
              </div>
            ) : historyRuns.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted empty-float">
                  <History className="h-6 w-6 text-muted-foreground" />
                </div>
                <div className="text-sm font-medium">暂无执行记录</div>
                <div className="text-xs text-muted-foreground">运行工作流后会自动记录历史</div>
              </div>
            ) : (
              <>
                {/* 批量操作栏 */}
                <div className="flex items-center justify-between gap-2 pb-2 mb-1 border-b border-border">
                  <button
                    type="button"
                    onClick={toggleSelectAllRuns}
                    className="flex items-center gap-1.5 text-[10px] text-muted-foreground hover:text-foreground"
                  >
                    <span className={cn(
                      'flex h-3.5 w-3.5 items-center justify-center rounded border',
                      selectedRunIds.size === historyRuns.length && historyRuns.length > 0
                        ? 'border-violet-500 bg-violet-500 text-white'
                        : 'border-border'
                    )}>
                      {selectedRunIds.size === historyRuns.length && historyRuns.length > 0 && <Check className="h-2.5 w-2.5" />}
                    </span>
                    {selectedRunIds.size === historyRuns.length ? '取消全选' : '全选'}
                  </button>
                  {isAdmin && selectedRunIds.size > 0 && (
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-violet-600 dark:text-violet-400">已选 {selectedRunIds.size} 项</span>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-6 gap-1 text-[10px] border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                        onClick={() => setBatchDeleteOpen(true)}
                      >
                        <Trash2 className="h-3 w-3" />
                        批量删除
                      </Button>
                    </div>
                  )}
                </div>
                {/* 趋势图表 */}
                {historyRuns.length >= 2 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pb-2">
                    <div className="rounded-lg border border-border bg-card/30 p-2">
                      <div className="text-[10px] font-semibold text-muted-foreground mb-1">耗时趋势 (ms)</div>
                      <ResponsiveContainer width="100%" height={80}>
                        <AreaChart data={[...historyRuns].reverse().map((r, i) => ({ idx: i + 1, duration: r.totalDuration, name: r.workflowName.slice(0, 8) }))}>
                          <defs>
                            <linearGradient id="durGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="var(--chart-3)" stopOpacity={0.7} />
                              <stop offset="95%" stopColor="var(--chart-3)" stopOpacity={0.1} />
                            </linearGradient>
                          </defs>
                          <XAxis dataKey="idx" tick={{ fontSize: 9 }} stroke="var(--muted-foreground)" />
                          <YAxis tick={{ fontSize: 9 }} stroke="var(--muted-foreground)" width={30} />
                          <RTooltip
                            content={({ active, payload }) => {
                              if (!active || !payload?.length) return null
                              const d = payload[0].payload as { duration: number; name: string }
                              return (
                                <div className="rounded border border-border bg-card px-2 py-1 text-[10px] shadow-lg">
                                  <div className="font-medium truncate">{d.name}</div>
                                  <div className="text-violet-600 dark:text-violet-400">{d.duration}ms</div>
                                </div>
                              )
                            }}
                          />
                          <Area type="monotone" dataKey="duration" stroke="var(--chart-3)" strokeWidth={1.5} fill="url(#durGrad)" />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="rounded-lg border border-border bg-card/30 p-2">
                      <div className="text-[10px] font-semibold text-muted-foreground mb-1">Token 消耗趋势</div>
                      <ResponsiveContainer width="100%" height={80}>
                        <BarChart data={[...historyRuns].reverse().map((r, i) => ({ idx: i + 1, tokens: r.totalTokens, name: r.workflowName.slice(0, 8), success: r.success }))}>
                          <XAxis dataKey="idx" tick={{ fontSize: 9 }} stroke="var(--muted-foreground)" />
                          <YAxis tick={{ fontSize: 9 }} stroke="var(--muted-foreground)" width={30} />
                          <RTooltip
                            content={({ active, payload }) => {
                              if (!active || !payload?.length) return null
                              const d = payload[0].payload as { tokens: number; name: string; success: boolean }
                              return (
                                <div className="rounded border border-border bg-card px-2 py-1 text-[10px] shadow-lg">
                                  <div className="font-medium truncate">{d.name}</div>
                                  <div className={d.success ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                                    {d.tokens} tokens
                                  </div>
                                </div>
                              )
                            }}
                          />
                          <Bar dataKey="tokens" radius={[2, 2, 0, 0]}>
                            {[...historyRuns].reverse().map((r, i) => (
                              <Cell key={i} fill={r.success ? 'var(--chart-1)' : 'var(--destructive)'} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
              <div className="space-y-2">
                {historyRuns.map((run) => (
                  <div
                    key={run.id}
                    className={cn(
                      'group rounded-lg border p-3 transition-all hover:shadow-sm',
                      selectedRunIds.has(run.id)
                        ? 'border-violet-500 ring-1 ring-violet-500/30 bg-violet-500/[0.03]'
                        : 'border-border bg-card/50 hover:border-violet-500/40'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => toggleRunSelect(run.id)}
                          className={cn(
                            'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-all',
                            selectedRunIds.has(run.id)
                              ? 'border-violet-500 bg-violet-500 text-white'
                              : 'border-border hover:border-violet-500/60'
                          )}
                          aria-label="选择"
                        >
                          {selectedRunIds.has(run.id) && <Check className="h-2.5 w-2.5" />}
                        </button>
                        {run.success ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                        ) : (
                          <XCircle className="h-4 w-4 shrink-0 text-rose-500" />
                        )}
                        <span className="text-sm font-medium truncate">{run.workflowName}</span>
                        <Badge variant="outline" className="h-4 text-[9px] px-1.5 font-mono shrink-0">
                          {run.successSteps}/{run.totalSteps}
                        </Badge>
                      </div>
                      <span className="text-[10px] text-muted-foreground shrink-0 flex items-center gap-1">
                        <Clock className="h-2.5 w-2.5" />
                        {new Date(run.createdAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    {run.input && (
                      <p className="mt-1 text-[11px] text-muted-foreground line-clamp-1">
                        输入：{run.input}
                      </p>
                    )}
                    <div className="mt-1.5 flex items-center gap-3 text-[10px] text-muted-foreground">
                      <span>{run.totalDuration}ms</span>
                      <span>·</span>
                      <span>{run.totalTokens} tokens</span>
                      <span>·</span>
                      <span>{run.nodeCount} 节点</span>
                    </div>
                    <div className="mt-2 flex items-center gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 text-[11px] text-violet-600 dark:text-violet-400 hover:bg-violet-500/10"
                        onClick={() => handleViewRunDetail(run.id)}
                      >
                        <Target className="h-3 w-3 mr-1" />
                        查看详情
                      </Button>
                      {run.resumable && run.status !== 'completed' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 text-[11px] text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
                          onClick={() => handleResumeRun(run.id)}
                          disabled={resumingRunId === run.id}
                        >
                          {resumingRunId === run.id
                            ? <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                            : <Play className="h-3 w-3 mr-1" />}
                          断点续跑
                        </Button>
                      )}
                      {isAdmin && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 text-[11px] text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                          onClick={() => handleDeleteRun(run.id)}
                        >
                          <Trash2 className="h-3 w-3 mr-1" />
                          删除
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* 批量删除确认 */}
      <AlertDialog open={batchDeleteOpen} onOpenChange={setBatchDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认批量删除 {selectedRunIds.size} 条执行记录？</AlertDialogTitle>
            <AlertDialogDescription>
              此操作将永久删除选中的 {selectedRunIds.size} 条工作流执行记录，包含输入、输出与步骤详情，且不可恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBatchDelete}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              确认删除 {selectedRunIds.size} 条
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 执行详情 Dialog */}
      {runDetail && (
        <Dialog open onOpenChange={() => setRunDetail(null)}>
          <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-hidden flex flex-col">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <div className={cn(
                  'flex h-7 w-7 items-center justify-center rounded-lg text-white',
                  runDetail.success ? 'bg-emerald-500' : 'bg-rose-500'
                )}>
                  {runDetail.success ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                </div>
                执行详情 · {runDetail.workflowName}
              </DialogTitle>
              <DialogDescription>
                {runDetail.successSteps}/{runDetail.totalSteps} 步成功 · {runDetail.totalTokens} tokens · {runDetail.totalDuration}ms
              </DialogDescription>
            </DialogHeader>
            {runDetail.resumable && runDetail.status !== 'completed' && (
              <div className="flex justify-end">
                <Button size="sm" className="h-8 gap-1.5" onClick={() => handleResumeRun(runDetail.id)} disabled={resumingRunId === runDetail.id}>
                  {resumingRunId === runDetail.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                  从检查点恢复
                </Button>
              </div>
            )}
            <div className="flex-1 overflow-y-auto scrollbar-thin space-y-3 pr-1">
              {/* 概览统计 */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-lg border border-border bg-muted/30 p-2.5 text-center">
                  <div className="text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{runDetail.successSteps}</div>
                  <div className="text-[10px] text-muted-foreground">成功</div>
                </div>
                <div className="rounded-lg border border-border bg-muted/30 p-2.5 text-center">
                  <div className="text-lg font-bold tabular-nums text-rose-600 dark:text-rose-400">{runDetail.failedSteps}</div>
                  <div className="text-[10px] text-muted-foreground">失败</div>
                </div>
                <div className="rounded-lg border border-border bg-muted/30 p-2.5 text-center">
                  <div className="text-lg font-bold tabular-nums">{runDetail.totalTokens}</div>
                  <div className="text-[10px] text-muted-foreground">tokens</div>
                </div>
                <div className="rounded-lg border border-border bg-muted/30 p-2.5 text-center">
                  <div className="text-lg font-bold tabular-nums">{runDetail.totalDuration}ms</div>
                  <div className="text-[10px] text-muted-foreground">耗时</div>
                </div>
              </div>

              {/* 输入 */}
              {runDetail.input && (
                <div className="rounded-lg border border-border bg-muted/30 p-3">
                  <div className="text-[11px] font-semibold text-muted-foreground mb-1">输入</div>
                  <pre className="text-xs whitespace-pre-wrap break-words font-mono leading-relaxed">{runDetail.input}</pre>
                </div>
              )}

              {/* 步骤时间线 */}
              <div className="rounded-lg border border-border p-3">
                <div className="text-[11px] font-semibold text-muted-foreground mb-2">执行步骤</div>
                <div className="space-y-2">
                  {runDetail.steps.map((step, i) => {
                    const info = getAgentTypeInfo(step.agentType)
                    return (
                      <div key={i} className="flex gap-2.5">
                        <div className={cn(
                          'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold',
                          step.status === 'success'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : step.status === 'failed'
                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                              : 'bg-muted text-muted-foreground'
                        )}>
                          {i + 1}
                        </div>
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium truncate">
                              {step.agentName}
                              <span className="text-muted-foreground ml-1">({info.label})</span>
                            </span>
                            <span className="text-[10px] text-muted-foreground shrink-0">
                              {step.duration}ms · {step.tokens} tok
                            </span>
                          </div>
                          {step.output && (
                            <pre className="text-[11px] whitespace-pre-wrap break-words font-mono leading-relaxed text-muted-foreground bg-muted/30 rounded p-2 max-h-32 overflow-y-auto scrollbar-thin">
                              {step.output.slice(0, 500)}
                              {step.output.length > 500 ? '…' : ''}
                            </pre>
                          )}
                          {step.error && (
                            <p className="text-[11px] text-rose-600 dark:text-rose-400">{step.error}</p>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* 最终输出 */}
              {runDetail.finalOutput && (
                <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3">
                  <div className="flex items-center gap-1.5 mb-1">
                    <Target className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-[11px] font-semibold">最终输出</span>
                  </div>
                  <pre className="text-xs whitespace-pre-wrap break-words font-mono leading-relaxed text-foreground/90 max-h-64 overflow-y-auto scrollbar-thin">
                    {runDetail.finalOutput}
                  </pre>
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* 运行输入对话框 */}
      <Dialog open={runInputOpen} onOpenChange={setRunInputOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
                <Play className="h-3.5 w-3.5" />
              </div>
              运行工作流
            </DialogTitle>
            <DialogDescription>
              输入初始内容，工作流将按拓扑顺序依次调用各智能体，节点间传递输出。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="rounded-lg border border-border bg-muted/30 p-2.5 text-[11px] text-muted-foreground">
              <div className="flex items-center gap-2 mb-1">
                <GitBranch className="h-3 w-3 text-emerald-500" />
                <span className="font-medium text-foreground">{workflowName}</span>
              </div>
              <div className="flex items-center gap-3">
                <span>{nodes.length} 节点</span>
                <span>{edges.length} 连线</span>
                <span className="text-emerald-600 dark:text-emerald-400">将真实调用 LLM</span>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="run-input">初始输入</Label>
              <textarea
                id="run-input"
                value={runInput}
                onChange={(e) => setRunInput(e.target.value)}
                placeholder="例如：请调研 2025 年多智能体系统的最新进展，并生成一份分析报告。"
                rows={5}
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 resize-none"
              />
              <p className="text-[10px] text-muted-foreground">
                起始节点将接收此输入；后续节点接收上游节点的输出。
              </p>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <Button
                variant="outline"
                size="sm"
                className="ml-auto"
                onClick={() => setRunInputOpen(false)}
              >
                取消
              </Button>
              <Button
                size="sm"
                onClick={() => executeWorkflow(runInput || '请开始处理。')}
                className="bg-gradient-to-br from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white"
              >
                <Play className="h-3.5 w-3.5 mr-1.5" />
                开始执行
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* 运行结果面板 */}
      {runResult && (
        <Dialog open onOpenChange={() => setRunResult(null)}>
          <DialogContent className="sm:max-w-2xl max-h-[80vh] overflow-hidden flex flex-col">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <FileText className="h-3.5 w-3.5" />
                </div>
                工作流执行结果
              </DialogTitle>
              <DialogDescription>
                {runResult.summary.successSteps}/{runResult.summary.totalSteps} 步成功 · {runResult.summary.totalTokens} tokens · {runResult.summary.totalDuration}ms
              </DialogDescription>
            </DialogHeader>
            <div className="flex-1 overflow-y-auto scrollbar-thin space-y-3 pr-1">
              <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3">
                <div className="flex items-center gap-1.5 mb-2">
                  <Target className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-xs font-semibold">最终输出</span>
                </div>
                <pre className="text-xs whitespace-pre-wrap break-words font-mono leading-relaxed text-foreground/90">
                  {runResult.finalOutput || '（无输出）'}
                </pre>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-lg border border-border bg-muted/30 p-2.5 text-center">
                  <div className="text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{runResult.summary.successSteps}</div>
                  <div className="text-[10px] text-muted-foreground">成功步数</div>
                </div>
                <div className="rounded-lg border border-border bg-muted/30 p-2.5 text-center">
                  <div className="text-lg font-bold tabular-nums text-rose-600 dark:text-rose-400">{runResult.summary.failedSteps}</div>
                  <div className="text-[10px] text-muted-foreground">失败步数</div>
                </div>
                <div className="rounded-lg border border-border bg-muted/30 p-2.5 text-center">
                  <div className="text-lg font-bold tabular-nums">{runResult.summary.totalTokens}</div>
                  <div className="text-[10px] text-muted-foreground">总 Token</div>
                </div>
                <div className="rounded-lg border border-border bg-muted/30 p-2.5 text-center">
                  <div className="text-lg font-bold tabular-nums">{runResult.summary.totalDuration}ms</div>
                  <div className="text-[10px] text-muted-foreground">总耗时</div>
                </div>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

// ====================================================
// 左侧面板内容
// ====================================================
function LeftPanelContent({
  agents,
  loading,
  onPickPreset,
}: {
  agents: Agent[]
  loading: boolean
  onPickPreset: (p: Preset) => void
}) {
  return (
    <div className="flex-1 overflow-y-auto scrollbar-thin">
      {/* 智能体托盘 */}
      <div className="p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            智能体托盘
          </h3>
        </div>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          拖拽下方智能体到画布即可创建节点。
        </p>

        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : agents.length === 0 ? (
          <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
            暂无智能体
          </div>
        ) : (
          <div className="space-y-2">
            {agents.map((agent) => {
              const info = getAgentTypeInfo(agent.type)
              const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
              return (
                <div
                  key={agent.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('agentId', agent.id)
                    e.dataTransfer.effectAllowed = 'copy'
                  }}
                  className="group flex items-center gap-2.5 rounded-lg border border-border bg-card/60 p-2.5 cursor-grab active:cursor-grabbing hover:border-emerald-500/40 hover:bg-accent/40 transition-all"
                >
                  <div
                    className={cn(
                      'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-sm',
                      info.gradient
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium truncate">
                      {agent.name}
                    </div>
                    <Badge
                      variant="outline"
                      className="h-3.5 text-[9px] px-1 font-normal mt-0.5"
                    >
                      {info.label}
                    </Badge>
                  </div>
                  <span className="text-[10px] text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity">
                    拖拽
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <Separator />

      {/* 预设工作流 */}
      <div className="p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            预设工作流
          </h3>
        </div>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          一键加载模板，自动布局节点与连线。
        </p>
        <div className="space-y-2">
          {PRESETS.map((preset) => {
            const PIcon = preset.icon
            return (
              <button
                key={preset.id}
                onClick={() => onPickPreset(preset)}
                className="group w-full text-left rounded-lg border border-border bg-card/60 p-2.5 hover:border-emerald-500/40 hover:bg-accent/40 transition-all"
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className={cn(
                      'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-sm',
                      preset.accent
                    )}
                  >
                    <PIcon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium truncate">
                      {preset.name}
                    </div>
                    <div className="text-[10px] text-muted-foreground truncate mt-0.5">
                      {preset.description}
                    </div>
                  </div>
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                </div>
                <div className="flex items-center gap-1 mt-2">
                  {preset.nodes.map((pn, i) => {
                    const info = getAgentTypeInfo(pn.type)
                    return (
                      <span
                        key={i}
                        className={cn(
                          'h-1.5 flex-1 rounded-full bg-gradient-to-r',
                          info.gradient
                        )}
                      />
                    )
                  })}
                </div>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// ====================================================
// 右侧面板内容
// ====================================================
function RightPanelContent({
  selectedNode,
  nodes,
  edges,
  logs,
  running,
  onUpdateConfig,
  onDeleteNode,
  logEndRef,
}: {
  selectedNode: WorkflowNode | null
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
  logs: LogEntry[]
  running: boolean
  onUpdateConfig: (id: string, patch: Partial<WorkflowNode['config']>) => void
  onDeleteNode: (id: string) => void
  logEndRef: React.RefObject<HTMLDivElement | null>
}) {
  return (
    <>
      {/* 上半：属性 / 工作流信息 */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 scrollbar-thin">
        {selectedNode ? (
          <NodePropertiesPanel
            node={selectedNode}
            onUpdateConfig={(patch) => onUpdateConfig(selectedNode.id, patch)}
            onDelete={() => onDeleteNode(selectedNode.id)}
          />
        ) : (
          <WorkflowInfoPanel nodes={nodes} edges={edges} />
        )}
      </div>

      <Separator />

      {/* 下半：运行日志 */}
      <div className="shrink-0 h-56 flex flex-col">
        <div className="px-4 py-2 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Terminal className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span className="text-xs font-semibold">运行日志</span>
          </div>
          <Badge variant="outline" className="text-[10px] font-mono">
            {logs.length}
          </Badge>
        </div>
        <div className="flex-1 overflow-y-auto px-4 pb-3 space-y-1 scrollbar-thin font-mono text-[11px]">
          {logs.length === 0 ? (
            <div className="h-full flex items-center justify-center text-center text-muted-foreground">
              <div className="space-y-1">
                <Terminal className="h-6 w-6 mx-auto opacity-40" />
                <p className="text-[11px]">
                  {running ? '正在执行…' : '点击顶部「运行」开始执行工作流'}
                </p>
              </div>
            </div>
          ) : (
            logs.map((log) => (
              <div
                key={log.id}
                className={cn(
                  'flex gap-2 leading-relaxed',
                  log.level === 'success' && 'text-emerald-600 dark:text-emerald-400',
                  log.level === 'step' && 'text-foreground',
                  log.level === 'info' && 'text-muted-foreground'
                )}
              >
                <span className="text-muted-foreground/60 shrink-0">
                  {log.time}
                </span>
                <span className="break-all">{log.text}</span>
              </div>
            ))
          )}
          <div ref={logEndRef} />
        </div>
      </div>
    </>
  )
}

// ====================================================
// 节点属性面板
// ====================================================
function NodePropertiesPanel({
  node,
  onUpdateConfig,
  onDelete,
}: {
  node: WorkflowNode
  onUpdateConfig: (patch: Partial<WorkflowNode['config']>) => void
  onDelete: () => void
}) {
  const info = getAgentTypeInfo(node.agentType)
  const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Target className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          节点属性
        </h3>
      </div>

      {/* 节点头部 */}
      <div className="rounded-lg border border-border bg-card/60 p-3 space-y-2">
        <div className="flex items-center gap-2.5">
          <div
            className={cn(
              'flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-sm',
              info.gradient
            )}
          >
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold truncate">{node.agentName}</div>
            <Badge variant="outline" className="text-[10px] font-normal mt-0.5">
              {info.label}
            </Badge>
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground font-mono pt-1">
          <CircleDot className="h-3 w-3" />
          {node.id}
        </div>
        <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground font-mono">
          <Info className="h-3 w-3" />
          坐标 ({Math.round(node.x)}, {Math.round(node.y)})
        </div>
      </div>

      {/* 温度 */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-xs">温度 (Temperature)</Label>
          <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
            {node.config.temperature.toFixed(2)}
          </span>
        </div>
        <Slider
          min={0}
          max={2}
          step={0.05}
          value={[node.config.temperature]}
          onValueChange={(v) => onUpdateConfig({ temperature: v[0] })}
        />
        <div className="flex justify-between text-[10px] text-muted-foreground">
          <span>精确</span>
          <span>平衡</span>
          <span>发散</span>
        </div>
      </div>

      {/* maxTokens */}
      <div className="space-y-2">
        <Label className="text-xs">最大 Token 数</Label>
        <Input
          type="number"
          min={256}
          max={32768}
          step={256}
          value={node.config.maxTokens}
          onChange={(e) => {
            const v = Number(e.target.value)
            if (!Number.isNaN(v)) onUpdateConfig({ maxTokens: v })
          }}
          className="h-8 font-mono text-xs"
        />
      </div>

      <Separator />

      {/* 删除 */}
      <Button
        variant="outline"
        size="sm"
        onClick={onDelete}
        className="w-full border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
      >
        <Trash2 className="h-3.5 w-3.5 mr-1.5" />
        删除该节点
        <span className="ml-1.5 text-[10px] text-muted-foreground">Delete</span>
      </Button>
    </div>
  )
}

// ====================================================
// 工作流信息面板（未选中节点时）
// ====================================================
function WorkflowInfoPanel({
  nodes,
  edges,
}: {
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
}) {
  // 按类型统计
  const typeStats = new Map<string, number>()
  nodes.forEach((n) => {
    typeStats.set(n.agentType, (typeStats.get(n.agentType) ?? 0) + 1)
  })

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Info className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          工作流概览
        </h3>
      </div>

      <div className="rounded-lg border border-border bg-card/60 p-3 space-y-3">
        <p className="text-xs text-muted-foreground leading-relaxed">
          在画布上点击节点选中后，可在此调整其温度、Token 上限等参数。
          点击节点右侧输出端口进入连线模式，再点击目标节点左侧输入端口完成连接。
        </p>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md bg-background/60 p-2.5">
            <div className="text-[10px] text-muted-foreground">节点数</div>
            <div className="text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {nodes.length}
            </div>
          </div>
          <div className="rounded-md bg-background/60 p-2.5">
            <div className="text-[10px] text-muted-foreground">连线数</div>
            <div className="text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {edges.length}
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <h4 className="text-[11px] font-medium text-muted-foreground">
          节点类型分布
        </h4>
        {typeStats.size === 0 ? (
          <div className="rounded-lg border border-dashed p-3 text-center text-[11px] text-muted-foreground">
            暂无节点
          </div>
        ) : (
          <div className="space-y-1.5">
            {Array.from(typeStats.entries()).map(([type, count]) => {
              const info = getAgentTypeInfo(type)
              const Icon = TYPE_ICON_MAP[info.icon] ?? Bot
              return (
                <div
                  key={type}
                  className="flex items-center gap-2 rounded-md border border-border bg-card/40 px-2.5 py-1.5"
                >
                  <div
                    className={cn(
                      'flex h-6 w-6 items-center justify-center rounded bg-gradient-to-br text-white',
                      info.gradient
                    )}
                  >
                    <Icon className="h-3 w-3" />
                  </div>
                  <span className="text-xs flex-1">{info.label}</span>
                  <span className="text-xs font-mono tabular-nums">{count}</span>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <Separator />

      <div className="space-y-2">
        <h4 className="text-[11px] font-medium text-muted-foreground">
          快捷操作
        </h4>
        <div className="space-y-1.5 text-[11px] text-muted-foreground">
          <div className="flex items-center justify-between">
            <span>选中节点</span>
            <kbd className="px-1.5 py-0.5 rounded bg-muted font-mono text-[10px]">
              点击
            </kbd>
          </div>
          <div className="flex items-center justify-between">
            <span>删除选中节点</span>
            <kbd className="px-1.5 py-0.5 rounded bg-muted font-mono text-[10px]">
              Delete
            </kbd>
          </div>
          <div className="flex items-center justify-between">
            <span>取消选中 / 连线</span>
            <kbd className="px-1.5 py-0.5 rounded bg-muted font-mono text-[10px]">
              ESC
            </kbd>
          </div>
          <div className="flex items-center justify-between">
            <span>删除连线</span>
            <kbd className="px-1.5 py-0.5 rounded bg-muted font-mono text-[10px]">
              点击连线
            </kbd>
          </div>
        </div>
      </div>
    </div>
  )
}
