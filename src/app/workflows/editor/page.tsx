'use client'

import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { GitBranch, Plus, Play, ArrowRight, Trash2, Loader2 } from 'lucide-react'
import { WorkflowsView } from '@/components/views/workflows-view'

interface WorkflowNode {
  id: string
  type: string
  label: string
  config: Record<string, unknown>
  position: { x: number; y: number }
}

interface WorkflowEdge {
  id: string
  source: string
  target: string
  label?: string
}

interface Workflow {
  id: string
  title: string
  description: string
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
  status: string
  createdAt: string
  updatedAt: string
}

const NODE_TYPES = [
  { type: 'llm', label: 'LLM 推理', color: 'bg-blue-500' },
  { type: 'tool', label: '工具调用', color: 'bg-amber-500' },
  { type: 'condition', label: '条件判断', color: 'bg-violet-500' },
  { type: 'input', label: '输入', color: 'bg-emerald-500' },
  { type: 'output', label: '输出', color: 'bg-rose-500' },
]

export default function WorkflowEditorPage() {
  return <WorkflowsView />
}

// 保留旧编辑器实现供后续迁移参考；当前路由复用已对齐 API 契约的主画布。
function LegacyWorkflowEditorPage() {
  const [workflows, setWorkflows] = useState<Workflow[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState({ title: '', description: '' })
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    api<Workflow[]>('/api/workflows')
      .then((data) => {
        setWorkflows(data)
        setLoading(false)
      })
      .catch((e) => {
        toast.error('加载工作流失败', { description: e.message })
        setLoading(false)
      })
  }, [])

  const selected = workflows.find((w) => w.id === selectedId)

  const handleCreate = async () => {
    if (!form.title) return
    setCreating(true)
    try {
      const res = await api<Workflow>('/api/workflows', {
        method: 'POST',
        body: JSON.stringify({ title: form.title, description: form.description }),
      })
      setWorkflows((prev) => [...prev, res])
      setSelectedId(res.id)
      setForm({ title: '', description: '' })
      toast.success('工作流已创建')
    } catch (e) {
      toast.error('创建失败', { description: (e as Error).message })
    } finally {
      setCreating(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await api(`/api/workflows/${id}`, { method: 'DELETE' })
      setWorkflows((prev) => prev.filter((w) => w.id !== id))
      if (selectedId === id) setSelectedId(null)
      toast.success('工作流已删除')
    } catch (e) {
      toast.error('删除失败', { description: (e as Error).message })
    }
  }

  const handleAddNode = async (type: string) => {
    if (!selectedId) return
    const nodeType = NODE_TYPES.find((n) => n.type === type)
    try {
      const newNode = {
        id: `node-${Date.now()}`,
        type,
        label: nodeType?.label || type,
        config: {},
        position: { x: selected ? (selected.nodes.length + 1) * 200 : 200, y: 100 },
      }
      const updated = {
        ...selected!,
        nodes: [...selected!.nodes, newNode],
      }
      await api(`/api/workflows/${selectedId}`, {
        method: 'PUT',
        body: JSON.stringify({ nodes: updated.nodes }),
      })
      setWorkflows((prev) =>
        prev.map((w) => (w.id === selectedId ? updated : w))
      )
    } catch (e) {
      toast.error('添加节点失败', { description: (e as Error).message })
    }
  }

  const handleRun = async (id: string) => {
    try {
      await api(`/api/workflows/${id}/run`, { method: 'POST' })
      toast.success('工作流已触发执行')
    } catch (e) {
      toast.error('执行失败', { description: (e as Error).message })
    }
  }

  return (
    <div className="flex h-full">
      <div className="w-64 shrink-0 border-r border-border flex flex-col">
        <div className="p-3 border-b border-border space-y-2">
          <Input
            placeholder="工作流标题"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            className="h-8 text-xs"
          />
          <Textarea
            placeholder="描述（可选）"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            className="h-14 text-xs resize-none"
          />
          <Button onClick={handleCreate} disabled={creating || !form.title} size="sm" className="w-full gap-1">
            {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            新建工作流
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {workflows.map((w) => (
            <button
              key={w.id}
              onClick={() => setSelectedId(w.id)}
              className={`flex items-center gap-2 w-full rounded-md px-2 py-1.5 text-left text-sm transition-colors ${
                selectedId === w.id
                  ? 'bg-emerald-500/10 text-emerald-600 font-medium'
                  : 'hover:bg-muted/60 text-muted-foreground'
              }`}
            >
              <GitBranch className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate flex-1">{w.title}</span>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 shrink-0 opacity-0 group-hover:opacity-100"
                onClick={(e) => { e.stopPropagation(); handleDelete(w.id) }}
              >
                <Trash2 className="h-3 w-3 text-destructive" />
              </Button>
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-hidden">
        {selected ? (
          <div className="flex flex-col h-full">
            <div className="flex items-center justify-between px-4 py-2 border-b border-border">
              <div>
                <h3 className="text-sm font-semibold">{selected.title}</h3>
                {selected.description && (
                  <p className="text-xs text-muted-foreground">{selected.description}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" className="gap-1" onClick={() => handleRun(selected.id)}>
                  <Play className="h-3.5 w-3.5" /> 运行
                </Button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              {selected.nodes.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full space-y-4">
                  <GitBranch className="h-12 w-12 text-muted-foreground/30" />
                  <p className="text-sm text-muted-foreground">画布为空，添加节点开始编排</p>
                </div>
              ) : (
                <div className="flex items-center gap-4 overflow-x-auto pb-4 min-h-[200px]">
                  {selected.nodes.map((node, i) => {
                    const typeInfo = NODE_TYPES.find((n) => n.type === node.type)
                    return (
                      <div key={node.id} className="flex items-center gap-4">
                        <div className="flex flex-col items-center rounded-lg border border-border bg-card p-4 w-32 shrink-0">
                          <div className={`h-3 w-3 rounded-full ${typeInfo?.color || 'bg-gray-500'} mb-1`} />
                          <span className="text-[10px] text-muted-foreground">{typeInfo?.label}</span>
                          <span className="text-xs font-medium truncate w-full text-center">{node.label}</span>
                        </div>
                        {i < selected.nodes.length - 1 && (
                          <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
            <div className="border-t border-border p-3 flex gap-2">
              {NODE_TYPES.map((nt) => (
                <Button
                  key={nt.type}
                  variant="outline"
                  size="sm"
                  className="gap-1 text-xs"
                  onClick={() => handleAddNode(nt.type)}
                >
                  <div className={`h-2 w-2 rounded-full ${nt.color}`} />
                  {nt.label}
                </Button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
            <GitBranch className="h-16 w-16 mb-3 opacity-20" />
            <p className="text-sm">选择一个工作流或新建一个开始编辑</p>
          </div>
        )}
      </div>
    </div>
  )
}
